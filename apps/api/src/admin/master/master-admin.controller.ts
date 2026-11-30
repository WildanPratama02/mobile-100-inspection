import { createReadStream } from 'node:fs';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { Auth, type AuthRequest, SuperAdmin } from '../../auth/auth.decorator';
import { findReferenceFile } from '../../import/sources';
import { ApiProblem } from '../../errors/problem';
import type {
  AdminArea,
  AdminAreaMap,
  AdminCell,
  AdminDefect,
  AdminFactory,
  AdminFamily,
  AdminLegacyRow,
  AdminMapRow,
  AdminPo,
  AdminPsiUser,
  AdminSoilingArea,
  AdminSoilingMapRow,
  AdminSubArea,
} from '../../repositories/master-admin.repository';
import type { MasterUsage } from '../../repositories/master-usage.repository';
import { readUpload } from '../upload';
import { type DeleteResult, MasterAdminService } from './master-admin.service';
import { type ImportReport, MasterImportsService } from './master-imports.service';

/**
 * The master-data endpoints of doc 04 §8: PSI users, factories and cells, POs and their import, defects and the
 * area map and its import. All need the admin session (`AdminGuard`); a change also needs `X-Requested-With`.
 * ADR-026 (doc 04 §8.2): the catalogue editing, delete, usage and restore need the `super_admin` role
 * (`@SuperAdmin()`, `403 FORBIDDEN`); lists take `archived=true` to show archived rows too.
 */
@Controller('admin')
@Auth('admin')
export class MasterAdminController {
  constructor(
    @Inject(MasterAdminService) private readonly master: MasterAdminService,
    @Inject(MasterImportsService) private readonly imports: MasterImportsService,
  ) {}

  @Get('psi-users')
  psiUsers(@Query() query: unknown): Promise<AdminPsiUser[]> {
    return this.master.psiUsers(query);
  }

  @Post('psi-users')
  createPsiUser(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminPsiUser> {
    return this.master.createPsiUser(req.admin!, body);
  }

  @Patch('psi-users/:id')
  updatePsiUser(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminPsiUser> {
    return this.master.updatePsiUser(req.admin!, id, body);
  }

  @Get('factories')
  factories(@Query() query: unknown): Promise<AdminFactory[]> {
    return this.master.factories(query);
  }

  @Post('factories')
  createFactory(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminFactory> {
    return this.master.createFactory(req.admin!, body);
  }

  @Patch('factories/:id')
  updateFactory(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminFactory> {
    return this.master.updateFactory(req.admin!, id, body);
  }

  @Get('cells')
  cells(@Query() query: unknown): Promise<AdminCell[]> {
    return this.master.cells(query);
  }

  @Post('cells')
  createCell(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminCell> {
    return this.master.createCell(req.admin!, body);
  }

  @Patch('cells/:id')
  updateCell(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminCell> {
    return this.master.updateCell(req.admin!, id, body);
  }

  @Get('pos')
  searchPos(@Query() query: unknown): Promise<AdminPo[]> {
    return this.master.searchPos(query);
  }

  @Post('pos')
  createPo(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminPo> {
    return this.master.createPo(req.admin!, body);
  }

  @Post('pos/import')
  @HttpCode(200)
  async importPos(
    @Req() req: AuthRequest,
    @Query('dryRun') dryRun: unknown,
  ): Promise<ImportReport> {
    // The body is read first, also when the query is wrong, so the browser always gets the answer.
    const upload = await readUpload(req);
    return this.imports.importPos(req.admin!, upload, dryRunOf(dryRun));
  }

  @Patch('pos/:po')
  updatePo(
    @Req() req: AuthRequest,
    @Param('po') po: string,
    @Body() body: unknown,
  ): Promise<AdminPo> {
    return this.master.updatePo(req.admin!, po, body);
  }

  @Get('defects')
  defects(@Query() query: unknown): Promise<AdminDefect[]> {
    return this.master.defects(query);
  }

  @Post('defects')
  @SuperAdmin()
  createDefect(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminDefect> {
    return this.master.createDefect(req.admin!, body);
  }

  @Patch('defects/:id')
  updateDefect(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminDefect> {
    return this.master.updateDefect(req.admin!, id, body);
  }

  @Get('area-map')
  areaMap(@Query() query: unknown): Promise<AdminAreaMap> {
    return this.master.areaMap(query);
  }

  @Post('area-map')
  @SuperAdmin()
  createMapRow(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminMapRow> {
    return this.master.createMapRow(req.admin!, body);
  }

  /** The import template of doc 02 §5.1a (`reference/mapping/defect-mapping-template.xlsx`). */
  @Get('area-map/template')
  template(): StreamableFile {
    return new StreamableFile(createReadStream(findReferenceFile('defect-mapping-template.xlsx')), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="defect-mapping-template.xlsx"',
    });
  }

  @Post('area-map/import')
  @HttpCode(200)
  async importAreaMap(
    @Req() req: AuthRequest,
    @Query('dryRun') dryRun: unknown,
    @Query('archiveMissing') archiveMissing: unknown,
  ): Promise<ImportReport> {
    const upload = await readUpload(req);
    const archive = archiveMissingOf(archiveMissing);
    // Archiving is a delete for rows in use: Super Admin only (ADR-026 decision 5).
    if (archive && req.admin!.role !== 'super_admin') throw new ApiProblem('FORBIDDEN');
    return this.imports.importAreaMap(req.admin!, upload, dryRunOf(dryRun), archive);
  }

  @Patch('area-map/:id')
  updateMapRow(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminMapRow> {
    return this.master.updateMapRow(req.admin!, id, body);
  }

  // ADR-026 catalogue (Super Admin)

  @Get('areas')
  async areas(@Query() query: unknown): Promise<AdminArea[]> {
    return (await this.master.areaMap(query)).areas;
  }

  @Get('sub-areas')
  async subAreas(@Query() query: unknown): Promise<AdminSubArea[]> {
    return (await this.master.areaMap(query)).subAreas;
  }

  @Get('ctq')
  async ctq(@Query() query: unknown): Promise<AdminFamily[]> {
    return (await this.master.areaMap(query)).families;
  }

  @Post('areas')
  @SuperAdmin()
  createArea(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminArea> {
    return this.master.createArea(req.admin!, body);
  }

  @Patch('areas/:id')
  @SuperAdmin()
  updateArea(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminArea> {
    return this.master.updateArea(req.admin!, id, body);
  }

  @Post('sub-areas')
  @SuperAdmin()
  createSubArea(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminSubArea> {
    return this.master.createSubArea(req.admin!, body);
  }

  @Patch('sub-areas/:id')
  @SuperAdmin()
  updateSubArea(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminSubArea> {
    return this.master.updateSubArea(req.admin!, id, body);
  }

  @Post('ctq')
  @SuperAdmin()
  createCtq(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminFamily> {
    return this.master.createCtq(req.admin!, body);
  }

  @Patch('ctq/:id')
  @SuperAdmin()
  updateCtq(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminFamily> {
    return this.master.updateCtq(req.admin!, id, body);
  }

  @Get('legacy-map')
  legacyMap(): Promise<AdminLegacyRow[]> {
    return this.master.legacyMap();
  }

  @Post('legacy-map')
  @SuperAdmin()
  createLegacyRow(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminLegacyRow> {
    return this.master.createLegacyRow(req.admin!, body);
  }

  @Patch('legacy-map/:id')
  @SuperAdmin()
  updateLegacyRow(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminLegacyRow> {
    return this.master.updateLegacyRow(req.admin!, id, body);
  }

  // ADR-027 soiling areas and the soiling map (Super Admin edits)

  @Get('soiling-areas')
  soilingAreas(@Query() query: unknown): Promise<AdminSoilingArea[]> {
    return this.master.soilingAreas(query);
  }

  @Post('soiling-areas')
  @SuperAdmin()
  createSoilingArea(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminSoilingArea> {
    return this.master.createSoilingArea(req.admin!, body);
  }

  @Patch('soiling-areas/:id')
  @SuperAdmin()
  updateSoilingArea(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminSoilingArea> {
    return this.master.updateSoilingArea(req.admin!, id, body);
  }

  @Get('soiling-map')
  soilingMap(@Query() query: unknown): Promise<AdminSoilingMapRow[]> {
    return this.master.soilingMap(query);
  }

  @Post('soiling-map')
  @SuperAdmin()
  createSoilingMapRow(@Req() req: AuthRequest, @Body() body: unknown): Promise<AdminSoilingMapRow> {
    return this.master.createSoilingMapRow(req.admin!, body);
  }

  @Patch('soiling-map/:id')
  @SuperAdmin()
  updateSoilingMapRow(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminSoilingMapRow> {
    return this.master.updateSoilingMapRow(req.admin!, id, body);
  }

  // Layered delete, usage and restore of every master table (ADR-026 decision 5, doc 04 §8.2)

  // No @SuperAdmin() here: the service names an unknown entity (`submissions`, say) 404 first, so these routes never
  // look like a delete of a submission (AC-14.4), then checks the role.
  @Get(':entity/:id/usage')
  usage(
    @Req() req: AuthRequest,
    @Param('entity') entity: string,
    @Param('id') id: string,
  ): Promise<MasterUsage> {
    return this.master.usage(req.admin!, entity, id);
  }

  @Delete(':entity/:id')
  remove(
    @Req() req: AuthRequest,
    @Param('entity') entity: string,
    @Param('id') id: string,
  ): Promise<DeleteResult> {
    return this.master.remove(req.admin!, entity, id);
  }

  @Post(':entity/:id/restore')
  @HttpCode(200)
  restore(
    @Req() req: AuthRequest,
    @Param('entity') entity: string,
    @Param('id') id: string,
  ): Promise<{ restored: true }> {
    return this.master.restore(req.admin!, entity, id);
  }
}

/** `archiveMissing` defaults to `false` (ADR-026 decision 7): only an explicit `true` archives. */
function archiveMissingOf(value: unknown): boolean {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new ApiProblem('VALIDATION_FAILED', {
    detail: 'Data tidak lengkap: archiveMissing',
    errors: [
      { path: 'archiveMissing', code: 'INVALID', message: 'archiveMissing harus true atau false.' },
    ],
  });
}

/** `dryRun` defaults to `true` (`04-openapi.yaml`): only an explicit `false` applies an import. */
function dryRunOf(value: unknown): boolean {
  if (value === undefined || value === 'true') return true;
  if (value === 'false') return false;
  throw new ApiProblem('VALIDATION_FAILED', {
    detail: 'Data tidak lengkap: dryRun',
    errors: [{ path: 'dryRun', code: 'INVALID', message: 'dryRun harus true atau false.' }],
  });
}
