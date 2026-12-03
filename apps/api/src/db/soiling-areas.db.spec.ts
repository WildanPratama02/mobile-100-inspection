/**
 * Migration 0010 (ADR-027, doc 02 v2.6 §3.7, §4.2, §8): soiling areas, the soiling map, the soiling area of a finding
 * and the wider unique key of a finding. Existing submissions stay byte-for-byte as written.
 */
import type { ClientBase } from 'pg';
import { Database } from './database';
import { createTestDatabase, sqlState, type TestDatabase } from '../testing/database';
import {
  FINDINGS,
  insertFinding,
  insertSubmission,
  seedMasterData,
  submissionRow,
} from '../testing/schema-fixtures';
import { PgMasterUsageRepository } from '../repositories/master-usage.repository';
import { PgMasterDataRepository } from '../repositories/master-data.repository';
import { listMigrations, migrate } from './migrate';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const IMMUTABLE = '23001';

let db: TestDatabase;
let oldId: string;
let newId: string;
const migrations = listMigrations().filter((m) => m.version < '0011');
let findingsBefore: Record<string, unknown>[];
let submissionsBefore: Record<string, unknown>[];

const all = async (sql: string, params: unknown[] = []) =>
  (await db.client.query<Record<string, unknown>>(sql, params)).rows;

async function asOwner<T>(fn: () => Promise<T>): Promise<T> {
  await db.client.query('SET ROLE m100_migrate');
  try {
    return await fn();
  } finally {
    await db.client.query('RESET ROLE');
  }
}

/** Part of the CTQ catalogue and the soiling map of ADR-027 decision 2 for UPPER APPEARANCE. */
async function seedSoiling(c: ClientBase): Promise<void> {
  await c.query(`
    INSERT INTO areas (id, name, sort) VALUES ('300', 'UPPER', 30);
    INSERT INTO sub_areas (id, area_id, name, sort) VALUES ('340', '300', 'UPPER APPEARANCE', 1);
    INSERT INTO families (id, name) VALUES ('51.4', 'Soiling'), ('51.5', 'Over Cementing / Priming / Buffing');
    INSERT INTO defects (id, name, description, severity, ctq_code) VALUES
      ('340.01', 'UPPER APPEARANCE : CONTAMINATION (Stains, printing mark)', '<2 dots, <2mm', 'MINOR', '51.4'),
      ('340.03', 'UPPER APPEARANCE : OVER CEMENTING OR PRIMING', '<4mm length, <2mm width', 'MINOR', '51.5');
    INSERT INTO area_map (id, area_id, sub_area_id, family_id, defect_id) VALUES
      ('M-340.01', '300', '340', '51.4', '340.01'), ('M-340.03', '300', '340', '51.5', '340.03');
    INSERT INTO soiling_areas (id, name, sort) VALUES
      ('S05', 'TOE CAP', 5), ('S06', 'VAMP', 6), ('S10', 'COLLAR OUT', 10), ('S99', 'UNUSED', 99);
    INSERT INTO soiling_area_map (sub_area_id, family_id, soiling_area_id, sort) VALUES
      ('340', '51.4', 'S05', 1), ('340', '51.4', 'S06', 2), ('340', '51.4', 'S10', 3), ('340', '51.5', 'S05', 1);`);
}

const finding = (soilingAreaId: string | null) => [
  newId,
  soilingAreaId,
  soilingAreaId === 'S05' ? 'TOE CAP' : soilingAreaId === 'S06' ? 'VAMP' : null,
];
const insertSoilingFinding = (c: ClientBase, params: unknown[]) =>
  c.query(
    `INSERT INTO submission_findings
       (submission_id, inspection_type, area_id, sub_area_id, family_id, defect_id, defect_name, severity, qty,
        first_recorded_at, soiling_area_id, soiling_area_name)
     VALUES ($1, 'REWORK', '300', '340', '51.4', '340.01', 'UPPER APPEARANCE : CONTAMINATION (Stains, printing mark)',
             'MINOR', 1, now(), $2, $3)`,
    params,
  );

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(() =>
    migrate(
      db.client,
      migrations.filter((m) => m.version < '0010'),
    ),
  );
  await db.as('m100_migrate', seedMasterData, { commit: true });
  oldId = await db.as(
    'm100_migrate',
    async (c) => {
      const id = await insertSubmission(c, submissionRow());
      for (const f of FINDINGS) await insertFinding(c, id, f);
      return id;
    },
    { commit: true },
  );
  submissionsBefore = await all('SELECT * FROM submissions ORDER BY id');
  findingsBefore = await all('SELECT * FROM submission_findings ORDER BY id');
});

afterAll(async () => {
  await db?.drop();
});

describe('applying 0010', () => {
  it('applies once and leaves every submission row as written', async () => {
    const first = await asOwner(() => migrate(db.client, migrations));
    expect(first.applied).toEqual(['0010_soiling_areas']);
    expect(await all('SELECT * FROM submissions ORDER BY id')).toEqual(submissionsBefore);
    expect(await all('SELECT * FROM submission_findings ORDER BY id')).toEqual(
      findingsBefore.map((f) => ({ ...f, soiling_area_id: null, soiling_area_name: null })),
    );
    expect((await asOwner(() => migrate(db.client, migrations))).applied).toEqual([]);

    await db.as('m100_migrate', seedSoiling, { commit: true });
    newId = await db.as(
      'm100_migrate',
      (c) =>
        insertSubmission(
          c,
          submissionRow({ qty_defect: 2, qty_b_grade: 0, photo_count: 0, defect_rate: '0.06667' }),
        ),
      { commit: true },
    );
  });

  it('keeps the immutability triggers', async () => {
    expect(
      await sqlState(
        db.as('m100_migrate', (c) =>
          c.query(
            `UPDATE submission_findings SET soiling_area_id = 'S05' WHERE submission_id = $1`,
            [oldId],
          ),
        ),
      ),
    ).toBe(IMMUTABLE);
  });
});

describe('the soiling area of a finding (doc 02 §4.2, ADR-027 decision 4)', () => {
  it('stores one defect on two soiling areas as two findings', async () => {
    await db.as(
      'm100_migrate',
      async (c) => {
        await insertSoilingFinding(c, finding('S05'));
        await insertSoilingFinding(c, finding('S06'));
      },
      { commit: true },
    );
    expect(
      await all(
        `SELECT defect_id, soiling_area_id, soiling_area_name FROM v_findings
          WHERE submission_id = $1 ORDER BY soiling_area_id`,
        [newId],
      ),
    ).toEqual([
      { defect_id: '340.01', soiling_area_id: 'S05', soiling_area_name: 'TOE CAP' },
      { defect_id: '340.01', soiling_area_id: 'S06', soiling_area_name: 'VAMP' },
    ]);
  });

  it('refuses the same defect twice on one soiling area, and twice without one', async () => {
    expect(
      await sqlState(db.as('m100_migrate', (c) => insertSoilingFinding(c, finding('S05')))),
    ).toBe(UNIQUE_VIOLATION);
    expect(
      await sqlState(
        db.as('m100_migrate', async (c) => {
          await insertSoilingFinding(c, finding(null));
          await insertSoilingFinding(c, finding(null));
        }),
      ),
    ).toBe(UNIQUE_VIOLATION);
  });
});

describe('soiling areas (doc 02 §3.7)', () => {
  it.each([
    [
      'an id of another form',
      `INSERT INTO soiling_areas (id, name) VALUES ('X1', 'HEEL')`,
      CHECK_VIOLATION,
    ],
    [
      'a name in lower case',
      `INSERT INTO soiling_areas (id, name) VALUES ('S11', 'Heel')`,
      CHECK_VIOLATION,
    ],
    [
      'a name with spaces around it',
      `INSERT INTO soiling_areas (id, name) VALUES ('S11', ' HEEL')`,
      CHECK_VIOLATION,
    ],
    [
      'a name taken',
      `INSERT INTO soiling_areas (id, name) VALUES ('S11', 'VAMP')`,
      UNIQUE_VIOLATION,
    ],
    [
      'a map row twice',
      `INSERT INTO soiling_area_map (sub_area_id, family_id, soiling_area_id) VALUES ('340', '51.4', 'S05')`,
      UNIQUE_VIOLATION,
    ],
    [
      'an archived row that is still active',
      `UPDATE soiling_areas SET archived_at = now(), archived_by = 'admin:x' WHERE id = 'S99'`,
      CHECK_VIOLATION,
    ],
  ])('refuses %s', async (_, sql, code) => {
    expect(await sqlState(db.as('m100_migrate', (c) => c.query(sql)))).toBe(code);
  });
});

describe('layered delete of soiling data (ADR-026 decision 5, ADR-027 decision 7)', () => {
  let repo: PgMasterUsageRepository;
  beforeAll(() => {
    repo = new PgMasterUsageRepository(new Database(db.pool('m100_app')));
  });

  it('archives a soiling area that findings use, and deletes one nothing uses', async () => {
    expect(await repo.usage('soiling-areas', 'S05')).toMatchObject({
      submissions: 1,
      masterRows: 2,
      action: 'archive',
    });
    expect(await repo.remove('soiling-areas', 'S99', 'admin:qip.digital')).toMatchObject({
      action: 'deleted',
    });
    expect(await repo.remove('soiling-areas', 'S05', 'admin:qip.digital')).toMatchObject({
      action: 'archived',
    });
    expect(await all(`SELECT active, archived_by FROM soiling_areas WHERE id = 'S05'`)).toEqual([
      { active: false, archived_by: 'admin:qip.digital' },
    ]);
  });

  it('archives a map row that findings use, and deletes one they do not', async () => {
    const idOf = async (family: string, soiling: string) =>
      String(
        (
          await all(
            `SELECT id FROM soiling_area_map WHERE sub_area_id = '340' AND family_id = $1 AND soiling_area_id = $2`,
            [family, soiling],
          )
        )[0]!.id,
      );
    expect(await repo.remove('soiling-map', await idOf('51.5', 'S05'), 'admin:x')).toMatchObject({
      action: 'deleted',
    });
    expect(await repo.remove('soiling-map', await idOf('51.4', 'S06'), 'admin:x')).toMatchObject({
      action: 'archived',
    });
  });
});

it('updates an installed soiling catalogue while keeping historical and queued findings valid', async () => {
  const historicalId = await db.as(
    'm100_migrate',
    async (c) => {
      await c.query(`
        INSERT INTO areas (id, name, sort) VALUES ('400', 'BOTTOM AND STOCKFITTING', 40);
        INSERT INTO sub_areas (id, area_id, name, sort) VALUES ('400', '400', 'BOTTOM AND STOCKFITTING', 1);
        INSERT INTO soiling_areas (id, name, sort) VALUES
          ('S12', 'QUARTER OUT', 12), ('S14', 'SIDE WALL', 14), ('S15', 'ARIANCE STITCHING', 15),
          ('S16', 'IP', 16), ('S17', 'RUBBER', 17), ('S18', 'CAPSOLE', 18), ('S98', 'CUSTOM', 98);
        INSERT INTO soiling_area_map (sub_area_id, family_id, soiling_area_id, sort) VALUES
          ('340', '51.4', 'S12', 8), ('340', '51.4', 'S98', 12),
          ('400', '51.4', 'S14', 1), ('400', '51.4', 'S15', 2), ('400', '51.4', 'S16', 3),
          ('400', '51.4', 'S17', 4), ('400', '51.4', 'S18', 5),
          ('400', '51.5', 'S14', 1), ('400', '51.5', 'S16', 2), ('400', '51.5', 'S17', 3);
      `);
      const id = await insertSubmission(
        c,
        submissionRow({ qty_defect: 1, qty_b_grade: 0, photo_count: 0, defect_rate: '0.03333' }),
      );
      await insertSoilingFinding(c, [id, 'S10', 'COLLAR OUT']);
      return id;
    },
    { commit: true },
  );

  const version = await all(`SELECT value FROM settings WHERE key = 'master_version'`);
  const through0011 = listMigrations().filter((m) => m.version < '0012');
  expect((await asOwner(() => migrate(db.client, through0011))).applied).toEqual([
    '0011_update_soiling_areas',
  ]);
  expect(await all(`SELECT value FROM settings WHERE key = 'master_version'`)).toEqual([
    { value: String(Number(version[0]!.value) + 1) },
  ]);
  expect(
    await all(`SELECT m.sub_area_id, m.family_id, array_agg(a.name ORDER BY m.sort) AS choices
                 FROM soiling_area_map m JOIN soiling_areas a ON a.id = m.soiling_area_id
                WHERE m.active AND a.active
                GROUP BY m.sub_area_id, m.family_id ORDER BY m.sub_area_id, m.family_id`),
  ).toEqual([
    {
      sub_area_id: '340',
      family_id: '51.4',
      choices: ['COLLAR', 'QUARTER', 'OVERLAY', 'MUDGUARD', 'CUSTOM'],
    },
    {
      sub_area_id: '400',
      family_id: '51.4',
      choices: ['SIDE WALL', 'ARIANCE STITCHING', 'MIDSOLE', 'OUTSOLE'],
    },
    { sub_area_id: '400', family_id: '51.5', choices: ['SIDE WALL', 'MIDSOLE', 'OUTSOLE'] },
  ]);
  expect(
    await all(`SELECT id, active FROM soiling_areas WHERE id IN ('S16', 'S17', 'S18') ORDER BY id`),
  ).toEqual(['S16', 'S17', 'S18'].map((id) => ({ id, active: false })));
  expect(
    await all('SELECT soiling_area_name FROM v_findings WHERE submission_id = $1', [historicalId]),
  ).toEqual([{ soiling_area_name: 'COLLAR OUT' }]);
  const master = new PgMasterDataRepository(new Database(db.pool('m100_app')));
  expect(await master.findSoilingMap(['S16'])).toEqual(
    expect.arrayContaining([
      { subAreaId: '400', familyId: '51.4', soilingAreaId: 'S16', order: 3, soilingAreaName: 'IP' },
      { subAreaId: '400', familyId: '51.5', soilingAreaId: 'S16', order: 2, soilingAreaName: 'IP' },
    ]),
  );
  expect((await asOwner(() => migrate(db.client, through0011))).applied).toEqual([]);
});
