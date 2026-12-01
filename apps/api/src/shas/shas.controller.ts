import {
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { Auth, type AuthRequest } from '../auth/auth.decorator';
import { cutOnFailure } from '../admin/submissions/submissions-admin.controller';
import { ApiProblem } from '../errors/problem';
import { readUpload } from '../admin/upload';
import {
  type AdminShasList,
  type ShasImportReport,
  type ShasInfo,
  ShasService,
  type ShasUploadResult,
} from './shas.service';
import { readShasUpload } from './shas-upload';

const PDF = 'application/pdf';

/**
 * The tablet's SHAS reads (doc 04 §3.5, ADR-028): device key and user token, the default for a route without `@Auth`.
 */
@Controller()
export class ShasController {
  constructor(@Inject(ShasService) private readonly shas: ShasService) {}

  @Get('pos/:po/shas')
  @Header('Cache-Control', 'no-store')
  ofPo(@Param('po') po: string): Promise<ShasInfo> {
    return this.shas.ofPo(po);
  }

  @Get('shas/:serviceIdentifier')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async pdf(
    @Param('serviceIdentifier') serviceIdentifier: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile | undefined> {
    const found = await this.shas.pdf(serviceIdentifier, ifNoneMatch);
    if (found === 'not-modified') {
      res.status(304);
      return undefined;
    }
    res.setHeader('ETag', `"${found.sha256}"`);
    return cutOnFailure(new StreamableFile(found.stream, { type: PDF, length: found.sizeBytes }));
  }
}

/**
 * SHAS administration (doc 04 §8.3): any admin, `admin` or `super_admin`. Registered before the generic
 * `DELETE /admin/:entity/:id` of the master data, so `DELETE /admin/shas/{id}` reaches this controller.
 */
@Controller('admin/shas')
@Auth('admin')
export class ShasAdminController {
  constructor(@Inject(ShasService) private readonly shas: ShasService) {}

  @Get()
  list(@Query() query: unknown): Promise<AdminShasList> {
    return this.shas.list(query);
  }

  @Get('pos')
  findPos(@Query() query: unknown) {
    return this.shas.findPos(query);
  }

  @Post('import')
  @HttpCode(200)
  async importMapping(
    @Req() req: AuthRequest,
    @Query('dryRun') dryRun: unknown,
  ): Promise<ShasImportReport> {
    // The body is read first, also when the query is wrong, so the browser always gets the answer.
    const upload = await readUpload(req);
    return this.shas.importMapping(req.admin!, upload, dryRunOf(dryRun));
  }

  @Post('files')
  @HttpCode(200)
  async uploadFiles(@Req() req: AuthRequest): Promise<{ results: ShasUploadResult[] }> {
    const upload = await readShasUpload(req);
    return { results: await this.shas.uploadFiles(req.admin!, upload) };
  }

  @Get(':serviceIdentifier/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async file(
    @Param('serviceIdentifier') serviceIdentifier: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const found = await this.shas.adminPdf(serviceIdentifier);
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeRfc5987(found.fileName)}`,
    );
    return cutOnFailure(new StreamableFile(found.stream, { type: PDF, length: found.sizeBytes }));
  }

  @Delete(':serviceIdentifier')
  remove(
    @Req() req: AuthRequest,
    @Param('serviceIdentifier') serviceIdentifier: string,
  ): Promise<{ deleted: true }> {
    return this.shas.remove(req.admin!, serviceIdentifier);
  }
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

/** RFC 5987 `ext-value`: everything but the unreserved characters percent-encoded. */
function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}
