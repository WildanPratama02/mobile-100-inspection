/**
 * Migration 0009 (ADR-026, doc 02 v2.5): the adidas CTQ / FTW catalogue in the master tables, the legacy map, the
 * archive columns, the admin role and the catalogue columns of the reporting views. Existing submissions stay
 * byte-for-byte as written.
 */
import type { ClientBase } from 'pg';
import { createTestDatabase, sqlState, type TestDatabase } from '../testing/database';
import {
  FINDINGS,
  insertFinding,
  insertPhoto,
  insertSubmission,
  seedMasterData,
  submissionRow,
} from '../testing/schema-fixtures';
import { listMigrations, migrate } from './migrate';

const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';
const FOREIGN_KEY_VIOLATION = '23503';
const IMMUTABLE = '23001';
const RESTRICT_VIOLATION = '23001';

let db: TestDatabase;
let oldId: string;
const migrations = listMigrations();
const before0009 = migrations.filter((m) => m.version < '0009');
// Later migrations (0010, ADR-027) are not this test's subject.
const upTo0009 = migrations.filter((m) => m.version < '0010');

type Rows = Record<string, unknown>[];
let submissionsBefore: Rows;
let findingsBefore: Rows;
let photosBefore: Rows;

const all = async (sql: string, params: unknown[] = []): Promise<Rows> =>
  (await db.client.query<Record<string, unknown>>(sql, params)).rows;

async function asOwner<T>(fn: () => Promise<T>): Promise<T> {
  // migrate owns its transactions, so it runs directly under the owner's role.
  await db.client.query('SET ROLE m100_migrate');
  try {
    return await fn();
  } finally {
    await db.client.query('RESET ROLE');
  }
}

/** A small part of the CTQ catalogue: two areas (200 without sub-areas, 300 with 320), two CTQs, three defects. */
async function seedCatalogue(c: ClientBase): Promise<void> {
  await c.query(`
    INSERT INTO areas (id, name, sort) VALUES ('200', 'INSIDE THE SHOE', 20), ('300', 'UPPER', 30);
    INSERT INTO sub_areas (id, area_id, name, sort)
      VALUES ('200', '200', 'INSIDE THE SHOE', 1), ('320', '300', 'UPPER STITCHING', 2);
    INSERT INTO families (id, name)
      VALUES ('51.4', 'Soiling'), ('51.6', 'Stitch / Seam appearance'), ('51.14', 'Others -Visual standard & measurables');
    INSERT INTO defects (id, name, description, severity, ctq_code, ctq_category) VALUES
      ('200.01', 'INSIDE THE SHOE : CONTAMINATION (STAINS, CEMENT, etc.)', '<2 dots, <2mm', 'MINOR', '51.4', 'Soiling'),
      ('200.18', 'OTHER DEFECTS', NULL, NULL, '51.14', 'Others -Visual standard & measurables'),
      ('320.01', 'WRONG STITCH LENGTH', 'not 9-10 stitches/inch', 'MINOR', '51.6', 'Stitch / Seam appearance');
    INSERT INTO area_map (id, area_id, sub_area_id, family_id, defect_id) VALUES
      ('M-200.01', '200', '200', '51.4', '200.01'),
      ('M-200.18', '200', '200', '51.14', '200.18'),
      ('M-320.01', '300', '320', '51.6', '320.01');
    INSERT INTO legacy_defect_map (legacy_defect_id, defect_id, updated_by) VALUES ('D001', '200.01', 'script:test');`);
}

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(() => migrate(db.client, before0009));
  await db.as('m100_migrate', seedMasterData, { commit: true });
  oldId = await db.as(
    'm100_migrate',
    async (c) => {
      const id = await insertSubmission(c, submissionRow());
      for (const f of FINDINGS) await insertFinding(c, id, f);
      await insertPhoto(c, id, 'D001');
      return id;
    },
    { commit: true },
  );
  submissionsBefore = await all('SELECT * FROM submissions ORDER BY id');
  findingsBefore = await all('SELECT * FROM submission_findings ORDER BY id');
  photosBefore = await all('SELECT * FROM submission_photos ORDER BY id');
});

afterAll(async () => {
  await db?.drop();
});

describe('applying 0009', () => {
  it('applies once, leaves every submission row as written, and a second run applies nothing', async () => {
    const first = await asOwner(() => migrate(db.client, upTo0009));
    expect(first.applied).toEqual(['0009_ctq_catalogue']);

    expect(await all('SELECT * FROM submissions ORDER BY id')).toEqual(submissionsBefore);
    expect(await all('SELECT * FROM submission_photos ORDER BY id')).toEqual(photosBefore);
    // The new column is the only difference, and it is NULL: no row was updated.
    expect(await all('SELECT * FROM submission_findings ORDER BY id')).toEqual(
      findingsBefore.map((f) => ({ ...f, defect_description: null })),
    );

    expect((await asOwner(() => migrate(db.client, upTo0009))).applied).toEqual([]);
    // The rest of this file runs on the current schema.
    await asOwner(() => migrate(db.client, migrations));
    await db.as('m100_migrate', seedCatalogue, { commit: true });
  });

  it('keeps the immutability triggers of the submission tables', async () => {
    for (const sql of [
      `UPDATE submission_findings SET defect_description = 'x' WHERE submission_id = $1`,
      `DELETE FROM submission_findings WHERE submission_id = $1`,
      `UPDATE submissions SET username = 'X' WHERE id = $1`,
    ]) {
      expect(await sqlState(db.as('m100_migrate', (c) => c.query(sql, [oldId])))).toBe(IMMUTABLE);
    }
  });
});

describe('IDs and categories (doc 02 §3.4, §3.5)', () => {
  it.each([
    [
      'a defect id of neither form',
      `INSERT INTO defects (id, name, severity) VALUES ('X100', 'X', 'MINOR')`,
    ],
    ['a short D id', `INSERT INTO defects (id, name, severity) VALUES ('D1', 'X', 'MINOR')`],
    [
      'an FTW code with one decimal',
      `INSERT INTO defects (id, name, severity) VALUES ('320.1', 'X', 'MINOR')`,
    ],
    ['an old defect without category', `INSERT INTO defects (id, name) VALUES ('D099', 'X')`],
    [
      'an unknown category',
      `INSERT INTO defects (id, name, severity) VALUES ('100.99', 'X', 'LOW')`,
    ],
    ['an area id of neither form', `INSERT INTO areas (id, name, sort) VALUES ('A13', 'X', 99)`],
    [
      'a sub-area id of neither form',
      `INSERT INTO sub_areas (id, area_id, name, sort) VALUES ('S1', '300', 'X', 9)`,
    ],
    ['a family id of neither form', `INSERT INTO families (id, name) VALUES ('F1', 'X')`],
  ])('refuses %s', async (_, sql) => {
    expect(await sqlState(db.as('m100_migrate', (c) => c.query(sql)))).toBe(CHECK_VIOLATION);
  });

  it('accepts FTW codes, an FTW defect without category, area and CTQ codes', async () => {
    await db.as('m100_migrate', async (c) => {
      await c.query(`INSERT INTO areas (id, name, sort) VALUES ('1400', 'OTHER DEFECTS', 140)`);
      await c.query(
        `INSERT INTO sub_areas (id, area_id, name, sort) VALUES ('1400', '1400', 'OTHER DEFECTS', 1)`,
      );
      await c.query(`INSERT INTO families (id, name) VALUES ('52.1', 'Outer carton')`);
      await c.query(`INSERT INTO defects (id, name) VALUES ('1400', 'OTHER DEFECTS')`);
      await c.query(`INSERT INTO defects (id, name, severity) VALUES ('1300.07', 'X', 'CRITICAL')`);
    });
  });

  it('defaults an admin to the admin role and refuses another role', async () => {
    await db.as('m100_migrate', async (c) => {
      const { rows } = await c.query<{ role: string }>(
        `INSERT INTO admins (username, password_hash) VALUES ('a', 'x') RETURNING role`,
      );
      expect(rows[0]!.role).toBe('admin');
    });
    expect(
      await sqlState(
        db.as('m100_migrate', (c) =>
          c.query(`INSERT INTO admins (username, password_hash, role) VALUES ('b', 'x', 'root')`),
        ),
      ),
    ).toBe(CHECK_VIOLATION);
  });
});

describe('archive columns (doc 02 §5.2)', () => {
  it.each([
    [
      'an archived row that is still active',
      `UPDATE defects SET archived_at = now(), archived_by = 'admin:x' WHERE id = 'D002'`,
    ],
    [
      'archived_at without archived_by',
      `UPDATE defects SET active = false, archived_at = now() WHERE id = 'D002'`,
    ],
    ['archived_by without archived_at', `UPDATE pos SET active = false, archived_by = 'admin:x'`],
  ])('refuses %s', async (_, sql) => {
    expect(await sqlState(db.as('m100_migrate', (c) => c.query(sql)))).toBe(CHECK_VIOLATION);
  });

  it('archives an inactive row on every master table', async () => {
    await db.as('m100_migrate', async (c) => {
      for (const table of [
        'psi_users',
        'factories',
        'cells',
        'pos',
        'areas',
        'sub_areas',
        'families',
        'defects',
        'area_map',
      ]) {
        await c.query(
          `UPDATE ${table} SET active = false, archived_at = now(), archived_by = 'admin:x'`,
        );
      }
    });
  });
});

describe('legacy_defect_map (doc 02 §3.6)', () => {
  it.each([
    [
      'a legacy id that is not D###',
      `INSERT INTO legacy_defect_map VALUES ('320.01', '200.01', now(), 'x')`,
      CHECK_VIOLATION,
    ],
    [
      'a target that is an old defect',
      `INSERT INTO legacy_defect_map VALUES ('D002', 'D003', now(), 'x')`,
      CHECK_VIOLATION,
    ],
    [
      'an unknown target',
      `INSERT INTO legacy_defect_map VALUES ('D002', '999.99', now(), 'x')`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'a row without its author',
      `INSERT INTO legacy_defect_map (legacy_defect_id, defect_id) VALUES ('D002', '200.01')`,
      NOT_NULL_VIOLATION,
    ],
  ])('refuses %s', async (_, sql, code) => {
    expect(await sqlState(db.as('m100_migrate', (c) => c.query(sql)))).toBe(code);
  });

  it('protects a defect the legacy map points to', async () => {
    // ON DELETE RESTRICT answers restrict_violation (23001), not foreign_key_violation.
    expect(
      await sqlState(db.as('m100_app', (c) => c.query(`DELETE FROM defects WHERE id = '200.01'`))),
    ).toBe(RESTRICT_VIOLATION);
  });
});

describe('reporting views with the catalogue columns (doc 02 §8, ADR-026 decision 3)', () => {
  let newId: string;

  beforeAll(async () => {
    newId = await db.as(
      'm100_migrate',
      async (c) => {
        const id = await insertSubmission(
          c,
          submissionRow({ qty_defect: 2, qty_b_grade: 0, photo_count: 0, defect_rate: '0.06667' }),
        );
        // Same quantity: the MINOR defect ranks before the one without category, although tapped later.
        await c.query(
          `INSERT INTO submission_findings
             (submission_id, inspection_type, area_id, sub_area_id, family_id, defect_id, defect_name,
              defect_description, severity, qty, first_recorded_at)
           VALUES ($1, 'REWORK', '200', '200', '51.14', '200.18', 'OTHER DEFECTS', NULL, NULL, 1,
                   '2026-10-16T13:00:00+07:00'),
                  ($1, 'REWORK', '300', '320', '51.6', '320.01', 'WRONG STITCH LENGTH',
                   'not 9-10 stitches/inch', 'MINOR', 1, '2026-10-16T13:05:00+07:00')`,
          [id],
        );
        return id;
      },
      { commit: true },
    );
  });

  it('reports an old finding as its mapped FTW defect and an unmapped one with empty catalogue columns', async () => {
    const rows = await all(
      `SELECT defect_id, defect_name, catalog_defect_id, catalog_description, catalog_category, catalog_ctq_code,
              catalog_area_id, catalog_sub_area_id
         FROM v_findings WHERE submission_id = $1 AND defect_id IN ('D001', 'D002') ORDER BY defect_id, inspection_type`,
      [oldId],
    );
    expect(rows).toEqual([
      expect.objectContaining({
        defect_id: 'D001',
        catalog_defect_id: '200.01',
        catalog_description: '<2 dots, <2mm',
        catalog_category: 'MINOR',
        catalog_ctq_code: '51.4',
        catalog_area_id: '200',
        catalog_sub_area_id: '200',
      }),
      expect.objectContaining({ defect_id: 'D001', catalog_defect_id: '200.01' }),
      expect.objectContaining({
        defect_id: 'D002',
        catalog_defect_id: null,
        catalog_area_id: null,
      }),
    ]);
    // The snapshot columns stay the old ones.
    expect(rows[0]!.defect_name).toBe('BOND GAP');
  });

  it('reports a new finding as itself, with its description', async () => {
    expect(
      await all(
        `SELECT defect_id, defect_description, catalog_defect_id, catalog_ctq_name, catalog_area_name, catalog_sub_area_name
           FROM v_findings WHERE submission_id = $1 AND defect_id = '320.01'`,
        [newId],
      ),
    ).toEqual([
      {
        defect_id: '320.01',
        defect_description: 'not 9-10 stitches/inch',
        catalog_defect_id: '320.01',
        catalog_ctq_name: 'Stitch / Seam appearance',
        catalog_area_name: 'UPPER',
        catalog_sub_area_name: 'UPPER STITCHING',
      },
    ]);
  });

  it('ranks CRITICAL > MAJOR > MINOR > none, and v_top5 carries the new columns', async () => {
    expect(
      await all(
        `SELECT defect_id, severity, rank_in_submission, catalog_defect_id FROM v_top5
          WHERE submission_id = $1 ORDER BY rank_in_submission`,
        [newId],
      ),
    ).toEqual([
      {
        defect_id: '320.01',
        severity: 'MINOR',
        rank_in_submission: 1,
        catalog_defect_id: '320.01',
      },
      { defect_id: '200.18', severity: null, rank_in_submission: 2, catalog_defect_id: '200.18' },
    ]);
  });

  it('keeps the old ranking of the old submission', async () => {
    expect(
      (
        await all(
          `SELECT defect_id FROM v_defect_totals WHERE submission_id = $1 ORDER BY rank_in_submission`,
          [oldId],
        )
      ).map((r) => r.defect_id),
    ).toEqual(['D001', 'D002', 'D007', 'D004', 'D003', 'D005', 'D006']);
  });

  it('lets m100_report read the new columns', async () => {
    await db.as('m100_report', (c) =>
      c.query('SELECT catalog_defect_id, defect_description FROM v_findings LIMIT 1'),
    );
  });
});
