import { join, resolve } from 'node:path';
import {
  CATALOGUE_COLUMNS,
  LEGACY_COLUMNS,
  parseCatalogue,
  type StoredCatalogue,
} from './parse-catalogue';
import type { ImportProblem } from './parse-master';
import { type CellValue, catalogueFromBuffer, readCatalogue, toTable } from './sources';

const mappingDir = resolve(__dirname, '..', '..', '..', '..', 'reference', 'mapping');
const OLD_IDS = Array.from({ length: 98 }, (_, i) => `D${String(i + 1).padStart(3, '0')}`);

const stored = (over: Partial<StoredCatalogue> = {}): StoredCatalogue => ({
  subAreaAreas: new Map(),
  defectIds: new Set(OLD_IDS),
  usedPlacements: new Map(),
  ...over,
});

function parse(
  rows: CellValue[][],
  legacy: CellValue[][] | null = null,
  storedCatalogue = stored(),
) {
  const problems: ImportProblem[] = [];
  const parsed = parseCatalogue(
    {
      defects: toTable(
        'Defects',
        'test.xlsx',
        [[...CATALOGUE_COLUMNS], ...rows],
        CATALOGUE_COLUMNS,
      ),
      legacy: legacy
        ? toTable('Legacy Map', 'test.xlsx', [[...LEGACY_COLUMNS], ...legacy], LEGACY_COLUMNS)
        : null,
    },
    storedCatalogue,
    (table, message, line) =>
      problems.push({ sheet: table.sheet, ...(line === undefined ? {} : { line }), message }),
  );
  return { parsed, problems };
}

const ROW_100: CellValue[] = [
  '100',
  'PACKING AND LABELING',
  null,
  null,
  '52.1',
  'Outer carton',
  '100.01',
  'OUTER CARTON DAMAGED',
  null,
  'MINOR',
];
const ROW_320: CellValue[] = [
  '300',
  'UPPER',
  '320',
  'UPPER STITCHING',
  '51.6',
  'Stitch / Seam appearance',
  '320.01',
  'WRONG STITCH LENGTH',
  'not 9-10 stitches/inch',
  'minor',
];
const ROW_360: CellValue[] = [
  '300',
  'UPPER',
  '360',
  'OTHER DEFECTS',
  '51.14',
  'Others',
  '360',
  'OTHER DEFECTS (THAT NEED REPORT)',
  null,
  null,
];
const ROW_1400: CellValue[] = [
  '1400',
  'OTHER DEFECTS',
  null,
  null,
  '51.14',
  'Others',
  '1400',
  'OTHER DEFECTS',
  null,
  '',
];

const withCell = (
  row: CellValue[],
  column: (typeof CATALOGUE_COLUMNS)[number],
  value: CellValue,
) => {
  const copy = [...row];
  copy[CATALOGUE_COLUMNS.indexOf(column)] = value;
  return copy;
};

describe('the CTQ catalogue workbook (reference/mapping/defect-mapping-ctq.xlsx, ADR-026)', () => {
  it('holds 10 areas, 6 + 9 implicit sub-areas, 34 CTQ, 109 defects and 98 legacy rows, without problems', async () => {
    const sheets = await readCatalogue(
      join(mappingDir, 'defect-mapping-ctq.xlsx'),
      CATALOGUE_COLUMNS,
      LEGACY_COLUMNS,
    );
    const problems: ImportProblem[] = [];
    const parsed = parseCatalogue(sheets, stored(), (table, message, line) =>
      problems.push({ sheet: table.sheet, ...(line === undefined ? {} : { line }), message }),
    );
    expect(problems).toEqual([]);
    expect(parsed.report).toEqual({
      rows: 109,
      areas: 10,
      subAreas: 6,
      implicitSubAreas: 9,
      ctq: 34,
      defects: 109,
      withoutCategory: 3,
      legacyRows: 98,
    });
    expect(parsed.areas.map((a) => `${a.id} ${a.name}`)).toEqual([
      '100 PACKING AND LABELING',
      '200 INSIDE THE SHOE',
      '300 UPPER',
      '400 BOTTOM AND STOCKFITTING',
      '500 ASSEMBLING',
      '600 CLEATS AND SPIKES',
      '1100 SLIDES/SANDALS',
      '1200 KNITTING UPPER',
      '1300 NO SEW',
      '1400 OTHER DEFECTS',
    ]);
    expect(parsed.subAreas.filter((s) => s.areaId === '300').map((s) => s.id)).toEqual([
      '310',
      '320',
      '330',
      '340',
      '350',
      '360',
    ]);
    expect(parsed.defects.filter((d) => d.classification === null).map((d) => d.id)).toEqual([
      '200.18',
      '360',
      '1400',
    ]);
    // Owner decisions of 28 Nov 2026 and codes that a number cell would have broken.
    const ctq = new Map(parsed.families.map((f) => [f.id, f.name]));
    expect(ctq.get('41.1')).toBe('Main material durability');
    expect(ctq.get('42.1')).toBe('Material Degradation / Aging');
    expect(ctq.has('41.10') && ctq.has('51.10')).toBe(true);
    expect(parsed.defects.find((d) => d.id === '200.02')).toMatchObject({
      name: 'INSIDE THE SHOE : CONTAMINATION (STAINS, CEMENT, etc.)',
      description: '>2 dots, >=2mm',
      classification: 'MAJOR',
      ctqCode: '51.4',
    });
    expect(parsed.areaMap.find((m) => m.defectId === '320.04')).toEqual({
      mapId: 'M-320.04',
      areaId: '300',
      subAreaId: '320',
      familyId: '41.12',
      defectId: '320.04',
    });
    expect(parsed.legacy).toContainEqual({ legacyDefectId: 'D026', defectId: '1400' });
    expect(parsed.legacy).toContainEqual({ legacyDefectId: 'D098', defectId: '340.11' });
  });

  it('ships a template whose example rows import cleanly', async () => {
    const sheets = await readCatalogue(
      join(mappingDir, 'defect-mapping-template.xlsx'),
      CATALOGUE_COLUMNS,
      LEGACY_COLUMNS,
    );
    const { problems } = (() => {
      const found: ImportProblem[] = [];
      parseCatalogue(sheets, stored(), (table, message) =>
        found.push({ sheet: table.sheet, message }),
      );
      return { problems: found };
    })();
    expect(problems).toEqual([]);
    expect(sheets.defects.rows.length).toBe(3);
  });
});

describe('parseCatalogue (doc 02 §5.1a)', () => {
  it('makes an implicit sub-area for an area without sub-areas, and one map row per defect', () => {
    const { parsed, problems } = parse([ROW_100, ROW_320, ROW_360, ROW_1400]);
    expect(problems).toEqual([]);
    expect(parsed.subAreas).toEqual([
      { id: '100', areaId: '100', name: 'PACKING AND LABELING', sort: 1 },
      { id: '320', areaId: '300', name: 'UPPER STITCHING', sort: 2 },
      { id: '360', areaId: '300', name: 'OTHER DEFECTS', sort: 3 },
      { id: '1400', areaId: '1400', name: 'OTHER DEFECTS', sort: 4 },
    ]);
    expect(parsed.defects.find((d) => d.id === '320.01')?.classification).toBe('MINOR');
    expect(parsed.areaMap.map((m) => m.mapId)).toEqual(['M-100.01', 'M-320.01', 'M-360', 'M-1400']);
  });

  it.each<[string, CellValue[][], RegExp]>([
    ['a duplicate FTW code', [ROW_100, ROW_100], /100\.01 is also on row 2/],
    [
      'an FTW code outside its sub-area',
      [withCell(ROW_320, 'FTW Defect Code', '330.01')],
      /not under its Code Sub-Area 320/,
    ],
    [
      'an FTW code outside its area',
      [withCell(ROW_100, 'FTW Defect Code', '200.01')],
      /not under its Code Area 100/,
    ],
    [
      'a CTQ code with two names',
      [
        ROW_100,
        withCell(
          withCell(ROW_100, 'FTW Defect Code', '100.02'),
          'CTQ Defect Classification',
          'Inner box',
        ),
      ],
      /CTQ Defect Code 52\.1 is "Outer carton" and "Inner box"/,
    ],
    [
      'an area with two names',
      [ROW_100, withCell(withCell(ROW_100, 'FTW Defect Code', '100.02'), 'Area', 'PACKING')],
      /Area 100 is/,
    ],
    [
      'a sub-area under two areas',
      [ROW_320, withCell(withCell(ROW_320, 'Code Area', '400'), 'FTW Defect Code', '320.02')],
      /Sub-Area code is under area 320/,
    ],
    ['an unknown category', [withCell(ROW_100, 'Defect Category', 'LOW')], /Defect Category "LOW"/],
    [
      'a CTQ code typed as a number',
      [withCell(ROW_100, 'CTQ Defect Code', 51.1)],
      /is a number: type it as text/,
    ],
    ['a malformed CTQ code', [withCell(ROW_100, 'CTQ Defect Code', '52')], /not like 51\.6/],
    ['a malformed FTW code', [withCell(ROW_100, 'FTW Defect Code', '100.1')], /not like 320\.04/],
    [
      'an empty defect name',
      [withCell(ROW_100, 'FTW Defect Classification', '  ')],
      /FTW Defect Classification is empty/,
    ],
    [
      'a sub-area name without its code',
      [withCell(ROW_100, 'Sub-Area', 'X')],
      /Sub-Area is set while Code Sub-Area is empty/,
    ],
    [
      'a sub-area code equal to its area code',
      [withCell(withCell(ROW_100, 'Code Sub-Area', '100'), 'Sub-Area', 'X')],
      /equals its Code Area/,
    ],
    [
      'an area code that is a sub-area code elsewhere',
      [withCell(withCell(ROW_100, 'Code Area', '320'), 'FTW Defect Code', '320.09'), ROW_320],
      /collides with the Code Sub-Area 320/,
    ],
  ])('refuses %s', (_, rows, message) => {
    const { problems } = parse(rows);
    expect(problems.map((p) => p.message)).toContainEqual(expect.stringMatching(message));
  });

  it('refuses a sub-area stored under another area', () => {
    const { problems } = parse(
      [ROW_320],
      null,
      stored({ subAreaAreas: new Map([['320', '400']]) }),
    );
    expect(problems.map((p) => p.message)).toContainEqual(
      expect.stringMatching(/Sub-area 320 is stored under area 400/),
    );
  });

  it('refuses to move a defect that submissions use, and accepts it where it is', () => {
    const used = stored({
      usedPlacements: new Map([['320.01', { areaId: '300', subAreaId: '320', familyId: '51.7' }]]),
    });
    expect(parse([ROW_320], null, used).problems[0]?.message).toMatch(
      /320\.01 is used by submissions under 300 › 320 › 51\.7/,
    );
    const same = stored({
      usedPlacements: new Map([['320.01', { areaId: '300', subAreaId: '320', familyId: '51.6' }]]),
    });
    expect(parse([ROW_320], null, same).problems).toEqual([]);
  });

  it.each<[string, CellValue[], RegExp]>([
    ['a legacy id that is not D###', ['100.01', '100.01'], /is not like D001/],
    ['an unknown legacy id', ['D099', '100.01'], /D099 is not a stored defect/],
    ['an unknown FTW code', ['D001', '999.99'], /neither in the Defects sheet nor stored/],
  ])('refuses %s in the Legacy Map', (_, row, message) => {
    expect(parse([ROW_100], [row]).problems[0]?.message).toMatch(message);
  });

  it('refuses a legacy id listed twice and an empty Defects sheet', () => {
    expect(
      parse(
        [ROW_100],
        [
          ['D001', '100.01'],
          ['D001', '100.01'],
        ],
      ).problems[0]?.message,
    ).toMatch(/D001 is also on row 2/);
    expect(parse([]).problems[0]?.message).toMatch(/no defect rows/);
  });
});

describe('catalogueFromBuffer', () => {
  it('reads a CSV with Code Area as the Defects sheet, and answers null for another file', async () => {
    const csv = Buffer.from(
      `${CATALOGUE_COLUMNS.join(',')}\n100,PACKING,,,52.1,Outer carton,100.01,X,,MINOR\n`,
    );
    const sheets = await catalogueFromBuffer(csv, 'c.csv', CATALOGUE_COLUMNS, LEGACY_COLUMNS);
    expect(sheets?.defects.rows[0]?.cells['FTW Defect Code']).toBe('100.01');
    expect(sheets?.legacy).toBeNull();
    expect(
      await catalogueFromBuffer(
        Buffer.from('PO,ARTICLE\n1,2\n'),
        'p.csv',
        CATALOGUE_COLUMNS,
        LEGACY_COLUMNS,
      ),
    ).toBeNull();
  });
});
