/**
 * `pnpm catalogue:bundle` (doc 03 §4.7, ADR-026, ADR-027): writes `reference/mapping/catalogue.json`, the adidas CTQ /
 * FTW catalogue with its soiling areas in the shape of the mapping part of `/master-data`. The tablet bundles it next
 * to the archived D001-D098 map (`mapping.json`), so it can name a defect, area or soiling area its cached master
 * data no longer lists (a finding recorded before the row was deactivated or archived).
 *
 * Built from the same sources and with the same rules as the import (`apps/api/src/import/parse-catalogue.ts`):
 * areas by order of first appearance (sort 10, 20, ...), an implicit sub-area with the area's code for an area without
 * sub-areas, one CTQ classification (`families`) per CTQ code, one map row per defect. The API test
 * `catalogue-bundle.spec.ts` keeps the file equal to what the importer produces from the workbook.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogueRows, soilingRows } from './build-catalogue-workbook.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mappingDir = join(repo, 'reference', 'mapping');

/**
 * Soiling areas migration 0011 retired from sub-area 400 (doc 02 §3.7). They are no longer offered, but findings
 * and queued submissions of older tablets still carry them, so the bundle keeps their names for display.
 */
export const RETIRED_SOILING_AREAS = [
  { id: 'S16', name: 'IP' },
  { id: 'S17', name: 'RUBBER' },
  { id: 'S18', name: 'CAPSOLE' },
];

/** The catalogue as `MappingData` (`packages/shared`), from the Markdown source and the soiling CSV. */
export function bundledCatalogue(markdown, soilingCsv) {
  const rows = catalogueRows(markdown);
  const areas = new Map();
  const families = new Map();
  const defects = [];
  const map = [];
  for (const r of rows) {
    let area = areas.get(r.areaCode);
    if (!area) {
      area = { id: r.areaCode, name: r.area, order: areas.size + 1, subAreas: [] };
      areas.set(r.areaCode, area);
    }
    const subId = r.subCode || r.areaCode;
    if (!area.subAreas.some((s) => s.id === subId)) {
      area.subAreas.push({ id: subId, name: r.subCode ? r.sub : r.area, order: 0 });
    }
    if (!families.has(r.ctqCode)) families.set(r.ctqCode, { id: r.ctqCode, name: r.ctqName });
    defects.push({
      id: r.code,
      name: r.name,
      description: r.description === '' ? null : r.description,
      classification: r.category === '' ? null : r.category,
      familyId: r.ctqCode,
    });
    map.push({ areaId: r.areaCode, subAreaId: subId, familyId: r.ctqCode, defectId: r.code });
  }
  // Sub-area order runs across all areas, in order of first appearance (the importer's `sort`).
  let subOrder = 0;
  for (const area of areas.values()) for (const sub of area.subAreas) sub.order = ++subOrder;

  const soilingAreas = [];
  const soilingMap = [];
  soilingRows(soilingCsv).forEach(([areaCode, subCode, ctq, code, name, sort], index) => {
    if (!soilingAreas.some((s) => s.id === code)) {
      soilingAreas.push({ id: code, name, order: soilingAreas.length + 1 });
    }
    soilingMap.push({
      subAreaId: subCode || areaCode,
      familyId: ctq,
      soilingAreaId: code,
      order: sort === '' ? index + 1 : Number(sort),
    });
  });

  for (const retired of RETIRED_SOILING_AREAS) {
    if (!soilingAreas.some((s) => s.id === retired.id)) {
      soilingAreas.push({ ...retired, order: soilingAreas.length + 1 });
    }
  }

  return {
    areas: [...areas.values()],
    families: [...families.values()],
    defects,
    map,
    soilingAreas,
    soilingMap,
  };
}

async function main() {
  const data = bundledCatalogue(
    readFileSync(join(mappingDir, 'defect-ctq.md'), 'utf8'),
    readFileSync(join(mappingDir, 'soiling-areas.csv'), 'utf8'),
  );
  const file = join(mappingDir, 'catalogue.json');
  writeFileSync(file, `${JSON.stringify(data)}\n`);
  process.stdout.write(
    `${data.areas.length} areas, ${data.families.length} CTQ, ${data.defects.length} defects, ` +
      `${data.soilingAreas.length} soiling areas, ${data.soilingMap.length} soiling map rows\n  ${file}\n`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`catalogue:bundle failed: ${error.message}\n`);
    process.exit(1);
  });
}
