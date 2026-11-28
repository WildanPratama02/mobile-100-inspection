import { Database } from '../db/database';
import { createTestDatabase, type TestDatabase } from '../testing/database';
import {
  FINDINGS,
  insertAdmin,
  insertFinding,
  insertPhoto,
  insertRevision,
  insertRevisionFinding,
  insertSubmission,
  revisionRow,
  seedMasterData,
  submissionRow,
} from '../testing/schema-fixtures';
import {
  type MasterEntity,
  type MasterUsage,
  PgMasterUsageRepository,
} from './master-usage.repository';

type IdOf = () => string | number;

let db: TestDatabase;
let repo: PgMasterUsageRepository;
let subId: string;
const ids: Record<string, number> = {};

const ACTOR = 'admin:qip.digital';

beforeAll(async () => {
  db = await createTestDatabase({ migrated: true });
  repo = new PgMasterUsageRepository(new Database(db.pool('m100_app')));
  await db.as(
    'm100_migrate',
    async (c) => {
      await seedMasterData(c);
      const one = async (sql: string): Promise<number> =>
        (await c.query<{ id: number }>(sql)).rows[0]!.id;
      ids.usedPsi = await one(
        `INSERT INTO psi_users (username, level) VALUES ('ROIS FATHUR ROHIM', 'PSI lv.2') RETURNING id`,
      );
      ids.otherLevel = await one(
        `INSERT INTO psi_users (username, level) VALUES ('ROIS FATHUR ROHIM', 'PSI lv.1') RETURNING id`,
      );
      ids.unusedPsi = await one(
        `INSERT INTO psi_users (username, level) VALUES ('ANIS', 'PSI lv.1') RETURNING id`,
      );
      ids.usedFactory = await one(`INSERT INTO factories (name) VALUES ('F 3') RETURNING id`);
      ids.emptyFactory = await one(`INSERT INTO factories (name) VALUES ('F 9') RETURNING id`);
      ids.usedCell = await one(
        `INSERT INTO cells (factory_id, code) VALUES (${ids.usedFactory}, 'F3-10') RETURNING id`,
      );
      ids.unusedCell = await one(
        `INSERT INTO cells (factory_id, code) VALUES (${ids.usedFactory}, 'F3-99') RETURNING id`,
      );
      await c.query(`
        INSERT INTO pos (po, article, model, destination, order_qty, source) VALUES ('UNUSED-PO', 'A', 'M', 'D', 5, 'admin');
        INSERT INTO areas (id, name, sort) VALUES ('200', 'INSIDE THE SHOE', 20);
        INSERT INTO sub_areas (id, area_id, name, sort) VALUES ('200', '200', 'INSIDE THE SHOE', 1);
        INSERT INTO families (id, name) VALUES ('51.4', 'Soiling'), ('52.9', 'Unused CTQ');
        INSERT INTO defects (id, name, description, severity) VALUES
          ('200.01', 'CONTAMINATION', '<2 dots, <2mm', 'MINOR'), ('200.02', 'CONTAMINATION', '>2 dots, >=2mm', 'MAJOR');
        INSERT INTO area_map (id, area_id, sub_area_id, family_id, defect_id) VALUES ('M-200.01', '200', '200', '51.4', '200.01');
        INSERT INTO legacy_defect_map (legacy_defect_id, defect_id, updated_by) VALUES ('D001', '200.01', 'script:test');`);
      const row = submissionRow();
      subId = await insertSubmission(c, row);
      for (const f of FINDINGS) await insertFinding(c, subId, f);
      await insertPhoto(c, subId, 'D001');
      const revisionId = await insertRevision(c, revisionRow(row, await insertAdmin(c)));
      for (const f of FINDINGS) await insertRevisionFinding(c, revisionId, f);
    },
    { commit: true },
  );
});

afterAll(async () => {
  await db?.drop();
});

const rowOf = async (sql: string, params: unknown[]) =>
  (await db.client.query<Record<string, unknown>>(sql, params)).rows[0];

describe('usage (ADR-026 decision 5)', () => {
  it.each<[string, MasterEntity, IdOf, Partial<MasterUsage>]>([
    [
      'a PSI user of a submission and its revision',
      'psi-users',
      () => ids.usedPsi!,
      { submissions: 1, revisions: 1, masterRows: 0, action: 'archive' },
    ],
    [
      'the same name at the other level',
      'psi-users',
      () => ids.otherLevel!,
      { submissions: 0, revisions: 0, masterRows: 0, action: 'delete' },
    ],
    [
      'a factory with cells and submissions',
      'factories',
      () => ids.usedFactory!,
      { submissions: 1, revisions: 1, masterRows: 2, action: 'archive' },
    ],
    [
      'a factory with neither',
      'factories',
      () => ids.emptyFactory!,
      { submissions: 0, revisions: 0, masterRows: 0, action: 'delete' },
    ],
    [
      'a cell of a submission',
      'cells',
      () => ids.usedCell!,
      { submissions: 1, revisions: 1, action: 'archive' },
    ],
    ['an unused cell', 'cells', () => ids.unusedCell!, { submissions: 0, action: 'delete' }],
    [
      'a PO of a submission',
      'pos',
      () => '0902028839',
      { submissions: 1, revisions: 1, action: 'archive' },
    ],
    [
      'an area with findings, sub-areas and map rows',
      'areas',
      () => 'A01',
      { submissions: 1, revisions: 1, action: 'archive' },
    ],
    [
      'a defect with findings and a photo',
      'defects',
      () => 'D004',
      { submissions: 1, revisions: 1, masterRows: 2, action: 'archive' },
    ],
    [
      'a defect used only by a map row and the legacy map',
      'defects',
      () => '200.01',
      { submissions: 0, revisions: 0, masterRows: 2, action: 'archive' },
    ],
    [
      'an unused defect',
      'defects',
      () => '200.02',
      { submissions: 0, revisions: 0, masterRows: 0, action: 'delete' },
    ],
    ['a CTQ with a map row', 'ctq', () => '51.4', { masterRows: 1, action: 'archive' }],
    ['an unused CTQ', 'ctq', () => '52.9', { masterRows: 0, action: 'delete' }],
    [
      'a map row a finding has',
      'area-map',
      () => 'MAP-D004-A02',
      { submissions: 1, revisions: 1, action: 'archive' },
    ],
    [
      'a map row no finding has',
      'area-map',
      () => 'MAP-D004-A01',
      { submissions: 0, revisions: 0, action: 'delete' },
    ],
    ['a legacy map row', 'legacy-map', () => 'D001', { inUse: false, action: 'delete' }],
  ])('%s', async (_, entity, id, expected) => {
    expect(await repo.usage(entity, id())).toMatchObject(expected);
  });

  it('answers null for an unknown row', async () => {
    expect(await repo.usage('defects', '999.99')).toBeNull();
    expect(await repo.usage('psi-users', 999999)).toBeNull();
  });
});

describe('remove and restore', () => {
  it('deletes an unused row', async () => {
    for (const [entity, id] of [
      ['defects', '200.02'],
      ['ctq', '52.9'],
      ['psi-users', ids.unusedPsi],
      ['cells', ids.unusedCell],
      ['factories', ids.emptyFactory],
      ['pos', 'UNUSED-PO'],
      ['area-map', 'MAP-D004-A01'],
    ] as const) {
      const result = await repo.remove(entity, id!, ACTOR);
      expect(result).toMatchObject({ action: 'deleted', usage: { inUse: false } });
      expect(result!.before).toBeDefined();
    }
    expect(await rowOf(`SELECT 1 FROM defects WHERE id = '200.02'`, [])).toBeUndefined();
    expect(await rowOf(`SELECT 1 FROM pos WHERE po = 'UNUSED-PO'`, [])).toBeUndefined();
  });

  it('archives a used row, keeps it for the submission and keeps the first archive time', async () => {
    const first = await repo.remove('defects', 'D004', ACTOR);
    expect(first).toMatchObject({
      action: 'archived',
      usage: { submissions: 1 },
      before: { active: true },
    });
    const archived = await rowOf(
      `SELECT active, archived_at, archived_by FROM defects WHERE id = 'D004'`,
      [],
    );
    expect(archived).toMatchObject({ active: false, archived_by: ACTOR });

    await repo.remove('defects', 'D004', 'admin:someone.else');
    expect(
      await rowOf(`SELECT archived_at, archived_by FROM defects WHERE id = 'D004'`, []),
    ).toEqual({
      archived_at: archived!.archived_at,
      archived_by: ACTOR,
    });
    expect(
      await rowOf(`SELECT count(*)::integer AS n FROM v_findings WHERE defect_id = 'D004'`, []),
    ).toEqual({ n: 1 });
  });

  it.each<[MasterEntity, IdOf, string, string]>([
    ['psi-users', () => ids.usedPsi!, 'psi_users', 'id'],
    ['factories', () => ids.usedFactory!, 'factories', 'id'],
    ['pos', () => '0902028839', 'pos', 'po'],
    ['area-map', () => 'MAP-D004-A02', 'area_map', 'id'],
    ['defects', () => '200.01', 'defects', 'id'],
  ])('archives a used %s row', async (entity, id, table, key) => {
    expect(await repo.remove(entity, id(), ACTOR)).toMatchObject({ action: 'archived' });
    expect(
      await rowOf(`SELECT active, archived_by FROM ${table} WHERE ${key} = $1`, [id()]),
    ).toEqual({
      active: false,
      archived_by: ACTOR,
    });
  });

  it('always deletes a legacy map row and cannot restore it', async () => {
    expect(await repo.remove('legacy-map', 'D001', ACTOR)).toMatchObject({ action: 'deleted' });
    expect(
      await rowOf(`SELECT 1 FROM legacy_defect_map WHERE legacy_defect_id = 'D001'`, []),
    ).toBeUndefined();
    expect(await repo.restore('legacy-map', 'D001')).toBe(false);
  });

  it('restores an archived row as inactive, once', async () => {
    expect(await repo.restore('defects', 'D004')).toBe(true);
    expect(
      await rowOf(`SELECT active, archived_at, archived_by FROM defects WHERE id = 'D004'`, []),
    ).toEqual({
      active: false,
      archived_at: null,
      archived_by: null,
    });
    expect(await repo.restore('defects', 'D004')).toBe(false);
    expect(await repo.restore('defects', 'D005')).toBe(false);
  });

  it('answers null for an unknown row', async () => {
    expect(await repo.remove('pos', 'NO-SUCH-PO', ACTOR)).toBeNull();
  });

  it('leaves the submission and its revision as written', async () => {
    expect(
      await rowOf(
        `SELECT count(*)::integer AS n FROM submission_findings WHERE submission_id = $1`,
        [subId],
      ),
    ).toEqual({
      n: FINDINGS.length,
    });
  });
});
