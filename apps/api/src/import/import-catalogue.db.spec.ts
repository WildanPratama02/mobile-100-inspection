/**
 * The catalogue import (ADR-026 decision 7, doc 02 §5.1a) against a database that holds the old catalogue, as
 * production does: the CTQ workbook is added, a second run changes nothing, and `archiveMissing` archives the old
 * catalogue without deleting a row or touching a submission.
 */
import { join, resolve } from 'node:path';
import { Database } from '../db/database';
import { createTestDatabase, type TestDatabase } from '../testing/database';
import { fixtureTables } from '../testing/master-fixtures';
import { insertSubmission, submissionRow } from '../testing/schema-fixtures';
import { importCatalogue, loadStoredCatalogue } from './import-catalogue';
import { IMPORT_ACTOR, importMaster, pgImportRepositories } from './import-master';
import {
  CATALOGUE_COLUMNS,
  LEGACY_COLUMNS,
  parseCatalogue,
  type ParsedCatalogue,
} from './parse-catalogue';
import { parseMaster } from './parse-master';
import { readCatalogue } from './sources';

const workbook = join(
  resolve(__dirname, '..', '..', '..', '..'),
  'reference',
  'mapping',
  'defect-mapping-ctq.xlsx',
);

let testDb: TestDatabase;
let db: Database;
let parsed: ParsedCatalogue;
let oldSubmission: string;

const count = async (sql: string): Promise<number> =>
  Number((await testDb.client.query<{ n: string }>(sql)).rows[0]!.n);

const masterVersion = () => count(`SELECT value AS n FROM settings WHERE key = 'master_version'`);

async function parseWorkbook(): Promise<ParsedCatalogue> {
  const problems: string[] = [];
  const result = parseCatalogue(
    await readCatalogue(workbook, CATALOGUE_COLUMNS, LEGACY_COLUMNS),
    await loadStoredCatalogue(db),
    (_, message) => problems.push(message),
  );
  expect(problems).toEqual([]);
  return result;
}

const run = (options: { dryRun: boolean; archiveMissing: boolean }) =>
  importCatalogue(db, pgImportRepositories(db), parsed, {
    ...options,
    actor: IMPORT_ACTOR,
    file: 'defect-mapping-ctq.xlsx',
  });

beforeAll(async () => {
  testDb = await createTestDatabase({ migrated: true });
  db = new Database(testDb.pool('m100_app'));
  // The old catalogue (A01–A12, F01–F15, D001–D098, 437 map rows) as the first import wrote it.
  await importMaster(db, pgImportRepositories(db), parseMaster(await fixtureTables()), {
    dryRun: false,
  });
  // An old submission with an old finding, which must keep showing after the old catalogue is archived.
  oldSubmission = await testDb.as(
    'm100_migrate',
    async (c) => {
      await c.query(
        `INSERT INTO devices (id, label, key_sha256) VALUES ('9b0f9d6e-1c1a-4f57-9d55-3c1f2b6a7e01', 'T', $1)`,
        [Buffer.alloc(32, 1)],
      );
      const id = await insertSubmission(
        c,
        submissionRow({ qty_defect: 1, qty_b_grade: 0, photo_count: 0 }),
      );
      const map = (
        await c.query<{ area_id: string; sub_area_id: string; family_id: string }>(
          `SELECT area_id, sub_area_id, family_id FROM area_map WHERE defect_id = 'D001' ORDER BY id LIMIT 1`,
        )
      ).rows[0]!;
      await c.query(
        `INSERT INTO submission_findings
           (submission_id, inspection_type, area_id, sub_area_id, family_id, defect_id, defect_name, severity, qty,
            first_recorded_at)
         SELECT $1, 'REWORK', $2, $3, $4, id, name, severity, 1, now() FROM defects WHERE id = 'D001'`,
        [id, map.area_id, map.sub_area_id, map.family_id],
      );
      return id;
    },
    { commit: true },
  );
  parsed = await parseWorkbook();
});

afterAll(async () => {
  await testDb?.drop();
});

describe('importCatalogue', () => {
  it('a dry run counts the writes and lists the old catalogue to archive, and keeps nothing', async () => {
    const before = await masterVersion();
    const result = await run({ dryRun: true, archiveMissing: true });
    expect(result.dryRun).toBe(true);
    expect(result.tables).toMatchObject({
      areas: { inserted: 10 },
      sub_areas: { inserted: 15 },
      families: { inserted: 34 },
      defects: { inserted: 109 },
      area_map: { inserted: 109 },
      legacy_defect_map: { inserted: 98 },
    });
    expect(result.archived.areas).toHaveLength(12);
    expect(result.archived.families).toHaveLength(17);
    expect(result.archived.defects).toHaveLength(98);
    expect(result.archived.area_map).toHaveLength(437);
    expect(result.archived.defects[0]).toBe('D001');
    expect(await count(`SELECT count(*) AS n FROM defects WHERE id !~ '^D'`)).toBe(0);
    expect(await masterVersion()).toBe(before);
  });

  it('writes the catalogue without archiving, then a second run changes nothing', async () => {
    const before = await masterVersion();
    const first = await run({ dryRun: false, archiveMissing: false });
    expect(first.changed).toBe(true);
    expect(first.masterVersion).toBe(before + 1);
    expect(Object.values(first.archived).flat()).toEqual([]);
    expect(await count(`SELECT count(*) AS n FROM defects WHERE severity IS NULL`)).toBe(3);
    expect(
      (
        await testDb.client.query(
          `SELECT description, severity, ctq_code FROM defects WHERE id = '200.02'`,
        )
      ).rows[0],
    ).toEqual({ description: '>2 dots, >=2mm', severity: 'MAJOR', ctq_code: '51.4' });
    // Both catalogues are active until the switch.
    expect(await count(`SELECT count(*) AS n FROM areas WHERE active`)).toBe(22);

    parsed = await parseWorkbook();
    const second = await run({ dryRun: false, archiveMissing: false });
    expect(second.changed).toBe(false);
    expect(second.masterVersion).toBe(first.masterVersion);
    expect(Object.values(second.tables).every((c) => c.inserted + c.updated === 0)).toBe(true);
  });

  it('archiveMissing archives the old catalogue, deletes nothing and keeps old submissions readable', async () => {
    const rowsBefore = await count(
      `SELECT (SELECT count(*) FROM areas) + (SELECT count(*) FROM sub_areas) + (SELECT count(*) FROM families)
            + (SELECT count(*) FROM defects) + (SELECT count(*) FROM area_map) AS n`,
    );
    const result = await run({ dryRun: false, archiveMissing: true });
    expect(result.archived.defects).toHaveLength(98);
    expect(result.archived.area_map).toHaveLength(437);
    expect(
      await count(
        `SELECT (SELECT count(*) FROM areas) + (SELECT count(*) FROM sub_areas) + (SELECT count(*) FROM families)
              + (SELECT count(*) FROM defects) + (SELECT count(*) FROM area_map) AS n`,
      ),
    ).toBe(rowsBefore);
    expect(await count(`SELECT count(*) AS n FROM areas WHERE active`)).toBe(10);
    expect(await count(`SELECT count(*) AS n FROM defects WHERE active AND id ~ '^D'`)).toBe(0);
    expect(
      await count(`SELECT count(*) AS n FROM defects WHERE archived_by = '${IMPORT_ACTOR}'`),
    ).toBe(98);

    const finding = (
      await testDb.client.query(
        `SELECT defect_id, defect_name, catalog_defect_id FROM v_findings WHERE submission_id = $1`,
        [oldSubmission],
      )
    ).rows;
    expect(finding).toEqual([
      expect.objectContaining({ defect_id: 'D001', catalog_defect_id: '100.01' }),
    ]);

    const audit = (
      await testDb.client.query<{ entity: string; details: { archived: Record<string, number> } }>(
        `SELECT entity, details FROM audit_log WHERE entity = 'catalogue' ORDER BY id DESC LIMIT 1`,
      )
    ).rows[0]!;
    expect(audit.details.archived).toMatchObject({ defects: 98, area_map: 437 });
  });

  it('refuses to move a defect that a submission uses', async () => {
    await testDb.as(
      'm100_migrate',
      (c) =>
        c.query(
          `INSERT INTO submission_findings
             (submission_id, inspection_type, area_id, sub_area_id, family_id, defect_id, defect_name, severity, qty,
              first_recorded_at)
           VALUES ($1, 'B-GRADE', '300', '320', '51.6', '320.01', 'WRONG STITCH LENGTH', 'MINOR', 1, now())`,
          [oldSubmission],
        ),
      { commit: true },
    );
    const stored = await loadStoredCatalogue(db);
    expect(stored.usedPlacements.get('320.01')).toEqual({
      areaId: '300',
      subAreaId: '320',
      familyId: '51.6',
    });
  });
});
