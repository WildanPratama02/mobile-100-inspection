/**
 * Master data kept by the admins row by row (doc 02 §5.2, doc 04 §8, §8.2, doc 05 §20.4–20.5): PSI users, factories
 * and cells, POs, and the defect catalogue (areas, sub-areas, CTQ classifications, defects, map rows, legacy map).
 * Each change is one transaction that also writes its `audit_log` row (old and new values of the changed fields) and
 * bumps `master_version`, so tablets see it at their next `/master-data` refresh (AC-14.1). A change that changes
 * nothing writes nothing. A duplicate natural key is `409 CONFLICT`.
 *
 * ADR-026: a Super Admin also edits the catalogue and the codes of unused rows, and deletes: an unused row is
 * removed, a used one archived (`MasterUsageRepository`, in the same transaction); an archived row can be restored
 * and is left out of the lists unless `archived=true`. The routes that need the role carry `@SuperAdmin()`; the
 * catalogue PATCH of defects and map rows checks it here, because an admin may still toggle `active` there.
 */
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AdminPrincipal } from '../../auth/auth.decorator';
import { ApiProblem } from '../../errors/problem';
import { checksFailed, validationFailed } from '../../errors/validation';
import {
  AUDIT_LOG_REPOSITORY,
  type AuditLogRepository,
} from '../../repositories/audit-log.repository';
import {
  ADMIN_TABLE_KEY,
  type AdminArea,
  type AdminAreaMap,
  type AdminCell,
  type AdminChanges,
  type AdminDefect,
  type AdminFactory,
  type AdminFamily,
  type AdminInsert,
  type AdminKey,
  type AdminLegacyRow,
  type AdminMapRow,
  type AdminPo,
  type AdminPsiUser,
  type AdminRows,
  type AdminSoilingArea,
  type AdminSoilingMapRow,
  type AdminSubArea,
  type AdminTable,
  type Archived,
  MASTER_ADMIN_REPOSITORY,
  type MasterAdminRepository,
  type MasterAdminTx,
} from '../../repositories/master-admin.repository';
import {
  MASTER_ENTITIES,
  type MasterEntity,
  type MasterUsage,
  PgMasterUsageRepository,
} from '../../repositories/master-usage.repository';
import { PO_REPOSITORY, type PoRepository } from '../../repositories/po.repository';
import {
  SETTINGS_REPOSITORY,
  type SettingsRepository,
} from '../../repositories/settings.repository';
import { AdminDb } from '../admin-db';
import { isoDate } from '../admin-input';

/** Doc 05 §20.5: up to 50 hits. */
export const ADMIN_PO_SEARCH = { minLength: 3, maxLength: 40, maxResults: 50 } as const;

/** Text an admin types for a name or code: not empty, no spaces at either end, no control characters. */
const label = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s.trim() === s, { message: 'Tidak boleh diawali atau diakhiri spasi.' })
    // eslint-disable-next-line no-control-regex
    .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), { message: 'Berisi karakter kontrol.' });
/** Free text of a PO (article, model, destination): may be empty, kept as typed (doc 02 §3.3). */
const poText = z
  .string()
  .max(200)
  // eslint-disable-next-line no-control-regex
  .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), { message: 'Berisi karakter kontrol.' });
/** A defect name or description: stored exactly as typed (doc 06), so only control characters are refused. */
const catalogueText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s.trim() !== '', { message: 'Tidak boleh kosong.' })
    // eslint-disable-next-line no-control-regex
    .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), { message: 'Berisi karakter kontrol.' });
const level = z.enum(['PSI lv.1', 'PSI lv.2']);
const id = z.number().int().min(1).max(2_147_483_647);
const sort = z.number().int().min(0).max(1_000_000);
const category = z.enum(['MINOR', 'MAJOR', 'CRITICAL']).nullable();
/** Codes of the adidas catalogue (doc 02 §3.4–§3.5); the old ids are no longer added. */
const areaCode = z.string().regex(/^[0-9]{3,4}$/, 'Kode area 3 atau 4 angka.');
const ctqCode = z.string().regex(/^[0-9]{2}\.[0-9]{1,2}$/, 'Kode CTQ seperti 51.6.');
const ftwCode = z.string().regex(/^[0-9]{3,4}(\.[0-9]{2})?$/, 'Kode FTW seperti 320.04.');
const legacyId = z.string().regex(/^D[0-9]{3}$/, 'Kode lama seperti D001.');
/** ADR-027: a soiling area code and its name, in upper case as the owner's list (doc 02 §3.7). */
const soilingCode = z.string().regex(/^S[0-9]{2,3}$/, 'Kode area soiling seperti S01.');
const soilingName = label(60).refine((s) => s === s.toUpperCase(), {
  message: 'Nama area soiling ditulis huruf kapital.',
});
const anyDefectId = z.string().regex(/^(D[0-9]{3}|[0-9]{3,4}(\.[0-9]{2})?)$/);
const anyAreaId = z.string().regex(/^(A[0-9]{2}|[0-9]{3,4})$/);
const anySubAreaId = z.string().regex(/^(SA[0-9]{2}[A-Z]?|[0-9]{3,4})$/);
const anyFamilyId = z.string().regex(/^(F[0-9]{2}|[0-9]{2}\.[0-9]{1,2})$/);
const poFields = {
  article: poText,
  model: poText,
  destination: poText,
  orderQty: z.number().int().min(1).max(2_147_483_647),
  podd: isoDate.nullable(),
  crd: isoDate.nullable(),
};
const nonEmpty = { message: 'Tidak ada perubahan yang dikirim.' };
const patch = <S extends z.ZodRawShape>(shape: S) =>
  z
    .strictObject(shape)
    .partial()
    .refine((b) => Object.keys(b).length > 0, nonEmpty);

// Unknown fields are refused (doc 03 §6).
const schemas = {
  psiUserCreate: z.strictObject({ username: label(100), level, active: z.boolean().optional() }),
  psiUserPatch: patch({ username: label(100), level, active: z.boolean() }),
  factoryCreate: z.strictObject({ name: label(50) }),
  factoryPatch: patch({ name: label(50), active: z.boolean() }),
  cellCreate: z.strictObject({ factoryId: id, code: label(50) }),
  cellPatch: patch({ factoryId: id, code: label(50), active: z.boolean() }),
  poCreate: z.strictObject({ po: label(40), ...poFields }),
  poPatch: patch({ po: label(40), ...poFields, active: z.boolean() }),
  activePatch: z.strictObject({ active: z.boolean() }),
  poSearch: z.object({
    q: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().min(ADMIN_PO_SEARCH.minLength).max(ADMIN_PO_SEARCH.maxLength)),
    archived: z.enum(['true', 'false']).optional(),
  }),
  cellsQuery: z.object({
    factoryId: z.coerce.number().pipe(id).optional(),
    archived: z.enum(['true', 'false']).optional(),
  }),
  listQuery: z.object({ archived: z.enum(['true', 'false']).optional() }),
  // ADR-026 catalogue, Super Admin.
  areaCreate: z.strictObject({ id: areaCode, name: label(100), sort }),
  areaPatch: patch({ id: areaCode, name: label(100), sort, active: z.boolean() }),
  subAreaCreate: z.strictObject({ id: areaCode, areaId: anyAreaId, name: label(100), sort }),
  subAreaPatch: patch({
    id: areaCode,
    areaId: anyAreaId,
    name: label(100),
    sort,
    active: z.boolean(),
  }),
  ctqCreate: z.strictObject({ id: ctqCode, name: label(100) }),
  ctqPatch: patch({ id: ctqCode, name: label(100), active: z.boolean() }),
  defectCreate: z.strictObject({
    id: ftwCode,
    name: catalogueText(300),
    description: catalogueText(200).nullable(),
    classification: category,
    ctqCode,
  }),
  defectPatch: patch({
    id: ftwCode,
    name: catalogueText(300),
    description: catalogueText(200).nullable(),
    classification: category,
    ctqCode: anyFamilyId,
    active: z.boolean(),
  }),
  mapCreate: z.strictObject({
    id: label(40),
    areaId: anyAreaId,
    subAreaId: anySubAreaId,
    familyId: anyFamilyId,
    defectId: anyDefectId,
  }),
  mapPatch: patch({
    id: label(40),
    areaId: anyAreaId,
    subAreaId: anySubAreaId,
    familyId: anyFamilyId,
    defectId: anyDefectId,
    active: z.boolean(),
  }),
  legacyCreate: z.strictObject({ legacyDefectId: legacyId, defectId: ftwCode }),
  legacyPatch: patch({ legacyDefectId: legacyId, defectId: ftwCode }),
  // ADR-027 soiling areas, Super Admin.
  soilingAreaCreate: z.strictObject({ id: soilingCode, name: soilingName, sort }),
  soilingAreaPatch: patch({ id: soilingCode, name: soilingName, sort, active: z.boolean() }),
  soilingMapCreate: z.strictObject({
    subAreaId: anySubAreaId,
    familyId: anyFamilyId,
    soilingAreaId: soilingCode,
    sort,
  }),
  soilingMapPatch: patch({
    subAreaId: anySubAreaId,
    familyId: anyFamilyId,
    soilingAreaId: soilingCode,
    sort,
    active: z.boolean(),
  }),
};

/** `detail` of a `409 CONFLICT`, per table (doc 05 §20.4). */
const CONFLICT_DETAIL: Record<AdminTable, string> = {
  psi_users: 'Nama dan level ini sudah ada.',
  factories: 'Factory ini sudah ada.',
  cells: 'Cell ini sudah ada.',
  pos: 'PO ini sudah ada.',
  defects: 'Defect ini sudah ada.',
  areas: 'Area ini sudah ada.',
  sub_areas: 'Sub-area ini sudah ada.',
  families: 'CTQ ini sudah ada.',
  area_map: 'Baris peta ini sudah ada.',
  legacy_defect_map: 'Kode lama ini sudah dipetakan.',
  soiling_areas: 'Area soiling ini sudah ada.',
  soiling_area_map: 'Area soiling ini sudah dipetakan untuk sub-area dan CTQ ini.',
};
const NOT_FOUND_DETAIL = 'Data tidak ditemukan.';

/** The URL name of each table (doc 04 §8.2) and the table it is. */
const TABLE_OF: Record<MasterEntity, AdminTable> = {
  'psi-users': 'psi_users',
  factories: 'factories',
  cells: 'cells',
  pos: 'pos',
  areas: 'areas',
  'sub-areas': 'sub_areas',
  ctq: 'families',
  defects: 'defects',
  'area-map': 'area_map',
  'legacy-map': 'legacy_defect_map',
  'soiling-areas': 'soiling_areas',
  'soiling-map': 'soiling_area_map',
};

/** `DELETE` answer (doc 04 §8.2). */
export interface DeleteResult {
  action: 'deleted' | 'archived';
  usage: MasterUsage;
}

const archivedOf = (query: { archived?: 'true' | 'false' }) => query.archived === 'true';
const notArchived = <R extends Partial<Archived>>(rows: R[], include: boolean): R[] =>
  include ? rows : rows.filter((r) => !r.archivedAt);

@Injectable()
export class MasterAdminService {
  constructor(
    @Inject(MASTER_ADMIN_REPOSITORY) private readonly repo: MasterAdminRepository,
    @Inject(PO_REPOSITORY) private readonly pos: PoRepository,
    @Inject(SETTINGS_REPOSITORY) private readonly settings: SettingsRepository,
    @Inject(AUDIT_LOG_REPOSITORY) private readonly auditLog: AuditLogRepository,
    @Inject(AdminDb) private readonly db: AdminDb,
  ) {}

  // PSI users (doc 05 §20.4, A2)

  async psiUsers(query: unknown = {}): Promise<AdminPsiUser[]> {
    const include = archivedOf(parse(schemas.listQuery, query));
    return notArchived(await this.db.run(() => this.repo.psiUsers()), include);
  }

  createPsiUser(admin: AdminPrincipal, body: unknown): Promise<AdminPsiUser> {
    const input = parse(schemas.psiUserCreate, body);
    return this.create(admin, 'psi_users', { ...input, active: input.active ?? true });
  }

  updatePsiUser(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminPsiUser> {
    return this.update(admin, 'psi_users', intKey(key), parse(schemas.psiUserPatch, body));
  }

  // Factories and cells (A3)

  async factories(query: unknown = {}): Promise<AdminFactory[]> {
    const include = archivedOf(parse(schemas.listQuery, query));
    return notArchived(await this.db.run(() => this.repo.factories()), include);
  }

  createFactory(admin: AdminPrincipal, body: unknown): Promise<AdminFactory> {
    return this.create(admin, 'factories', { ...parse(schemas.factoryCreate, body), active: true });
  }

  updateFactory(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminFactory> {
    return this.update(admin, 'factories', intKey(key), parse(schemas.factoryPatch, body));
  }

  async cells(query: unknown): Promise<AdminCell[]> {
    const parsed = parse(schemas.cellsQuery, query);
    return notArchived(
      await this.db.run(() => this.repo.cells(parsed.factoryId)),
      archivedOf(parsed),
    );
  }

  async createCell(admin: AdminPrincipal, body: unknown): Promise<AdminCell> {
    const input = parse(schemas.cellCreate, body);
    const cell = await this.create(admin, 'cells', { ...input, active: true }, (tx) =>
      requireFactory(tx, input.factoryId),
    );
    return this.withFactory(cell);
  }

  async updateCell(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminCell> {
    const changes = parse(schemas.cellPatch, body);
    const cell = await this.update(admin, 'cells', intKey(key), changes, (tx) =>
      changes.factoryId === undefined ? Promise.resolve() : requireFactory(tx, changes.factoryId),
    );
    return this.withFactory(cell);
  }

  // POs (A4)

  async searchPos(query: unknown): Promise<AdminPo[]> {
    const parsed = parse(schemas.poSearch, query);
    const found = await this.db.run(() =>
      this.pos.searchAll(parsed.q, ADMIN_PO_SEARCH.maxResults, undefined, archivedOf(parsed)),
    );
    return notArchived(
      found.map((p) => ({
        ...p,
        archivedAt: p.archivedAt ?? null,
        archivedBy: p.archivedBy ?? null,
      })),
      archivedOf(parsed),
    );
  }

  createPo(admin: AdminPrincipal, body: unknown): Promise<AdminPo> {
    const input = parse(schemas.poCreate, body);
    // `finished` stays empty until PRD OQ-06 is decided.
    return this.create(admin, 'pos', { ...input, finished: null, active: true, source: 'admin' });
  }

  updatePo(admin: AdminPrincipal, po: string, body: unknown): Promise<AdminPo> {
    const { po: newKey, ...changes } = parse(schemas.poPatch, body);
    return this.update(
      admin,
      'pos',
      po,
      changes,
      undefined,
      (diff) =>
        // A PO whose values an admin changed is the admin's from now on, as `upsertMany` records it for an import.
        Object.keys(diff).some((k) => k !== 'active') ? { source: 'admin' } : {},
      newKey,
    );
  }

  // The defect catalogue (A5). An admin views it and toggles `active` of a defect or map row; a Super Admin edits
  // every field (ADR-026 decision 6).

  async defects(query: unknown = {}): Promise<AdminDefect[]> {
    const include = archivedOf(parse(schemas.listQuery, query));
    return notArchived(await this.db.run(() => this.repo.defects()), include);
  }

  async createDefect(admin: AdminPrincipal, body: unknown): Promise<AdminDefect> {
    const input = parse(schemas.defectCreate, body);
    const withCtq = await this.withCtq(input);
    return this.create(admin, 'defects', {
      ...withCtq,
      ctqCategory: withCtq.ctqCategory ?? null,
      active: true,
    });
  }

  async updateDefect(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminDefect> {
    const input = parse(schemas.defectPatch, body);
    requireRoleBeyondActive(admin, input);
    const { id: newKey, ...changes } = input;
    return this.update(
      admin,
      'defects',
      key,
      await this.withCtq(changes),
      undefined,
      undefined,
      newKey,
    );
  }

  async areaMap(query: unknown = {}): Promise<AdminAreaMap> {
    const include = archivedOf(parse(schemas.listQuery, query));
    const map = await this.db.run(() => this.repo.areaMap());
    return {
      areas: notArchived(map.areas, include),
      subAreas: notArchived(map.subAreas, include),
      families: notArchived(map.families, include),
      rows: notArchived(map.rows, include),
      soilingAreas: notArchived(map.soilingAreas, include),
      soilingMap: notArchived(map.soilingMap, include),
    };
  }

  createArea(admin: AdminPrincipal, body: unknown): Promise<AdminArea> {
    return this.create(admin, 'areas', { ...parse(schemas.areaCreate, body), active: true });
  }

  updateArea(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminArea> {
    const { id: newKey, ...changes } = parse(schemas.areaPatch, body);
    return this.update(admin, 'areas', key, changes, undefined, undefined, newKey);
  }

  createSubArea(admin: AdminPrincipal, body: unknown): Promise<AdminSubArea> {
    const input = parse(schemas.subAreaCreate, body);
    return this.create(admin, 'sub_areas', { ...input, active: true }, (tx) =>
      requireRow(tx, 'areas', input.areaId, 'areaId', 'Area tidak ditemukan.'),
    );
  }

  updateSubArea(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminSubArea> {
    const { id: newKey, ...changes } = parse(schemas.subAreaPatch, body);
    return this.update(
      admin,
      'sub_areas',
      key,
      changes,
      (tx) =>
        changes.areaId === undefined
          ? Promise.resolve()
          : requireRow(tx, 'areas', changes.areaId, 'areaId', 'Area tidak ditemukan.'),
      undefined,
      newKey,
    );
  }

  createCtq(admin: AdminPrincipal, body: unknown): Promise<AdminFamily> {
    return this.create(admin, 'families', { ...parse(schemas.ctqCreate, body), active: true });
  }

  updateCtq(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminFamily> {
    const { id: newKey, ...changes } = parse(schemas.ctqPatch, body);
    return this.update(admin, 'families', key, changes, undefined, undefined, newKey);
  }

  createMapRow(admin: AdminPrincipal, body: unknown): Promise<AdminMapRow> {
    return this.create(admin, 'area_map', { ...parse(schemas.mapCreate, body), active: true });
  }

  updateMapRow(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminMapRow> {
    const input = parse(schemas.mapPatch, body);
    requireRoleBeyondActive(admin, input);
    const { id: newKey, ...changes } = input;
    return this.update(admin, 'area_map', key, changes, undefined, undefined, newKey);
  }

  legacyMap(): Promise<AdminLegacyRow[]> {
    return this.db.run(() => this.repo.legacyMap());
  }

  createLegacyRow(admin: AdminPrincipal, body: unknown): Promise<AdminLegacyRow> {
    const input = parse(schemas.legacyCreate, body);
    return this.create(admin, 'legacy_defect_map', {
      ...input,
      updatedBy: `admin:${admin.username}`,
    });
  }

  updateLegacyRow(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminLegacyRow> {
    const { legacyDefectId: newKey, ...changes } = parse(schemas.legacyPatch, body);
    return this.update(
      admin,
      'legacy_defect_map',
      key,
      {
        ...changes,
        updatedBy: `admin:${admin.username}`,
      },
      undefined,
      undefined,
      newKey,
    );
  }

  // Soiling areas and the soiling map (A5 tab Area Soiling, ADR-027): an admin views them, a Super Admin edits.

  async soilingAreas(query: unknown = {}): Promise<AdminSoilingArea[]> {
    const include = archivedOf(parse(schemas.listQuery, query));
    return notArchived(await this.db.run(() => this.repo.soilingAreas()), include);
  }

  createSoilingArea(admin: AdminPrincipal, body: unknown): Promise<AdminSoilingArea> {
    return this.create(admin, 'soiling_areas', {
      ...parse(schemas.soilingAreaCreate, body),
      active: true,
    });
  }

  updateSoilingArea(admin: AdminPrincipal, key: string, body: unknown): Promise<AdminSoilingArea> {
    const { id: newKey, ...changes } = parse(schemas.soilingAreaPatch, body);
    return this.update(admin, 'soiling_areas', key, changes, undefined, undefined, newKey);
  }

  async soilingMap(query: unknown = {}): Promise<AdminSoilingMapRow[]> {
    const include = archivedOf(parse(schemas.listQuery, query));
    return notArchived(await this.db.run(() => this.repo.soilingMap()), include);
  }

  createSoilingMapRow(admin: AdminPrincipal, body: unknown): Promise<AdminSoilingMapRow> {
    return this.create(admin, 'soiling_area_map', {
      ...parse(schemas.soilingMapCreate, body),
      active: true,
    });
  }

  updateSoilingMapRow(
    admin: AdminPrincipal,
    key: string,
    body: unknown,
  ): Promise<AdminSoilingMapRow> {
    return this.update(
      admin,
      'soiling_area_map',
      intKey(key),
      parse(schemas.soilingMapPatch, body),
    );
  }

  // Layered delete, usage and restore of every master table (ADR-026 decision 5, doc 04 §8.2), Super Admin only.

  usage(admin: AdminPrincipal, entity: string, key: string): Promise<MasterUsage> {
    const target = entityOf(entity);
    requireSuperAdmin(admin);
    return this.db.run(async () => {
      const usage = await this.repo.transaction((tx) =>
        new PgMasterUsageRepository().usage(target, keyOf(target, key), tx.q),
      );
      if (!usage) throw new ApiProblem('NOT_FOUND', { detail: NOT_FOUND_DETAIL });
      return usage;
    });
  }

  remove(admin: AdminPrincipal, entity: string, key: string): Promise<DeleteResult> {
    const target = entityOf(entity);
    requireSuperAdmin(admin);
    const table = TABLE_OF[target];
    return this.write(table, async (tx) => {
      const usages = new PgMasterUsageRepository();
      const result = await usages.remove(
        target,
        keyOf(target, key),
        `admin:${admin.username}`,
        tx.q,
      );
      if (!result) throw new ApiProblem('NOT_FOUND', { detail: NOT_FOUND_DETAIL });
      await this.record(tx, admin, result.action === 'deleted' ? 'delete' : 'archive', table, key, {
        old: result.before,
        usage: result.usage,
      });
      return { action: result.action, usage: result.usage };
    });
  }

  restore(admin: AdminPrincipal, entity: string, key: string): Promise<{ restored: true }> {
    const target = entityOf(entity);
    requireSuperAdmin(admin);
    const table = TABLE_OF[target];
    return this.write(table, async (tx) => {
      const usages = new PgMasterUsageRepository();
      if (!(await usages.restore(target, keyOf(target, key), tx.q))) {
        throw new ApiProblem('NOT_FOUND', {
          detail: 'Data tidak ditemukan atau tidak diarsipkan.',
        });
      }
      await this.record(tx, admin, 'restore', table, key, {
        new: { archivedAt: null, active: false },
      });
      return { restored: true as const };
    });
  }

  private async withCtq<T extends { ctqCode?: string }>(
    input: T,
  ): Promise<T & { ctqCategory?: string | null }> {
    if (input.ctqCode === undefined) return input;
    const map = await this.db.run(() => this.repo.areaMap());
    const ctq = map.families.find((f) => f.id === input.ctqCode);
    if (!ctq) {
      throw checksFailed([{ path: 'ctqCode', code: 'NOT_FOUND', message: 'CTQ tidak ditemukan.' }]);
    }
    return { ...input, ctqCategory: ctq.name };
  }

  private async create<T extends AdminTable>(
    admin: AdminPrincipal,
    table: T,
    row: AdminInsert<T>,
    check?: (tx: MasterAdminTx) => Promise<void>,
  ): Promise<AdminRows[T]> {
    return this.write(table, async (tx) => {
      await check?.(tx);
      const created = await tx.insert(table, row);
      const key = (created as unknown as Record<string, unknown>)[ADMIN_TABLE_KEY[table]];
      await this.record(tx, admin, 'create', table, String(key), { new: row });
      return created;
    });
  }

  /**
   * Applies the fields of `changes` that differ from the stored row. `extra` adds bookkeeping columns to a real
   * change; they are not part of the audit diff. `newKey` changes the row's code first, refused for a row in use
   * (ADR-026 decision 6).
   */
  private async update<T extends AdminTable>(
    admin: AdminPrincipal,
    table: T,
    key: AdminKey<T>,
    changes: AdminChanges<T>,
    check?: (tx: MasterAdminTx) => Promise<void>,
    extra?: (diff: AdminChanges<T>) => AdminChanges<T>,
    newKey?: AdminKey<T>,
  ): Promise<AdminRows[T]> {
    if (newKey !== undefined && newKey !== key && admin.role !== 'super_admin') {
      throw new ApiProblem('FORBIDDEN');
    }
    return this.write(table, async (tx) => {
      let current = key;
      const old = await tx.find(table, key);
      if (!old) throw new ApiProblem('NOT_FOUND', { detail: NOT_FOUND_DETAIL });
      if ('archivedAt' in old && old.archivedAt && 'active' in changes && changes.active === true) {
        throw new ApiProblem('IN_USE', { detail: 'Pulihkan data arsip sebelum mengaktifkannya.' });
      }
      const codeChanged = newKey !== undefined && newKey !== key;
      if (codeChanged) {
        const entity = (Object.keys(TABLE_OF) as MasterEntity[]).find(
          (e) => TABLE_OF[e] === table,
        )!;
        const usage = await new PgMasterUsageRepository().usage(entity, key, tx.q);
        if (usage?.inUse) {
          throw new ApiProblem('IN_USE', {
            detail: 'Kode tidak bisa diubah karena sudah dipakai submission atau data lain.',
          });
        }
        await tx.changeKey(table, key, newKey);
        current = newKey;
      }
      const stored = old as unknown as Record<string, unknown>;
      const diff = Object.fromEntries(
        Object.entries(changes).filter(([field, value]) => stored[field] !== value),
      ) as AdminChanges<T>;
      const fields = Object.keys(diff);
      if (fields.length === 0 && !codeChanged) return old;
      await check?.(tx);
      const updated =
        fields.length === 0
          ? (await tx.find(table, current))!
          : await tx.update(table, current, { ...diff, ...extra?.(diff) });
      const action = codeChanged
        ? 'change_code'
        : fields.length === 1 && fields[0] === 'active'
          ? (diff as unknown as { active: boolean }).active
            ? 'reactivate'
            : 'deactivate'
          : 'update';
      await this.record(tx, admin, action, table, String(current), {
        ...(codeChanged ? { code: { old: key, new: newKey } } : {}),
        old: Object.fromEntries(fields.map((f) => [f, stored[f]])),
        new: diff,
      });
      return updated;
    });
  }

  private async write<T>(table: AdminTable, fn: (tx: MasterAdminTx) => Promise<T>): Promise<T> {
    try {
      return await this.db.run(() => this.repo.transaction(fn));
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code === '23505') {
        throw new ApiProblem('CONFLICT', { detail: CONFLICT_DETAIL[table] });
      }
      // A foreign key or a check of the catalogue (an unknown area, a sub-area of another area, a code of the wrong
      // form) refused the row.
      if (code === '23503' || code === '23514') {
        throw checksFailed([
          {
            path: table,
            code: 'INVALID',
            message: 'Data tidak cocok dengan katalog (kode, area, sub-area atau CTQ).',
          },
        ]);
      }
      // ON DELETE RESTRICT: something started to use the row meanwhile.
      if (code === '23001') {
        throw new ApiProblem('IN_USE', { detail: 'Data sedang dipakai; coba lagi.' });
      }
      throw error;
    }
  }

  /** The audit row and the `master_version` bump, in the change's transaction. */
  private async record(
    tx: MasterAdminTx,
    admin: AdminPrincipal,
    action: string,
    entity: AdminTable,
    entityId: string,
    details: unknown,
  ): Promise<void> {
    await this.auditLog.append(
      { actor: `admin:${admin.username}`, action, entity, entityId, details },
      tx.q,
    );
    await this.settings.bumpMasterVersion(tx.q);
  }

  private async withFactory(cell: AdminRows['cells']): Promise<AdminCell> {
    const factories = await this.db.run(() => this.repo.factories());
    return { ...cell, factory: factories.find((f) => f.id === cell.factoryId)!.name };
  }
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationFailed(parsed.error, input);
  return parsed.data;
}

function requireSuperAdmin(admin: AdminPrincipal): void {
  if (admin.role !== 'super_admin') throw new ApiProblem('FORBIDDEN');
}

/** An admin may only toggle `active`; any other field needs a Super Admin (ADR-026 decision 6). */
function requireRoleBeyondActive(admin: AdminPrincipal, input: object): void {
  if (admin.role !== 'super_admin' && Object.keys(input).some((k) => k !== 'active')) {
    throw new ApiProblem('FORBIDDEN');
  }
}

/** The entity of a URL (doc 04 §8.2); anything else names nothing. */
function entityOf(entity: string): MasterEntity {
  if (!(MASTER_ENTITIES as readonly string[]).includes(entity)) {
    throw new ApiProblem('NOT_FOUND', { detail: NOT_FOUND_DETAIL });
  }
  return entity as MasterEntity;
}

/** The key of a row from the path: a number for the tables with a generated key. */
function keyOf(entity: MasterEntity, key: string): string | number {
  return entity === 'psi-users' ||
    entity === 'factories' ||
    entity === 'cells' ||
    entity === 'soiling-map'
    ? intKey(key)
    : key;
}

/** A numeric id from the path; anything else names no row. */
function intKey(key: string): number {
  const n = /^[1-9][0-9]{0,9}$/.test(key) ? Number(key) : NaN;
  if (!Number.isSafeInteger(n) || n > 2_147_483_647) {
    throw new ApiProblem('NOT_FOUND', { detail: NOT_FOUND_DETAIL });
  }
  return n;
}

async function requireFactory(tx: MasterAdminTx, factoryId: number): Promise<void> {
  if (!(await tx.find('factories', factoryId))) {
    throw checksFailed([
      { path: 'factoryId', code: 'NOT_FOUND', message: 'Factory tidak ditemukan.' },
    ]);
  }
}

async function requireRow(
  tx: MasterAdminTx,
  table: 'areas',
  key: string,
  path: string,
  message: string,
): Promise<void> {
  if (!(await tx.find(table, key))) throw checksFailed([{ path, code: 'NOT_FOUND', message }]);
}
