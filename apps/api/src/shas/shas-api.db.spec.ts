/**
 * The SHAS API (ADR-028): admin import, PDF upload, list, lookup, view and delete (doc 04 §8.3) and the tablet's two
 * reads (doc 04 §3.5), against a real database and a disk store.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../app';
import { AppModule } from '../app.module';
import { createAdmin, pgAdminAccountRepositories } from '../admin/admin-accounts';
import { TokenSigner } from '../auth/jwt';
import { TabletTokens } from '../auth/tablet-token';
import { Database } from '../db/database';
import { findReferenceFile } from '../import/sources';
import { createTestDatabase, type TestDatabase } from '../testing/database';
import { registerDevice, type TestDevice } from '../testing/devices';
import { testConfig, testJwtKey } from '../testing/env';
import { expectMatchesSpec, expectProblem } from '../testing/openapi';
import type { AdminShasList, ShasImportReport, ShasInfo, ShasUploadResult } from './shas.service';

const BOM = String.fromCharCode(0xfeff);
let testDb: TestDatabase;
let photoDir: string;
let app: NestExpressApplication;
let cookie: string;
let tablet: TestDevice;
let token: string;

const PASSWORD = 'a-strong-password-1';
const XRW = { 'X-Requested-With': 'm100-admin' };
const USA = 'SHAS - 600000 - U.S.A.pdf';
const MAPPING = readFileSync(findReferenceFile('Mapping_PO_SHAS.csv'));

let counter = 0;
const nextIp = () => {
  counter += 1;
  return `10.28.${Math.floor(counter / 250)}.${counter % 250}`;
};

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`, 'latin1');
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const binary = (res: request.Response, done: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

const admin = () => {
  const agent = request(app.getHttpServer());
  return {
    get: (path: string) =>
      agent.get(`/v1${path}`).set('X-Forwarded-For', nextIp()).set('Cookie', cookie),
    post: (path: string) =>
      agent.post(`/v1${path}`).set('X-Forwarded-For', nextIp()).set('Cookie', cookie).set(XRW),
    delete: (path: string) =>
      agent.delete(`/v1${path}`).set('X-Forwarded-For', nextIp()).set('Cookie', cookie).set(XRW),
  };
};
const importMapping = (file: Buffer, dryRun: boolean, name = 'Mapping_PO_SHAS.csv') =>
  admin().post(`/admin/shas/import?dryRun=${dryRun}`).attach('file', file, name);
const uploadFiles = (files: { bytes: Buffer; name: string }[], serviceIdentifier?: string) => {
  let req = admin().post('/admin/shas/files');
  if (serviceIdentifier !== undefined) req = req.field('serviceIdentifier', serviceIdentifier);
  for (const f of files) req = req.attach('file', f.bytes, f.name);
  return req;
};
const tabletGet = (path: string) =>
  request(app.getHttpServer())
    .get(`/v1${path}`)
    .set('X-Device-Key', tablet.key)
    .set('Authorization', `Bearer ${token}`);

const count = async (sql: string) =>
  Number((await testDb.client.query<{ n: string }>(`SELECT (${sql})::int AS n`)).rows[0]!.n);
const audits = (action: string) =>
  count(`SELECT count(*) FROM audit_log WHERE action = '${action}'`);
const csv = (lines: string[]) =>
  Buffer.from(`${BOM}PO,Service Identifier,File SHAS\r\n${lines.join('\r\n')}\r\n`, 'utf8');
const stored = (key: string) => join(photoDir, ...key.split('/'));

beforeAll(async () => {
  testDb = await createTestDatabase({ migrated: true });
  const db = new Database(testDb.pool('m100_app'));
  // An Admin without the Super Admin role: SHAS is for both roles (ADR-028 decision 4).
  await createAdmin(db, pgAdminAccountRepositories(db), {
    username: 'qip.shas',
    password: PASSWORD,
    actor: 'script:admin:create',
    role: 'admin',
  });
  tablet = await registerDevice(testDb.client, 'Tablet SHAS');
  token = new TabletTokens(new TokenSigner(testJwtKey())).issue({
    sub: 'TEST BUDI',
    lvl: 'PSI lv.1',
    fac: 'F 1',
    cel: 'F1-1',
    dev: tablet.id,
  }).token;
  photoDir = mkdtempSync(join(tmpdir(), 'm100-shas-'));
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
  app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }));
  await app.init();
  const login = await request(app.getHttpServer())
    .post('/v1/admin/auth/login')
    .set(XRW)
    .set('X-Forwarded-For', '10.28.255.1')
    .send({ username: 'qip.shas', password: PASSWORD });
  expect(login.status).toBe(204);
  cookie = ([] as string[]).concat(login.headers['set-cookie'] ?? [])[0]!.split(';')[0]!;
});

afterAll(async () => {
  await app?.close();
  await testDb?.drop();
  if (photoDir) rmSync(photoDir, { recursive: true, force: true });
});

describe('POST /admin/shas/import (doc 02 §5.2, AC-14.9)', () => {
  const firstLoad = {
    read: 5604,
    skipped: 64,
    noShas: 11,
    added: 5529,
    changed: 0,
    removed: 0,
    unchanged: 0,
    documentsAdded: 141,
    documentsRenamed: 0,
  };

  it('reports the dry run of the reference list without writing anything', async () => {
    const res = await importMapping(MAPPING, true);
    expect(res.status).toBe(200);
    expectMatchesSpec(res, 'post', '/admin/shas/import');
    expect(res.body).toEqual({ dryRun: true, counts: firstLoad, errors: [] });
    expect(await count('SELECT count(*) FROM po_shas_map')).toBe(0);
    expect(await audits('shas.import')).toBe(0);
  });

  it('applies it with one audit row, and a second identical run changes and logs nothing', async () => {
    const res = await importMapping(MAPPING, false);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ dryRun: false, counts: firstLoad, errors: [] });
    expect(await count('SELECT count(*) FROM po_shas_map')).toBe(5529);
    expect(await count('SELECT count(*) FROM shas_documents')).toBe(141);
    expect(await count(`SELECT count(*) FROM po_shas_map WHERE po = '4502535275-1'`)).toBe(1);
    expect(await audits('shas.import')).toBe(1);

    const again = await importMapping(MAPPING, false);
    expect((again.body as ShasImportReport).counts).toMatchObject({
      added: 0,
      removed: 0,
      unchanged: 5529,
    });
    expect(await audits('shas.import')).toBe(1);
  });

  it('reports row errors in a dry run and refuses to apply them, writing nothing', async () => {
    const file = csv([
      '0903117961,600000,SHAS - 600000 - U.S.A.pdf',
      '0903117961,IT33,SHAS - IT33 - Adidas International Trading AG.pdf',
      '0903999999,600000,notes.docx',
    ]);
    const dry = await importMapping(file, true);
    expect(dry.status).toBe(200);
    expect((dry.body as ShasImportReport).errors.map((e) => e.row)).toEqual([2, 3, 4]);

    const applied = await importMapping(file, false);
    const problem = expectProblem(applied, 422, 'IMPORT_INVALID');
    expect(problem.errors?.map((e) => e.path)).toEqual(['baris 2', 'baris 3', 'baris 4']);
    expect(await count('SELECT count(*) FROM po_shas_map')).toBe(5529);
  });

  it('refuses a file without data rows or without a column, also as a dry run', async () => {
    expectProblem(await importMapping(csv([]), true), 422, 'IMPORT_INVALID');
    const noColumn = Buffer.from('PO,File SHAS\r\n0903117961,a.pdf\r\n', 'utf8');
    expectProblem(await importMapping(noColumn, true), 422, 'IMPORT_INVALID');
    expectProblem(
      await admin().post('/admin/shas/import?dryRun=maybe').attach('file', MAPPING, 'm.csv'),
      422,
      'VALIDATION_FAILED',
    );
  });
});

describe('POST /admin/shas/files (doc 02 §5.2, AC-14.10)', () => {
  const usa1 = pdf('USA version 1');

  it('stores matched PDFs and names each refused file, in the order sent', async () => {
    const big = Buffer.concat([pdf('big'), Buffer.alloc(20 * 1024 * 1024)]);
    const res = await uploadFiles([
      { bytes: usa1, name: USA.toLowerCase() },
      { bytes: pdf('IT33'), name: 'SHAS - IT33 - another title.pdf' },
      { bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), name: 'SHAS - 652014 - photo.pdf' },
      { bytes: big, name: 'SHAS - 652013 - big.pdf' },
      { bytes: pdf('unknown'), name: 'unknown.pdf' },
    ]);
    expect(res.status).toBe(200);
    expectMatchesSpec(res, 'post', '/admin/shas/files');
    const results = (res.body as { results: ShasUploadResult[] }).results;
    expect(results.map((r) => [r.fileName, r.serviceIdentifier, r.status, r.code])).toEqual([
      [USA.toLowerCase(), '600000', 'uploaded', undefined],
      ['SHAS - IT33 - another title.pdf', 'IT33', 'uploaded', undefined],
      ['SHAS - 652014 - photo.pdf', undefined, 'error', 'NOT_PDF'],
      ['SHAS - 652013 - big.pdf', undefined, 'error', 'TOO_LARGE'],
      ['unknown.pdf', undefined, 'error', 'NO_MATCH'],
    ]);
    expect(readFileSync(stored(`shas/600000/${sha(usa1)}.pdf`))).toEqual(usa1);
    expect(await audits('shas.upload')).toBe(2);
  });

  it('changes nothing for the same bytes, and drops the old object for a new version', async () => {
    const same = await uploadFiles([{ bytes: usa1, name: USA }]);
    expect((same.body as { results: ShasUploadResult[] }).results[0]!.status).toBe('unchanged');
    expect(await audits('shas.upload')).toBe(2);

    const usa2 = pdf('USA version 2');
    const next = await uploadFiles([{ bytes: usa2, name: USA }]);
    expect((next.body as { results: ShasUploadResult[] }).results[0]!.status).toBe('uploaded');
    expect(existsSync(stored(`shas/600000/${sha(usa1)}.pdf`))).toBe(false);
    expect(existsSync(stored(`shas/600000/${sha(usa2)}.pdf`))).toBe(true);
  });

  it('stores one file for a named Service Identifier whatever its name', async () => {
    const res = await uploadFiles([{ bytes: pdf('Mexico'), name: 'scan 01.pdf' }], '652014');
    expect((res.body as { results: ShasUploadResult[] }).results[0]).toMatchObject({
      serviceIdentifier: '652014',
      status: 'uploaded',
    });
    const two = await uploadFiles(
      [
        { bytes: pdf('a'), name: 'a.pdf' },
        { bytes: pdf('b'), name: 'b.pdf' },
      ],
      '652014',
    );
    expectProblem(two, 422, 'VALIDATION_FAILED');
  });

  it('refuses more than 10 files and stores none of them', async () => {
    const files = Array.from({ length: 11 }, (_, i) => ({
      bytes: pdf(`eleven ${i}`),
      name: 'SHAS - 688010 - ULTRASPORT.pdf',
    }));
    expectProblem(await uploadFiles(files), 413, 'PAYLOAD_TOO_LARGE');
    expect(
      await count(
        `SELECT count(*) FROM shas_documents WHERE service_identifier = '688010' AND store_key IS NOT NULL`,
      ),
    ).toBe(0);
  });
});

describe('admin reads (doc 04 §8.3)', () => {
  it('lists documents with totals and the missing-PDF filter', async () => {
    const all = await admin().get('/admin/shas');
    expect(all.status).toBe(200);
    expectMatchesSpec(all, 'get', '/admin/shas');
    expect((all.body as AdminShasList).totals).toEqual({ pos: 5529, documents: 141, withPdf: 3 });
    const usa = (all.body as AdminShasList).items.find((d) => d.serviceIdentifier === '600000');
    expect(usa).toMatchObject({ fileName: USA, hasPdf: true, uploadedBy: 'admin:qip.shas' });

    const missing = await admin().get('/admin/shas?missing=true');
    expect((missing.body as AdminShasList).items).toHaveLength(138);
    expectProblem(await admin().get('/admin/shas?other=1'), 422, 'VALIDATION_FAILED');
  });

  it('finds mapped POs by part of the number', async () => {
    const res = await admin().get('/admin/shas/pos?q=4502535275');
    expect(res.status).toBe(200);
    expectMatchesSpec(res, 'get', '/admin/shas/pos');
    expect((res.body as { items: unknown[] }).items[0]).toEqual({
      po: '4502535275-1',
      serviceIdentifier: 'IT33',
      fileName: 'SHAS - IT33 - Adidas International Trading AG.pdf',
      hasPdf: true,
    });
    expectProblem(await admin().get('/admin/shas/pos?q=45'), 422, 'VALIDATION_FAILED');
  });

  it('shows a PDF inline with its file name', async () => {
    const res = await admin().get('/admin/shas/600000/file').buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      "inline; filename*=UTF-8''SHAS%20-%20600000%20-%20U.S.A.pdf",
    );
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect((res.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expectProblem(await admin().get('/admin/shas/652013/file'), 404, 'NOT_FOUND');
  });
});

describe('tablet reads (doc 04 §3.5, FR-18)', () => {
  it('answers the SHAS of a mapped PO with a PDF', async () => {
    const res = await tabletGet('/pos/0903117961/shas');
    expect(res.status).toBe(200);
    expectMatchesSpec(res, 'get', '/pos/{po}/shas');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      po: '0903117961',
      serviceIdentifier: '600000',
      fileName: USA,
      sha256: sha(pdf('USA version 2')),
      sizeBytes: pdf('USA version 2').length,
    });
    expect((res.body as ShasInfo).uploadedAt).toMatch(/\+07:00$/);
  });

  it.each([
    ['a PO whose document has no PDF yet', '0903392886'],
    ['a PO marked TIDAK ADA DI SHAS', '0903650077'],
    ['an unmapped PO', '0999999999'],
    ['a PO without its leading zero', '903117961'],
  ])('answers SHAS_NOT_FOUND for %s', async (_, po) => {
    const res = await tabletGet(`/pos/${po}/shas`);
    expectMatchesSpec(res, 'get', '/pos/{po}/shas');
    expect(expectProblem(res, 404, 'SHAS_NOT_FOUND').detail).toBe(
      'SHAS belum tersedia untuk PO ini.',
    );
  });

  it('sends the PDF with its ETag and answers 304 to it', async () => {
    const usa2 = pdf('USA version 2');
    const res = await tabletGet('/shas/600000').buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers.etag).toBe(`"${sha(usa2)}"`);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.body).toEqual(usa2);

    const again = await tabletGet('/shas/600000').set('If-None-Match', `"${sha(usa2)}"`);
    expect(again.status).toBe(304);
    const old = await tabletGet('/shas/600000').set(
      'If-None-Match',
      `"${sha(pdf('USA version 1'))}"`,
    );
    expect(old.status).toBe(200);
    expectProblem(await tabletGet('/shas/652013'), 404, 'SHAS_NOT_FOUND');
  });

  it('keeps tablet and admin credentials apart', async () => {
    const noKey = await request(app.getHttpServer())
      .get('/v1/pos/0903117961/shas')
      .set('Authorization', `Bearer ${token}`);
    expect(noKey.status).toBe(401);
    const asAdmin = await request(app.getHttpServer())
      .get('/v1/shas/600000')
      .set('X-Forwarded-For', nextIp())
      .set('Cookie', cookie);
    expect(asAdmin.status).toBe(401);
    const asTablet = await request(app.getHttpServer())
      .get('/v1/admin/shas')
      .set('X-Device-Key', tablet.key)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', nextIp());
    expectProblem(asTablet, 401, 'ADMIN_AUTH_REQUIRED');
  });
});

describe('DELETE /admin/shas/{id} (AC-14.11)', () => {
  it('refuses a document a PO uses and deletes an unused one with its PDF', async () => {
    const used = await admin().delete('/admin/shas/600000');
    expect(expectProblem(used, 409, 'IN_USE').detail).toMatch(
      /^SHAS 600000 dipakai oleh \d+ PO\.$/,
    );

    // A list without the 600000 POs leaves the document unused.
    const small = csv(['0903673033,652014,"SHAS - 652014 - ADIDAS INDUSTRIAL, S.A. DE C.V..pdf"']);
    const applied = await importMapping(small, false, 'small.csv');
    expect((applied.body as ShasImportReport).counts).toMatchObject({
      removed: 5528,
      unchanged: 1,
    });

    const key = `shas/600000/${sha(pdf('USA version 2'))}.pdf`;
    const res = await admin().delete('/admin/shas/600000');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: true });
    expect(existsSync(stored(key))).toBe(false);
    expect(await audits('shas.delete')).toBe(1);
    expectProblem(await admin().delete('/admin/shas/600000'), 404, 'NOT_FOUND');
  });
});
