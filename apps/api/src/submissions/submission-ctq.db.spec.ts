/**
 * Submissions and the master document on the adidas CTQ / FTW catalogue (ADR-026, doc 04 §3.2, §4.2): FTW defect
 * codes and photo parts `photo_320.04`, a defect without category, the description snapshot, and a session started
 * on the old catalogue that is sent after the switch.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defaultMapping, type DefectId, type Finding } from '@m100/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../app';
import { AppModule } from '../app.module';
import { TokenSigner } from '../auth/jwt';
import { TabletTokens } from '../auth/tablet-token';
import { Database } from '../db/database';
import { importCatalogue, loadStoredCatalogue } from '../import/import-catalogue';
import { IMPORT_ACTOR, importMaster, pgImportRepositories } from '../import/import-master';
import { CATALOGUE_COLUMNS, LEGACY_COLUMNS, parseCatalogue } from '../import/parse-catalogue';
import { parseMaster } from '../import/parse-master';
import { readCatalogue } from '../import/sources';
import { createTestDatabase, type TestDatabase } from '../testing/database';
import { registerDevice, type TestDevice } from '../testing/devices';
import { testConfig, testJwtKey } from '../testing/env';
import { fixtureTables } from '../testing/master-fixtures';
import { expectMatchesSpec, expectProblem } from '../testing/openapi';
import { sha256Hex } from './multipart';

const workbook = join(
  resolve(__dirname, '..', '..', '..', '..'),
  'reference',
  'mapping',
  'defect-mapping-ctq.xlsx',
);
const oldMapping = defaultMapping();

let testDb: TestDatabase;
let db: Database;
let app: NestExpressApplication;
let photoDir: string;

async function loadCatalogue(archiveMissing: boolean): Promise<void> {
  const problems: string[] = [];
  const parsed = parseCatalogue(
    await readCatalogue(workbook, CATALOGUE_COLUMNS, LEGACY_COLUMNS),
    await loadStoredCatalogue(db),
    (_, message) => problems.push(message),
  );
  expect(problems).toEqual([]);
  await importCatalogue(db, pgImportRepositories(db), parsed, {
    dryRun: false,
    archiveMissing,
    actor: IMPORT_ACTOR,
    file: 'defect-mapping-ctq.xlsx',
  });
}

beforeAll(async () => {
  testDb = await createTestDatabase({ migrated: true });
  db = new Database(testDb.pool('m100_app'));
  await importMaster(db, pgImportRepositories(db), parseMaster(await fixtureTables()), {
    dryRun: false,
  });
  // Both catalogues active, as on the server between the catalogue load and the switch.
  await loadCatalogue(false);
  photoDir = mkdtempSync(join(tmpdir(), 'm100-ctq-'));
  const moduleRef = await Test.createTestingModule({
    imports: [
      AppModule.forConfig(
        testConfig({
          databaseUrl: testDb.url('m100_app'),
          photoStore: { kind: 'disk', dir: photoDir },
        }),
      ),
    ],
  }).compile();
  app = configureApp(moduleRef.createNestApplication<NestExpressApplication>());
  await app.init();
});

afterAll(async () => {
  await app?.close();
  await testDb?.drop();
  rmSync(photoDir, { recursive: true, force: true });
});

interface Tablet {
  device: TestDevice;
  token: string;
}

async function tablet(): Promise<Tablet> {
  const device = await registerDevice(testDb.client);
  const { token } = new TabletTokens(new TokenSigner(testJwtKey())).issue({
    sub: 'TEST BUDI',
    lvl: 'PSI lv.2',
    fac: 'F 1',
    cel: 'F1-1',
    dev: device.id,
  });
  return { device, token };
}

type BodyFinding = Omit<Finding, 'familyId'>;

const at = (second: number) => `2026-11-28T09:00:${String(second).padStart(2, '0')}.000+07:00`;

/** PSI lv.2, 30 pairs on a partial of 30 (ADR-021), with the given findings and a photo for each defect. */
function send(t: Tablet, findings: BodyFinding[]) {
  const uuid = randomUUID();
  const ids = [...new Set(findings.map((f) => f.defectId))];
  const photos = new Map(
    ids.map((id) => [
      id,
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`${uuid}:${id}`)]),
    ]),
  );
  const json = JSON.stringify({
    submissionUuid: uuid,
    sealedAt: '2026-11-28T09:30:00.000+07:00',
    appVersion: '1.0.0',
    user: { username: 'TEST BUDI', level: 'PSI lv.2' },
    factory: 'F 1',
    cell: 'F1-1',
    po: 'CX-0902368685',
    partial: { number: 1, qty: 30 },
    counts: { rework: 10, bGrade: 2, noDefect: 18, reworkApproved: 0 },
    photoRule: 'ALL',
    findings,
    photos: ids.map((id) => ({
      defectId: id,
      part: `photo_${id}`,
      sha256: sha256Hex(photos.get(id)!),
    })),
  });
  let req = request(app.getHttpServer())
    .post('/v1/submissions')
    .set('X-Device-Key', t.device.key)
    .set('Authorization', `Bearer ${t.token}`)
    .attach('submission', Buffer.from(json), {
      filename: 'submission.json',
      contentType: 'application/json',
    });
  for (const [id, bytes] of photos) {
    req = req.attach(`photo_${id}`, bytes, { filename: `${id}.jpg`, contentType: 'image/jpeg' });
  }
  return { uuid, req };
}

const ftw = (
  defectId: DefectId,
  areaId: string,
  subAreaId: string,
  qty: number,
  inspectionType: 'REWORK' | 'B-GRADE',
  second: number,
): BodyFinding => ({
  inspectionType,
  areaId,
  subAreaId,
  defectId,
  qty,
  firstRecordedAt: at(second),
});

/** A finding of the old catalogue on its first map row. */
function old(
  defectId: DefectId,
  qty: number,
  inspectionType: 'REWORK' | 'B-GRADE',
  second: number,
): BodyFinding {
  const entry = oldMapping.map.find((e) => e.defectId === defectId)!;
  return {
    inspectionType,
    areaId: entry.areaId,
    subAreaId: entry.subAreaId,
    defectId,
    qty,
    firstRecordedAt: at(second),
  };
}

describe('the master document (doc 04 §3.2, ADR-026)', () => {
  it('carries the description and a null category', async () => {
    const t = await tablet();
    const res = await request(app.getHttpServer())
      .get('/v1/master-data')
      .set('X-Device-Key', t.device.key)
      .set('Authorization', `Bearer ${t.token}`);
    expect(res.status).toBe(200);
    expectMatchesSpec(res, 'get', '/master-data');
    const defects = (
      res.body as {
        defects: { id: string; classification: string | null; description?: string | null }[];
      }
    ).defects;
    expect(defects.find((d) => d.id === '200.02')).toMatchObject({
      classification: 'MAJOR',
      description: '>2 dots, >=2mm',
    });
    expect(defects.find((d) => d.id === '1400')).toMatchObject({ classification: null });
    expect(defects.find((d) => d.id === 'D035')).toMatchObject({ description: null });
  });
});

describe('a submission on the FTW catalogue (doc 04 §4.2, ADR-026)', () => {
  it('stores FTW findings, a defect without category, the description and photos 320.04.jpg', async () => {
    const t = await tablet();
    const { uuid, req } = send(t, [
      ftw('320.04', '300', '320', 2, 'REWORK', 1),
      ftw('200.18', '200', '200', 1, 'B-GRADE', 2),
      ftw('200.02', '200', '200', 1, 'B-GRADE', 3),
    ]);
    const res = await req;
    expect(res.status).toBe(201);
    const findings = (
      await testDb.client.query(
        `SELECT defect_id, family_id, severity, defect_description FROM submission_findings
          WHERE submission_id = $1 ORDER BY defect_id`,
        [uuid],
      )
    ).rows;
    expect(findings).toEqual([
      {
        defect_id: '200.02',
        family_id: '51.4',
        severity: 'MAJOR',
        defect_description: '>2 dots, >=2mm',
      },
      { defect_id: '200.18', family_id: '51.14', severity: null, defect_description: null },
      { defect_id: '320.04', family_id: '41.12', severity: 'MAJOR', defect_description: null },
    ]);
    const keys = (
      await testDb.client.query<{ object_key: string }>(
        `SELECT object_key FROM submission_photos WHERE submission_id = $1 ORDER BY defect_id`,
        [uuid],
      )
    ).rows.map((r) => r.object_key);
    expect(keys).toEqual([
      `submissions/2026/11/${uuid}/200.02.jpg`,
      `submissions/2026/11/${uuid}/200.18.jpg`,
      `submissions/2026/11/${uuid}/320.04.jpg`,
    ]);
    for (const key of keys) expect(existsSync(join(photoDir, ...key.split('/')))).toBe(true);
    // Top 5: equal quantities of 1 rank MAJOR before no category.
    const top = (
      await testDb.client.query<{ defect_id: string }>(
        `SELECT defect_id FROM v_top5 WHERE submission_id = $1 ORDER BY rank_in_submission`,
        [uuid],
      )
    ).rows.map((r) => r.defect_id);
    expect(top).toEqual(['320.04', '200.02', '200.18']);
  });

  it.each([
    ['an FTW code with one decimal', '320.4'],
    ['a code of neither form', 'X320'],
  ])('refuses %s with 422', async (_, defectId) => {
    const t = await tablet();
    const { req } = send(t, [ftw(defectId, '300', '320', 3, 'REWORK', 1)]);
    expectProblem(await req, 422, 'VALIDATION_FAILED');
  });
});

describe('a session started on the old catalogue (ADR-026 decision 8)', () => {
  it('is accepted after the old catalogue is archived', async () => {
    await loadCatalogue(true);
    expect(
      Number(
        (
          await testDb.client.query<{ n: string }>(
            `SELECT count(*) AS n FROM area_map WHERE active AND id !~ '^M-'`,
          )
        ).rows[0]!.n,
      ),
    ).toBe(0);
    const t = await tablet();
    const { uuid, req } = send(t, [
      old('D035', 2, 'REWORK', 1),
      old('D082', 1, 'B-GRADE', 2),
      old('D049', 1, 'B-GRADE', 3),
    ]);
    const res = await req;
    expect(res.status).toBe(201);
    expect(
      (
        await testDb.client.query(
          `SELECT defect_id, catalog_defect_id FROM v_findings WHERE submission_id = $1 ORDER BY defect_id`,
          [uuid],
        )
      ).rows.map((r: { defect_id: string; catalog_defect_id: string | null }) => [
        r.defect_id,
        r.catalog_defect_id,
      ]),
    ).toEqual([
      ['D035', '320.04'],
      ['D049', '340.05'],
      ['D082', '500.02'],
    ]);
  });
});

it('submits and corrects all 109 catalogue defects with ALL photos and numeric areas', async () => {
  const t = await tablet();
  const entries = (
    await testDb.client.query<{ area_id: string; sub_area_id: string; defect_id: string }>(
      "SELECT area_id, sub_area_id, defect_id FROM area_map WHERE active AND defect_id ~ '^[0-9]' ORDER BY defect_id",
    )
  ).rows;
  expect(entries).toHaveLength(109);
  const fs = entries.map((e) => ftw(e.defect_id, e.area_id, e.sub_area_id, 1, 'REWORK', 1));
  const { uuid, req } = send(t, fs);
  const submitted = await req;
  expect(submitted.status).toBe(201);
  expectMatchesSpec(submitted, 'post', '/submissions');
  expect(
    (await testDb.client.query('SELECT 1 FROM submission_photos WHERE submission_id = $1', [uuid]))
      .rows,
  ).toHaveLength(109);
  const { createAdmin, pgAdminAccountRepositories } = await import('../admin/admin-accounts');
  await createAdmin(db, pgAdminAccountRepositories(db), {
    username: 'ctq-corrector',
    password: 'ctq-corrector-password',
    actor: 'script:admin:create',
  });
  const login = await request(app.getHttpServer())
    .post('/v1/admin/auth/login')
    .set('X-Requested-With', 'm100-admin')
    .send({ username: 'ctq-corrector', password: 'ctq-corrector-password' });
  expect(login.status).toBe(204);
  const cookie = ([] as string[]).concat(login.headers['set-cookie'] ?? [])[0]!.split(';')[0]!;
  const revision = {
    revisionId: randomUUID(),
    baseRevisionNo: 0,
    reason: 'Correct one FTW finding after inspection',
    sealedAt: '2026-11-28T09:30:00.000+07:00',
    username: 'TEST BUDI',
    factory: 'F 1',
    cell: 'F1-1',
    po: 'CX-0902368685',
    partial: { number: 1, qty: 30 },
    counts: { rework: 10, bGrade: 2, noDefect: 18, reworkApproved: 0 },
    findings: fs.map((f, i) => ({ ...f, qty: i === 0 ? 2 : 1 })),
    photos: entries.map((e) => ({ defectId: e.defect_id, keep: true })),
  };
  const corrected = await request(app.getHttpServer())
    .post(`/v1/admin/submissions/${uuid}/revisions`)
    .set('Cookie', cookie)
    .set('X-Requested-With', 'm100-admin')
    .field('revision', JSON.stringify(revision));
  expect(corrected.status).toBe(201);
  expectMatchesSpec(corrected, 'post', '/admin/submissions/{id}/revisions');
  expect(
    (
      await testDb.client.query(
        'SELECT 1 FROM submission_revision_findings WHERE revision_id IN (SELECT id FROM submission_revisions WHERE submission_id = $1)',
        [uuid],
      )
    ).rows,
  ).toHaveLength(109);
  expect(
    (
      await testDb.client.query(
        'SELECT qty FROM submission_findings WHERE submission_id = $1 AND defect_id = $2',
        [uuid, entries[0]!.defect_id],
      )
    ).rows,
  ).toEqual([{ qty: 1 }]);
});
