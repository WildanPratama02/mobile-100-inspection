import { Database } from '../db/database';
import { createTestDatabase, type TestDatabase } from '../testing/database';
import { PgShasRepository, type ShasMappingRow, type ShasPdf } from './shas.repository';

let db: TestDatabase;
let app: Database;
let repo: PgShasRepository;

const USA = 'SHAS - 600000 - U.S.A.pdf';
const MEXICO = 'SHAS - 652014 - ADIDAS INDUSTRIAL, S.A. DE C.V..pdf';
const IT33 = 'SHAS - IT33 - Adidas International Trading AG.pdf';

const FIRST: ShasMappingRow[] = [
  { po: '0903117961', serviceIdentifier: '600000', fileName: USA },
  { po: '0903113251', serviceIdentifier: '600000', fileName: USA },
  { po: '0903673033', serviceIdentifier: '652014', fileName: MEXICO },
  { po: '4502535275-1', serviceIdentifier: 'IT33', fileName: IT33 },
];

const pdf = (serviceIdentifier: string, sha256: string, sizeBytes = 1234): ShasPdf => ({
  storeKey: `shas/${serviceIdentifier}/${sha256}.pdf`,
  sizeBytes,
  sha256,
  uploadedAt: new Date('2026-12-01T09:00:00+07:00'),
  uploadedBy: 'admin:qip.digital',
});

const mapping = async () =>
  (
    await db.client.query<{ po: string; service_identifier: string }>(
      'SELECT po, service_identifier FROM po_shas_map ORDER BY po',
    )
  ).rows.map((r) => [r.po, r.service_identifier]);

beforeAll(async () => {
  db = await createTestDatabase({ migrated: true });
  app = new Database(db.pool('m100_app'));
  repo = new PgShasRepository(app);
});
afterAll(async () => {
  await db?.drop();
});

describe('PgShasRepository mapping (doc 02 §5.2, ADR-028 decision 2)', () => {
  it('reports a first list as all new without writing anything (dry run)', async () => {
    expect(await repo.diffMapping(FIRST)).toEqual({
      added: 4,
      changed: 0,
      removed: 0,
      unchanged: 0,
      documentsAdded: 3,
      documentsRenamed: 0,
    });
    expect(await mapping()).toEqual([]);
  });

  it('stores the list, POs exactly as text, documents without PDF', async () => {
    const diff = await app.transaction((tx) => repo.replaceMapping(FIRST, tx));
    expect(diff).toMatchObject({ added: 4, documentsAdded: 3 });
    expect(await mapping()).toEqual([
      ['0903113251', '600000'],
      ['0903117961', '600000'],
      ['0903673033', '652014'],
      ['4502535275-1', 'IT33'],
    ]);
    expect(await repo.findDocument('652014')).toEqual({
      serviceIdentifier: '652014',
      fileName: MEXICO,
      poCount: 1,
      pdf: null,
    });
    expect(await repo.totals()).toEqual({ pos: 4, documents: 3, withPdf: 0 });
  });

  it('reports a second identical run as unchanged', async () => {
    expect(await app.transaction((tx) => repo.replaceMapping(FIRST, tx))).toEqual({
      added: 0,
      changed: 0,
      removed: 0,
      unchanged: 4,
      documentsAdded: 0,
      documentsRenamed: 0,
    });
  });

  it('replaces the whole mapping: missing POs removed, their documents and PDFs kept', async () => {
    await app.transaction((tx) => repo.setPdf('IT33', pdf('IT33', 'a1'.repeat(32)), tx));
    const second: ShasMappingRow[] = [
      { po: '0903117961', serviceIdentifier: '652014', fileName: MEXICO },
      { po: '0903999999', serviceIdentifier: '600000', fileName: 'SHAS - 600000 - USA.pdf' },
    ];
    expect(await app.transaction((tx) => repo.replaceMapping(second, tx))).toEqual({
      added: 1,
      changed: 1,
      removed: 3,
      unchanged: 0,
      documentsAdded: 0,
      documentsRenamed: 1,
    });
    expect(await mapping()).toEqual([
      ['0903117961', '652014'],
      ['0903999999', '600000'],
    ]);
    expect(await repo.findDocument('600000')).toMatchObject({
      fileName: 'SHAS - 600000 - USA.pdf',
      poCount: 1,
    });
    expect(await repo.findDocument('IT33')).toMatchObject({
      poCount: 0,
      pdf: pdf('IT33', 'a1'.repeat(32)),
    });
  });

  it('writes nothing when the transaction rolls back', async () => {
    const before = await mapping();
    await expect(
      app.transaction(async (tx) => {
        await repo.replaceMapping(FIRST, tx);
        throw new Error('audit failed');
      }),
    ).rejects.toThrow('audit failed');
    expect(await mapping()).toEqual(before);
  });

  it('empties the mapping with an empty list', async () => {
    await app
      .transaction(async (tx) => {
        expect(await repo.replaceMapping([], tx)).toMatchObject({ removed: 2 });
        expect((await repo.totals(tx)).pos).toBe(0);
        throw new Error('rollback');
      })
      .catch(() => undefined);
    expect((await repo.totals()).pos).toBe(2);
  });
});

describe('PgShasRepository PDFs and lookups (doc 02 §5.2, doc 04 §3.5)', () => {
  beforeAll(async () => {
    await app.transaction((tx) => repo.replaceMapping(FIRST, tx));
  });

  it('shows a PO to the tablet only once its document has a PDF', async () => {
    expect(await repo.findForPo('0903117961')).toBeNull();
    expect(
      await app.transaction((tx) => repo.setPdf('600000', pdf('600000', 'b2'.repeat(32)), tx)),
    ).toBeNull();
    expect(await repo.findForPo('0903117961')).toEqual({
      po: '0903117961',
      serviceIdentifier: '600000',
      fileName: USA,
      storeKey: `shas/600000/${'b2'.repeat(32)}.pdf`,
      sha256: 'b2'.repeat(32),
      sizeBytes: 1234,
      uploadedAt: new Date('2026-12-01T09:00:00+07:00'),
    });
    expect(await repo.findForPo('903117961')).toBeNull();
    expect(await repo.findForPo('0903999999')).toBeNull();
  });

  it('returns the previous PDF when a new one replaces it, and nothing for an unknown document', async () => {
    const next = pdf('600000', 'c3'.repeat(32), 99);
    expect(await app.transaction((tx) => repo.setPdf('600000', next, tx))).toEqual(
      pdf('600000', 'b2'.repeat(32)),
    );
    expect((await repo.findDocument('600000'))?.pdf).toEqual(next);
    expect(
      await app.transaction((tx) => repo.setPdf('999999', pdf('999999', 'd4'.repeat(32)), tx)),
    ).toBeUndefined();
  });

  it('matches a file name ignoring case, commas and dots kept', async () => {
    expect(await repo.findByFileName(MEXICO.toLowerCase())).toBe('652014');
    expect(await repo.findByFileName('shas - 600000 - u.s.a.PDF')).toBe('600000');
    expect(await repo.findByFileName('SHAS - 600000 - U.S.A')).toBeNull();
  });

  it('lists documents by Service Identifier, with search and the missing-PDF filter', async () => {
    const ids = (docs: { serviceIdentifier: string }[]) => docs.map((d) => d.serviceIdentifier);
    expect(ids(await repo.listDocuments())).toEqual(['600000', '652014', 'IT33']);
    expect(ids(await repo.listDocuments({ search: 'adidas' }))).toEqual(['652014', 'IT33']);
    expect(ids(await repo.listDocuments({ search: 'it3' }))).toEqual(['IT33']);
    // IT33 kept the PDF of the earlier test; 652014 has none.
    expect(ids(await repo.listDocuments({ missingPdf: true }))).toEqual(['652014']);
    expect(ids(await repo.listDocuments({ search: '%' }))).toEqual([]);
    expect(await repo.totals()).toEqual({ pos: 4, documents: 3, withPdf: 2 });
  });

  it('finds mapped POs by any part of the number, ordered, limited', async () => {
    expect(await repo.findPos('-1', 50)).toEqual([
      { po: '4502535275-1', serviceIdentifier: 'IT33', fileName: IT33, hasPdf: true },
    ]);
    expect((await repo.findPos('0903', 50)).map((m) => m.po)).toEqual([
      '0903113251',
      '0903117961',
      '0903673033',
    ]);
    expect(await repo.findPos('0903', 1)).toHaveLength(1);
    expect(await repo.findPos('_', 50)).toEqual([]);
  });
});

describe('PgShasRepository delete (doc 02 §5.2, AC-14.11)', () => {
  it('refuses a document a PO uses and deletes an unused one with its key', async () => {
    expect(await app.transaction((tx) => repo.deleteDocument('600000', tx))).toEqual({
      status: 'in_use',
      poCount: 2,
    });
    await app.transaction((tx) =>
      repo.replaceMapping(
        FIRST.filter((r) => r.serviceIdentifier !== '600000'),
        tx,
      ),
    );
    expect(await app.transaction((tx) => repo.deleteDocument('600000', tx))).toEqual({
      status: 'deleted',
      storeKey: `shas/600000/${'c3'.repeat(32)}.pdf`,
    });
    expect(await repo.findDocument('600000')).toBeNull();
    expect(await app.transaction((tx) => repo.deleteDocument('600000', tx))).toEqual({
      status: 'not_found',
    });
  });
});
