/**
 * `reference/mapping/catalogue.json` is the adidas catalogue the tablet bundles (doc 03 §4.7, `pnpm catalogue:bundle`).
 * It must say what the importer writes from the catalogue workbook, so a tablet that falls back to it names a defect,
 * CTQ, area or soiling area exactly as the server would. Run `pnpm catalogue:workbook` and `pnpm catalogue:bundle`
 * together when the catalogue source changes.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { MappingData } from '@m100/shared';
import {
  CATALOGUE_COLUMNS,
  LEGACY_COLUMNS,
  parseCatalogue,
  SOILING_COLUMNS,
} from './parse-catalogue';
import { readCatalogue } from './sources';

const mappingDir = join(resolve(__dirname, '..', '..', '..', '..'), 'reference', 'mapping');
const bundled = JSON.parse(readFileSync(join(mappingDir, 'catalogue.json'), 'utf8')) as MappingData;

async function imported() {
  const problems: string[] = [];
  const parsed = parseCatalogue(
    await readCatalogue(
      join(mappingDir, 'defect-mapping-ctq.xlsx'),
      CATALOGUE_COLUMNS,
      LEGACY_COLUMNS,
      SOILING_COLUMNS,
    ),
    {
      subAreaAreas: new Map(),
      // The legacy map points at the archived D001-D098 defects, which a database holds.
      defectIds: new Set(
        Array.from({ length: 98 }, (_, i) => `D${String(i + 1).padStart(3, '0')}`),
      ),
      usedPlacements: new Map(),
      familyIds: new Set(),
    },
    (_, message) => problems.push(message),
  );
  expect(problems).toEqual([]);
  return parsed;
}

describe('catalogue.json against the importer (doc 02 §5.1a)', () => {
  it('has the areas and sub-areas in the importer order, an implicit sub-area per area without one', async () => {
    const { areas, subAreas } = await imported();
    expect(bundled.areas.map((a) => [a.id, a.name, a.order])).toEqual(
      areas.map((a) => [a.id, a.name, a.sort / 10]),
    );
    expect(
      bundled.areas.flatMap((a) => a.subAreas.map((s) => [s.id, a.id, s.name, s.order])),
    ).toEqual(subAreas.map((s) => [s.id, s.areaId, s.name, s.sort]));
  });

  it('has the CTQ classifications, defects and map rows the importer writes', async () => {
    const { families, defects, areaMap } = await imported();
    expect(bundled.families).toEqual(families);
    expect(
      bundled.defects.map((d) => [d.id, d.name, d.description, d.classification, d.familyId]),
    ).toEqual(defects.map((d) => [d.id, d.name, d.description, d.classification, d.ctqCode]));
    expect(bundled.map).toEqual(
      areaMap.map(({ areaId, subAreaId, familyId, defectId }) => ({
        areaId,
        subAreaId,
        familyId,
        defectId,
      })),
    );
  });

  it('has the soiling areas and map the importer writes, plus the retired S16-S18 for names only', async () => {
    const { soiling } = await imported();
    const retired = ['S16', 'S17', 'S18'];
    expect(bundled.soilingAreas?.filter((a) => !retired.includes(a.id))).toEqual(
      soiling!.areas.map((a) => ({ id: a.id, name: a.name, order: a.sort })),
    );
    expect(bundled.soilingAreas?.filter((a) => retired.includes(a.id)).map((a) => a.name)).toEqual([
      'IP',
      'RUBBER',
      'CAPSOLE',
    ]);
    expect(bundled.soilingMap).toEqual(
      soiling!.map.map((m) => ({
        subAreaId: m.subAreaId,
        familyId: m.familyId,
        soilingAreaId: m.soilingAreaId,
        order: m.sort,
      })),
    );
    // A retired area is never offered.
    expect(bundled.soilingMap?.some((m) => retired.includes(m.soilingAreaId))).toBe(false);
  });
});
