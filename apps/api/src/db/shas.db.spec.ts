/**
 * Migration 0013 (ADR-028, doc 02 v2.7 §3.8): `shas_documents` and `po_shas_map`. No existing table changes.
 */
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
const FOREIGN_KEY_VIOLATION = '23503';
/** ON DELETE RESTRICT refuses with restrict_violation, not foreign_key_violation. */
const RESTRICT_VIOLATION = '23001';
const SHA = 'ab'.repeat(32);

let db: TestDatabase;
const before = listMigrations().filter((m) => m.version < '0013');
const through0013 = listMigrations().filter((m) => m.version < '0014');
const snapshot: Record<string, Record<string, unknown>[]> = {};
const SUBMISSION_TABLES = ['submissions', 'submission_findings', 'submission_photos'];

const all = async (sql: string) => (await db.client.query<Record<string, unknown>>(sql)).rows;

async function asOwner<T>(fn: () => Promise<T>): Promise<T> {
  await db.client.query('SET ROLE m100_migrate');
  try {
    return await fn();
  } finally {
    await db.client.query('RESET ROLE');
  }
}

/** Runs `sql` as `m100_app` in a transaction that is rolled back. */
const asApp = (sql: string, params: unknown[] = []) =>
  db.as('m100_app', (c) => c.query(sql, params));

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(() => migrate(db.client, before));
  await db.as('m100_migrate', seedMasterData, { commit: true });
  await db.as(
    'm100_migrate',
    async (c) => {
      const id = await insertSubmission(c, submissionRow());
      for (const f of FINDINGS) await insertFinding(c, id, f);
      await insertPhoto(c, id, 'D001');
    },
    { commit: true },
  );
  for (const t of SUBMISSION_TABLES) snapshot[t] = await all(`SELECT * FROM ${t} ORDER BY 1`);
});

afterAll(async () => {
  await db?.drop();
});

describe('applying 0013', () => {
  it('applies once and leaves every submission row as written', async () => {
    expect((await asOwner(() => migrate(db.client, through0013))).applied).toEqual(['0013_shas']);
    for (const t of SUBMISSION_TABLES) {
      expect(await all(`SELECT * FROM ${t} ORDER BY 1`)).toEqual(snapshot[t]);
    }
    expect((await asOwner(() => migrate(db.client, through0013))).applied).toEqual([]);
  });
});

describe('shas_documents (doc 02 §3.8)', () => {
  const insertDocument = (serviceIdentifier: string, fileName: string) =>
    asApp('INSERT INTO shas_documents (service_identifier, file_name) VALUES ($1, $2)', [
      serviceIdentifier,
      fileName,
    ]);

  it('takes a document without PDF, as the import creates it', async () => {
    await expect(insertDocument('600000', 'SHAS - 600000 - U.S.A.pdf')).resolves.toMatchObject({
      rowCount: 1,
    });
    await expect(
      insertDocument('IT33', 'SHAS - IT33 - Adidas International Trading AG.PDF'),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it.each([
    ['an empty Service Identifier', '', 'a.pdf'],
    ['a Service Identifier with a space', '600 000', 'a.pdf'],
    ['a Service Identifier of 41 characters', 'A'.repeat(41), 'a.pdf'],
    ['a file name that is not a PDF', '600000', 'SHAS - 600000.docx'],
    ['a file name with surrounding spaces', '600000', ' a.pdf'],
  ])('refuses %s', async (_, serviceIdentifier, fileName) => {
    expect(await sqlState(insertDocument(serviceIdentifier, fileName))).toBe(CHECK_VIOLATION);
  });

  const withPdf = (columns: Record<string, unknown>) => {
    const row = {
      store_key: `shas/600000/${SHA}.pdf`,
      size_bytes: 1000,
      sha256: SHA,
      uploaded_at: new Date(),
      uploaded_by: 'admin:qip.digital',
      ...columns,
    };
    return asApp(
      `INSERT INTO shas_documents
         (service_identifier, file_name, store_key, size_bytes, sha256, uploaded_at, uploaded_by)
       VALUES ('600000', 'SHAS - 600000 - U.S.A.pdf', $1, $2, decode($3, 'hex'), $4, $5)`,
      [row.store_key, row.size_bytes, row.sha256, row.uploaded_at, row.uploaded_by],
    );
  };

  it('takes a complete PDF with its content-addressed key and a size up to 20 MB', async () => {
    await expect(withPdf({})).resolves.toMatchObject({ rowCount: 1 });
    await expect(withPdf({ size_bytes: 20 * 1024 * 1024 })).resolves.toMatchObject({
      rowCount: 1,
    });
  });

  it.each([
    ['without its uploader', { uploaded_by: null }],
    ['without its key', { store_key: null }],
    ['without its SHA-256', { store_key: null, sha256: null }],
    ['with a key of another SHA-256', { store_key: `shas/600000/${'cd'.repeat(32)}.pdf` }],
    ['with a key of another Service Identifier', { store_key: `shas/IT33/${SHA}.pdf` }],
    ['above 20 MB', { size_bytes: 20 * 1024 * 1024 + 1 }],
    ['of 0 bytes', { size_bytes: 0 }],
    ['with a short SHA-256', { sha256: 'ab', store_key: 'shas/600000/ab.pdf' }],
  ])('refuses a PDF %s', async (_, columns) => {
    expect(await sqlState(withPdf(columns))).toBe(CHECK_VIOLATION);
  });
});

describe('po_shas_map (doc 02 §3.8)', () => {
  const map = (po: string, serviceIdentifier: string) =>
    db.as('m100_app', async (c) => {
      await c.query(
        `INSERT INTO shas_documents (service_identifier, file_name) VALUES ('600000', 'SHAS - 600000 - U.S.A.pdf')`,
      );
      return c.query('INSERT INTO po_shas_map (po, service_identifier) VALUES ($1, $2)', [
        po,
        serviceIdentifier,
      ]);
    });

  it('keeps PO numbers as text, not tied to the PO master', async () => {
    await expect(map('4502535275-1', '600000')).resolves.toMatchObject({ rowCount: 1 });
    await expect(map('0903117961', '600000')).resolves.toMatchObject({ rowCount: 1 });
  });

  it('refuses an empty or untrimmed PO and an unknown Service Identifier', async () => {
    expect(await sqlState(map('', '600000'))).toBe(CHECK_VIOLATION);
    expect(await sqlState(map(' 0903117961', '600000'))).toBe(CHECK_VIOLATION);
    expect(await sqlState(map('0903117961', 'IT33'))).toBe(FOREIGN_KEY_VIOLATION);
  });

  it('keeps a document that a PO uses', async () => {
    expect(
      await sqlState(
        db.as('m100_app', async (c) => {
          await c.query(
            `INSERT INTO shas_documents (service_identifier, file_name) VALUES ('600000', 'SHAS - 600000 - U.S.A.pdf')`,
          );
          await c.query(
            `INSERT INTO po_shas_map (po, service_identifier) VALUES ('0903117961', '600000')`,
          );
          return c.query(`DELETE FROM shas_documents WHERE service_identifier = '600000'`);
        }),
      ),
    ).toBe(RESTRICT_VIOLATION);
  });
});
