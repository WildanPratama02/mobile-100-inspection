import { join, resolve } from 'node:path';
import {
  CATALOGUE_COLUMNS,
  LEGACY_COLUMNS,
  parseCatalogue,
  SOILING_COLUMNS,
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
  familyIds: new Set(),
  ...over,
});

function parse(
  rows: CellValue[][],
  legacy: CellValue[][] | null = null,
  storedCatalogue = stored(),
  soiling: CellValue[][] | null = null,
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
      soiling: soiling
        ? toTable('Soiling Areas', 'test.xlsx', [[...SOILING_COLUMNS], ...soiling], SOILING_COLUMNS)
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
  it('holds 10 areas, 6 + 9 implicit sub-areas, 34 CTQ, 109 defects, 98 legacy rows and 19 soiling areas, without problems', async () => {
    const sheets = await readCatalogue(
      join(mappingDir, 'defect-mapping-ctq.xlsx'),
      CATALOGUE_COLUMNS,
      LEGACY_COLUMNS,
      SOILING_COLUMNS,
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
      soilingAreas: 19,
      soilingMapRows: 29,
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
    // The catalogue's current soiling list, with upper-case names.
    expect(parsed.soiling?.areas.map((a) => `${a.id} ${a.name}`)).toEqual([
      'S01 COLLAR LINING',
      'S02 QUARTER LINING',
      'S03 TONGUE LINING',
      'S04 SOCKLINER',
      'S05 TOE CAP',
      'S06 VAMP',
      'S07 EYESTAY',
      'S08 3 STRIPE',
      'S09 TONGUE',
      'S10 COLLAR',
      'S11 HEEL',
      'S12 QUARTER',
      'S13 LACE',
      'S14 SIDE WALL',
      'S15 ARIANCE STITCHING',
      'S19 OVERLAY',
      'S20 MUDGUARD',
      'S21 MIDSOLE',
      'S22 OUTSOLE',
    ]);
    const offered = (subAreaId: string, familyId: string) =>
      parsed.soiling?.map
        .filter((m) => m.subAreaId === subAreaId && m.familyId === familyId)
        .map((m) => m.soilingAreaId);
    expect(offered('200', '51.4')).toEqual(['S01', 'S02', 'S03', 'S04']);
    expect(offered('200', '51.5')).toEqual([]);
    expect(offered('340', '51.4')).toEqual([
      'S05',
      'S06',
      'S07',
      'S08',
      'S09',
      'S10',
      'S11',
      'S12',
      'S13',
      'S19',
      'S20',
    ]);
    // Upper over cement keeps its six mapped areas.
    expect(offered('340', '51.5')).toEqual(['S05', 'S06', 'S07', 'S08', 'S09', 'S11']);
    expect(offered('350', '51.4')).toEqual(['S13']);
    expect(offered('400', '51.4')).toEqual(['S14', 'S15', 'S21', 'S22']);
    expect(offered('400', '51.5')).toEqual(['S14', 'S21', 'S22']);
    // No list: these defects are recorded without a soiling area.
    expect(offered('500', '51.5')).toEqual([]);
    expect(offered('1300', '51.4')).toEqual([]);
  });

  it('leaves soiling data alone when the file has no Soiling Areas sheet', async () => {
    const sheets = await readCatalogue(
      join(mappingDir, 'defect-mapping-ctq.xlsx'),
      CATALOGUE_COLUMNS,
      LEGACY_COLUMNS,
    );
    const parsed = parseCatalogue(sheets, stored(), () => undefined);
    expect(parsed.soiling).toBeNull();
    expect(parsed.report.soilingAreas).toBeNull();
    expect(parsed.report.soilingMapRows).toBeNull();
  });

  it('ships a template whose example rows import cleanly', async () => {
    const sheets = await readCatalogue(
      join(mappingDir, 'defect-mapping-template.xlsx'),
      CATALOGUE_COLUMNS,
      LEGACY_COLUMNS,
      SOILING_COLUMNS,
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
    expect(sheets.soiling?.rows.length).toBe(1);
  });
});

describe('the Soiling Areas sheet (ADR-027, doc 02 §5.1a)', () => {
  const S05: CellValue[] = ['300', '320', '51.6', 'S05', 'TOE CAP', '1'];

  it('reads soiling areas and map rows; a sub-area and CTQ may come from the file or be stored', () => {
    const { parsed, problems } = parse(
      [ROW_320],
      null,
      stored({ subAreaAreas: new Map([['340', '300']]), familyIds: new Set(['51.4']) }),
      [
        S05,
        ['300', '320', '51.6', 'S06', 'VAMP', '2'],
        ['300', '340', '51.4', 'S05', 'TOE CAP', '1'],
      ],
    );
    expect(problems).toEqual([]);
    expect(parsed.soiling).toEqual({
      areas: [
        { id: 'S05', name: 'TOE CAP', sort: 1 },
        { id: 'S06', name: 'VAMP', sort: 2 },
      ],
      map: [
        { subAreaId: '320', familyId: '51.6', soilingAreaId: 'S05', sort: 1 },
        { subAreaId: '320', familyId: '51.6', soilingAreaId: 'S06', sort: 2 },
        { subAreaId: '340', familyId: '51.4', soilingAreaId: 'S05', sort: 1 },
      ],
    });
    expect(parsed.report.soilingAreas).toBe(2);
    expect(parsed.report.soilingMapRows).toBe(3);
  });

  it('uses the implicit sub-area of an area without sub-areas', () => {
    const { parsed, problems } = parse([ROW_100], null, stored(), [
      ['100', null, '52.1', 'S01', 'OUTER BOX', null],
    ]);
    expect(problems).toEqual([]);
    expect(parsed.soiling?.map).toEqual([
      { subAreaId: '100', familyId: '52.1', soilingAreaId: 'S01', sort: 1 },
    ]);
  });

  it.each([
    ['a bad code', ['300', '320', '51.6', 'X5', 'TOE CAP', '1'], /not like S01/],
    [
      'a name not in upper case',
      ['300', '320', '51.6', 'S05', 'Toe Cap', '1'],
      /not in upper case/,
    ],
    ['an empty name', ['300', '320', '51.6', 'S05', null, '1'], /Soiling Area is empty/],
    [
      'a sort that is no whole number',
      ['300', '320', '51.6', 'S05', 'TOE CAP', '1.5'],
      /not a whole number/,
    ],
    [
      'an unknown sub-area',
      ['300', '399', '51.6', 'S05', 'TOE CAP', '1'],
      /Sub-area 399 is neither/,
    ],
    [
      'an unknown CTQ',
      ['300', '320', '59.9', 'S05', 'TOE CAP', '1'],
      /CTQ Defect Code 59.9 is neither/,
    ],
  ])('refuses %s', (_, row, message) => {
    expect(parse([ROW_320], null, stored(), [row as CellValue[]]).problems[0]?.message).toMatch(
      message,
    );
  });

  it('refuses two names for one code and a row listed twice', () => {
    expect(
      parse([ROW_320], null, stored(), [S05, ['300', '320', '51.6', 'S05', 'VAMP', '2']]).problems
        .length,
    ).toBeGreaterThan(0);
    expect(parse([ROW_320], null, stored(), [S05, S05]).problems[0]?.message).toMatch(
      /S05 for 320 and CTQ 51.6 is also on row 2/,
    );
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
