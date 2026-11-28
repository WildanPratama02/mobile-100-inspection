/**
 * `pnpm catalogue:workbook` (ADR-026, doc 02 §5.1a): builds the import workbooks of the adidas CTQ / FTW catalogue in
 * `reference/mapping/` from the source documents there:
 *
 *   defect-mapping-ctq.xlsx       sheet Defects (one row per FTW defect) and sheet Legacy Map (D### → FTW code),
 *                                 from defect-ctq.md and legacy-defect-map.csv: the first load of the catalogue
 *   defect-mapping-template.xlsx  the same two sheets with the header and a few example rows
 *
 * Code columns are written as text with the Excel text format (`@`), because a number loses trailing zeros
 * (51.10 would become 51.1, another CTQ code). Owner decisions of 28 Nov 2026 are applied here: CTQ 41.1 is
 * "Main material durability", 42.1 is "Material Degradation / Aging"; the Other Defects have no category.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import writeExcelFile from 'write-excel-file/node';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mappingDir = join(repo, 'reference', 'mapping');

export const COLUMNS = [
  'Code Area',
  'Area',
  'Code Sub-Area',
  'Sub-Area',
  'CTQ Defect Code',
  'CTQ Defect Classification',
  'FTW Defect Code',
  'FTW Defect Classification',
  'Description',
  'Defect Category',
];
export const LEGACY_COLUMNS = ['Legacy Defect ID', 'FTW Defect Code'];
/** ADR-027, sheet `Soiling Areas`: the columns of `soiling-areas.csv` as they are. */
export const SOILING_COLUMNS = [
  'Code Area',
  'Code Sub-Area',
  'CTQ Defect Code',
  'Soiling Area Code',
  'Soiling Area',
  'Sort',
];

/** Owner decisions of 28 Nov 2026 on CTQ codes written two ways in the source. */
const CTQ_NAMES = {
  41.1: 'Main material durability',
  42.1: 'Material Degradation / Aging',
};

/** A header name without the explanation in brackets: "BOTTOM AND STOCKFITTING (attaching …)". */
const shortName = (name) => name.replace(/\s*\(.*$/, '').trim();

const stripTags = (text) => text.replace(/<[^>]+>/g, '');

/** The catalogue rows of `defect-ctq.md` (a Markdown export of the adidas defect list). */
export function catalogueRows(markdown) {
  const rows = [];
  let area = null;
  let sub = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.startsWith('|') || /^\|[\s|:-]+\|$/.test(line)) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => stripTags(c).trim());
    const [ctqCode, ctqName, code, ftwName, description, minor, major, critical] = cells;
    if (!code || !/^[0-9]/.test(code)) continue;
    const isWholeCode = /^[0-9]{3,4}$/.test(code);
    if (!ctqCode) {
      // A heading: an area (a multiple of 100) or a sub-area of the current area.
      if (Number(code) % 100 === 0) {
        area = { code, name: shortName(ftwName) };
        sub = null;
      } else {
        sub = { code, name: shortName(ftwName) };
      }
      continue;
    }
    let rowArea = area;
    let rowSub = sub;
    if (isWholeCode && Number(code) % 100 === 0) {
      // A defect that is also its own area (1400 OTHER DEFECTS).
      rowArea = { code, name: shortName(ftwName) };
      rowSub = null;
    } else if (isWholeCode) {
      // A defect that is also its own sub-area (360 OTHER DEFECTS).
      rowSub = { code, name: shortName(ftwName) };
    }
    const category = minor ? 'MINOR' : major ? 'MAJOR' : critical ? 'CRITICAL' : '';
    rows.push({
      areaCode: rowArea.code,
      area: rowArea.name,
      subCode: rowSub?.code ?? '',
      sub: rowSub?.name ?? '',
      ctqCode,
      ctqName: CTQ_NAMES[ctqCode] ?? ctqName,
      code,
      name: ftwName,
      description: description ?? '',
      category,
    });
    if (isWholeCode && Number(code) % 100 !== 0) sub = null;
  }
  return rows;
}

/** `legacy-defect-map.csv`: legacy id and FTW code (columns 1 and 4). */
export function legacyRows(csv) {
  return csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const cells = [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,|$)/g)].map((m) =>
        (m[1] ?? m[2] ?? '').replaceAll('""', '"'),
      );
      return { legacyId: cells[0], code: cells[3] };
    });
}

const text = (value, bold = false) => ({
  value,
  type: String,
  format: '@',
  ...(bold ? { fontWeight: 'bold' } : {}),
});
const header = (columns) => columns.map((c) => text(c, true));

function defectsSheet(rows) {
  return {
    sheet: 'Defects',
    stickyRowsCount: 1,
    columns: [8, 26, 12, 30, 12, 34, 12, 70, 24, 12].map((width) => ({ width })),
    data: [
      header(COLUMNS),
      ...rows.map((r) =>
        [
          r.areaCode,
          r.area,
          r.subCode,
          r.sub,
          r.ctqCode,
          r.ctqName,
          r.code,
          r.name,
          r.description,
          r.category,
        ].map((v) => text(v)),
      ),
    ],
  };
}

function legacySheet(rows) {
  return {
    sheet: 'Legacy Map',
    stickyRowsCount: 1,
    columns: [{ width: 16 }, { width: 16 }],
    data: [header(LEGACY_COLUMNS), ...rows.map((r) => [text(r.legacyId), text(r.code)])],
  };
}

/** `soiling-areas.csv` (ADR-027): header and rows of plain cells, no quoting needed. */
export function soilingRows(csv) {
  const lines = csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  const header = lines[0].split(',');
  if (header.join(',') !== SOILING_COLUMNS.join(',')) {
    throw new Error(`soiling-areas.csv header is "${header.join(',')}"`);
  }
  return lines.slice(1).map((line) => line.split(','));
}

function soilingSheet(rows) {
  return {
    sheet: 'Soiling Areas',
    stickyRowsCount: 1,
    columns: [10, 14, 16, 18, 22, 8].map((width) => ({ width })),
    data: [header(SOILING_COLUMNS), ...rows.map((r) => r.map((v) => text(v)))],
  };
}

async function main() {
  const rows = catalogueRows(readFileSync(join(mappingDir, 'defect-ctq.md'), 'utf8'));
  const legacy = legacyRows(readFileSync(join(mappingDir, 'legacy-defect-map.csv'), 'utf8'));
  const soiling = soilingRows(readFileSync(join(mappingDir, 'soiling-areas.csv'), 'utf8'));
  const ctq = join(mappingDir, 'defect-mapping-ctq.xlsx');
  await writeExcelFile([defectsSheet(rows), legacySheet(legacy), soilingSheet(soiling)]).toFile(
    ctq,
  );

  const examples = rows.filter((r) => ['100.01', '320.01', '1400'].includes(r.code));
  const template = join(mappingDir, 'defect-mapping-template.xlsx');
  // The template's soiling example refers to a sub-area and CTQ of its own Defects rows (320 and 51.6).
  const soilingExample = [['300', '320', '51.6', 'S05', 'TOE CAP', '1']];
  await writeExcelFile([
    defectsSheet(examples),
    legacySheet(legacy.slice(0, 1)),
    soilingSheet(soilingExample),
  ]).toFile(template);

  process.stdout.write(
    `${rows.length} defects, ${legacy.length} legacy rows, ${soiling.length} soiling rows\n  ${ctq}\n  ${template}\n`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`catalogue:workbook failed: ${error.message}\n`);
    process.exit(1);
  });
}
