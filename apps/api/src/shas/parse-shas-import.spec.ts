import { readFileSync } from 'node:fs';
import { findReferenceFile, tableFromUpload } from '../import/sources';
import {
  isServiceIdentifier,
  parseShasImport,
  SHAS_IMPORT_COLUMNS,
  SHAS_IMPORT_SHEET,
} from './parse-shas-import';

const BOM = String.fromCharCode(0xfeff);
const csv = (lines: string[]) =>
  tableFromUpload(
    Buffer.from(`${BOM}${lines.join('\r\n')}\r\n`, 'utf8'),
    'mapping.csv',
    SHAS_IMPORT_SHEET,
    SHAS_IMPORT_COLUMNS,
  );
const HEADER = 'PO,Service Identifier,File SHAS';

describe('parseShasImport on reference/mapping/Mapping_PO_SHAS.csv (ADR-028)', () => {
  it('reads 5,604 rows: 64 exact repeats, 11 POs without SHAS, 5,529 mapped POs of 141 documents', async () => {
    const file = findReferenceFile('Mapping_PO_SHAS.csv');
    const table = await tableFromUpload(
      readFileSync(file),
      file,
      SHAS_IMPORT_SHEET,
      SHAS_IMPORT_COLUMNS,
    );
    const parsed = parseShasImport(table);
    expect(parsed.errors).toEqual([]);
    expect(parsed.read).toBe(5604);
    expect(parsed.skipped).toBe(64);
    expect(parsed.noShas).toBe(11);
    expect(parsed.rows).toHaveLength(5529);
    expect(new Set(parsed.rows.map((r) => r.serviceIdentifier)).size).toBe(141);
    expect(parsed.rows.some((r) => ['512122', '512123'].includes(r.serviceIdentifier))).toBe(false);

    const byPo = new Map(parsed.rows.map((r) => [r.po, r]));
    expect(byPo.get('0903117961')).toEqual({
      po: '0903117961',
      serviceIdentifier: '600000',
      fileName: 'SHAS - 600000 - U.S.A.pdf',
    });
    expect(byPo.get('4502535275-1')?.serviceIdentifier).toBe('IT33');
    // A quoted file name with commas is one field.
    expect(byPo.get('0903673033')?.fileName).toBe(
      'SHAS - 652014 - ADIDAS INDUSTRIAL, S.A. DE C.V..pdf',
    );
  });
});

describe('parseShasImport rules (doc 02 §5.2, AC-14.9)', () => {
  it('trims fields, keeps PO text and header case, skips exact repeats only', async () => {
    const parsed = parseShasImport(
      await csv([
        'po , SERVICE IDENTIFIER,file shas',
        ' 0903117961 ,600000, SHAS - 600000 - U.S.A.pdf ',
        '0903117961,600000,SHAS - 600000 - U.S.A.pdf',
        '0000001,600000,SHAS - 600000 - U.S.A.pdf',
        ',,',
      ]),
    );
    expect(parsed).toEqual({
      read: 3,
      skipped: 1,
      noShas: 0,
      rows: [
        { po: '0903117961', serviceIdentifier: '600000', fileName: 'SHAS - 600000 - U.S.A.pdf' },
        { po: '0000001', serviceIdentifier: '600000', fileName: 'SHAS - 600000 - U.S.A.pdf' },
      ],
      errors: [],
    });
  });

  it('names every empty or invalid field by row', async () => {
    const parsed = parseShasImport(
      await csv([
        HEADER,
        ',600000,a.pdf',
        '0903117961,,a.pdf',
        '0903117962,600 000,a.pdf',
        '0903117963,600000,',
        '0903117964,600000,a.docx',
        '0903117965,CON,a.pdf',
      ]),
    );
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors).toEqual([
      { row: 2, message: 'Kolom PO kosong.' },
      { row: 3, message: 'Kolom Service Identifier kosong.' },
      {
        row: 4,
        message: expect.stringContaining('Service Identifier "600 000" tidak valid') as string,
      },
      { row: 5, message: 'Kolom File SHAS kosong.' },
      { row: 6, message: 'File SHAS "a.docx" bukan file .pdf atau TIDAK ADA DI SHAS.' },
      {
        row: 7,
        message: expect.stringContaining('Service Identifier "CON" tidak valid') as string,
      },
    ]);
  });

  it('refuses a PO with two Service Identifiers on every row involved', async () => {
    const parsed = parseShasImport(
      await csv([
        HEADER,
        '0903117961,600000,SHAS - 600000 - U.S.A.pdf',
        '0903113251,600000,SHAS - 600000 - U.S.A.pdf',
        '0903117961,IT33,SHAS - IT33 - X.pdf',
      ]),
    );
    expect(parsed.errors).toEqual([
      { row: 2, message: 'PO 0903117961 ada di baris 2, 4 dengan Service Identifier berbeda.' },
      { row: 4, message: 'PO 0903117961 ada di baris 2, 4 dengan Service Identifier berbeda.' },
    ]);
    expect(parsed.rows.map((r) => r.po)).toEqual(['0903113251']);
  });

  it('refuses a Service Identifier with two file names on every row involved', async () => {
    const parsed = parseShasImport(
      await csv([
        HEADER,
        '0903117961,600000,SHAS - 600000 - U.S.A.pdf',
        '0903113251,600000,SHAS - 600000 - USA.pdf',
      ]),
    );
    expect(parsed.errors.map((e) => e.row)).toEqual([2, 3]);
    expect(parsed.errors[0]!.message).toBe(
      'Service Identifier 600000 ada di baris 2, 3 dengan nama File SHAS berbeda.',
    );
    expect(parsed.rows).toEqual([]);
  });

  it('accepts TIDAK ADA DI SHAS in any case without mapping the PO', async () => {
    const parsed = parseShasImport(
      await csv([
        HEADER,
        '0903650077,512123,TIDAK ADA DI SHAS',
        '0903650078,512123, tidak ada di shas ',
        '0903117961,600000,SHAS - 600000 - U.S.A.pdf',
      ]),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.noShas).toBe(2);
    expect(parsed.rows.map((r) => r.po)).toEqual(['0903117961']);
  });

  it('refuses a Service Identifier marked without SHAS on one row and with a file on another', async () => {
    const parsed = parseShasImport(
      await csv([
        HEADER,
        '0903650077,512123,TIDAK ADA DI SHAS',
        '0903650078,512123,SHAS - 512123 - X.pdf',
      ]),
    );
    expect(parsed.errors.map((e) => e.row)).toEqual([2, 3]);
    expect(parsed.noShas).toBe(0);
    expect(parsed.rows).toEqual([]);
  });

  it('stores the file name as NFC, so it matches an uploaded name', async () => {
    const decomposed = 'SHAS - 1 - CAFÉ.pdf';
    const parsed = parseShasImport(await csv([HEADER, `0903117961,1,${decomposed}`]));
    expect(parsed.rows[0]!.fileName).toBe(decomposed.normalize('NFC'));
  });
});

describe('isServiceIdentifier (doc 02 §3.8)', () => {
  it.each(['600000', 'IT33', 'A.B_C-1'])('accepts %s', (id) => {
    expect(isServiceIdentifier(id)).toBe(true);
  });
  it.each(['', '.hidden', 'a/b', '..', 'nul', 'X'.repeat(41)])('refuses %j', (id) => {
    expect(isServiceIdentifier(id)).toBe(false);
  });
});
