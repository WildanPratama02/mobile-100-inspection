/**
 * The adidas CTQ / FTW catalogue import (ADR-026 decision 7, doc 02 §5.1a): sheet `Defects`, one row per FTW defect,
 * and the optional sheet `Legacy Map`. Turns the rows into areas, sub-areas (an implicit one with the area's code for
 * an area without sub-areas), CTQ classifications (`families`), defects and one map row per defect, and checks every
 * rule of §5.1a against the file and against what is stored. Any problem means nothing is written.
 */
import type { Classification, Family } from '@m100/shared';
import type {
  AreaInput,
  AreaMapInput,
  DefectInput,
  LegacyMapInput,
  SoilingAreaInput,
  SoilingMapInput,
  SubAreaInput,
} from '../repositories/master-data.repository';
import type { Problem } from './parse-master';
import { type CellValue, isBlank, type Table } from './sources';

export const CATALOGUE_SHEET = 'Defects';
export const LEGACY_SHEET = 'Legacy Map';

/** The header of `Defects`, in this order (doc 02 §5.1a). */
export const CATALOGUE_COLUMNS = [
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
] as const;

export const LEGACY_COLUMNS = ['Legacy Defect ID', 'FTW Defect Code'] as const;

export const SOILING_SHEET = 'Soiling Areas';
/** The optional sheet of ADR-027 (doc 02 §5.1a). */
export const SOILING_COLUMNS = [
  'Code Area',
  'Code Sub-Area',
  'CTQ Defect Code',
  'Soiling Area Code',
  'Soiling Area',
  'Sort',
] as const;

export interface CatalogueTables {
  defects: Table;
  legacy: Table | null;
  /** ADR-027; absent or `null` when the file has no `Soiling Areas` sheet: soiling data is then left alone. */
  soiling?: Table | null;
}

/** What is stored that the file must agree with. */
export interface StoredCatalogue {
  /** Every stored sub-area id with its area. */
  subAreaAreas: ReadonlyMap<string, string>;
  /** Every stored defect id (old and FTW). */
  defectIds: ReadonlySet<string>;
  /** Defects that findings use, with the area, sub-area and CTQ of their map row: these cannot move. */
  usedPlacements: ReadonlyMap<string, { areaId: string; subAreaId: string; familyId: string }>;
  /** Every stored CTQ classification (family) id, for the soiling map (ADR-027). */
  familyIds?: ReadonlySet<string>;
}

export interface CatalogueReport {
  rows: number;
  areas: number;
  subAreas: number;
  implicitSubAreas: number;
  ctq: number;
  defects: number;
  withoutCategory: number;
  legacyRows: number;
  /** ADR-027: `null` when the file has no `Soiling Areas` sheet. */
  soilingAreas: number | null;
  soilingMapRows: number | null;
}

export interface ParsedCatalogue {
  areas: AreaInput[];
  subAreas: SubAreaInput[];
  families: Family[];
  defects: DefectInput[];
  areaMap: AreaMapInput[];
  legacy: LegacyMapInput[];
  /** ADR-027: `null` when the file has no `Soiling Areas` sheet. */
  soiling: { areas: SoilingAreaInput[]; map: SoilingMapInput[] } | null;
  report: CatalogueReport;
}

const AREA_CODE = /^[0-9]{3,4}$/;
const CTQ_CODE = /^[0-9]{2}\.[0-9]{1,2}$/;
const FTW_CODE = /^[0-9]{3,4}(\.[0-9]{2})?$/;
const LEGACY_ID = /^D[0-9]{3}$/;
const CATEGORIES: readonly Classification[] = ['MINOR', 'MAJOR', 'CRITICAL'];

/** The map row id of an FTW defect: one row per defect (doc 02 §3.5). */
export const mapIdOf = (ftwCode: string): string => `M-${ftwCode}`;

/** Trimmed text of a cell. */
function textOf(value: CellValue): string {
  if (value === null) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value).trim();
}

/**
 * A code cell. A workbook number loses trailing zeros (51.10 reads as 51.1, a different CTQ code), so a code with a
 * decimal point must be text; a whole number (100, 1400) is unambiguous and accepted.
 */
function codeOf(
  value: CellValue,
  column: string,
  line: number,
  table: Table,
  problem: Problem,
): string {
  if (typeof value === 'number' && !Number.isInteger(value)) {
    problem(
      table,
      `${column} ${value} is a number: type it as text (a number loses trailing zeros, 51.10 becomes 51.1)`,
      line,
    );
    return '';
  }
  return textOf(value);
}

/** Keeps the first value per key and reports a different one. */
function once(
  seen: Map<string, string>,
  key: string,
  value: string,
  what: string,
  line: number,
  table: Table,
  problem: Problem,
): boolean {
  const before = seen.get(key);
  if (before === undefined) {
    seen.set(key, value);
    return true;
  }
  if (before !== value) problem(table, `${what} ${key} is "${before}" and "${value}"`, line);
  return false;
}

export function parseCatalogue(
  tables: CatalogueTables,
  stored: StoredCatalogue,
  problem: Problem,
): ParsedCatalogue {
  const t = tables.defects;
  const areaNames = new Map<string, string>();
  const subAreaNames = new Map<string, string>();
  const subAreaArea = new Map<string, string>();
  const ctqNames = new Map<string, string>();
  const areas: AreaInput[] = [];
  const subAreas: SubAreaInput[] = [];
  const families: Family[] = [];
  const defects: DefectInput[] = [];
  const areaMap: AreaMapInput[] = [];
  const ftwLines = new Map<string, number>();
  const implicit = new Set<string>();
  const explicit = new Set<string>();

  if (t.rows.length === 0) problem(t, 'has no defect rows');

  for (const { line, cells } of t.rows) {
    const cell = (column: (typeof CATALOGUE_COLUMNS)[number]) => cells[column] ?? null;
    const areaId = codeOf(cell('Code Area'), 'Code Area', line, t, problem);
    const areaName = textOf(cell('Area'));
    const subCode = codeOf(cell('Code Sub-Area'), 'Code Sub-Area', line, t, problem);
    const subName = textOf(cell('Sub-Area'));
    const ctqCode = codeOf(cell('CTQ Defect Code'), 'CTQ Defect Code', line, t, problem);
    const ctqName = textOf(cell('CTQ Defect Classification'));
    const ftwCode = codeOf(cell('FTW Defect Code'), 'FTW Defect Code', line, t, problem);
    // The name is stored exactly as written (doc 06); only a blank one is refused.
    const rawName = cell('FTW Defect Classification');
    const name = rawName === null ? '' : String(rawName);
    const description = isBlank(cell('Description')) ? null : String(cell('Description'));
    const categoryText = textOf(cell('Defect Category')).toUpperCase();

    let ok = true;
    const bad = (message: string) => {
      problem(t, message, line);
      ok = false;
    };
    if (!AREA_CODE.test(areaId)) bad(`Code Area "${areaId}" is not a code of 3 or 4 digits`);
    if (!areaName) bad('Area is empty');
    if (subCode && !AREA_CODE.test(subCode))
      bad(`Code Sub-Area "${subCode}" is not a code of 3 or 4 digits`);
    if (subCode && !subName) bad('Sub-Area is empty while Code Sub-Area is set');
    if (!subCode && subName) bad('Sub-Area is set while Code Sub-Area is empty');
    if (subCode && subCode === areaId)
      bad(
        `Code Sub-Area ${subCode} equals its Code Area; leave both sub-area columns empty instead`,
      );
    if (!CTQ_CODE.test(ctqCode)) bad(`CTQ Defect Code "${ctqCode}" is not like 51.6 or 52.10`);
    if (!ctqName) bad('CTQ Defect Classification is empty');
    if (!FTW_CODE.test(ftwCode)) bad(`FTW Defect Code "${ftwCode}" is not like 320.04 or 1400`);
    if (!name.trim()) bad('FTW Defect Classification is empty');
    const category = categoryText === '' ? null : (categoryText as Classification);
    if (category !== null && !CATEGORIES.includes(category))
      bad(`Defect Category "${categoryText}" is not MINOR, MAJOR, CRITICAL or empty`);
    if (!ok) continue;

    const subAreaId = subCode || areaId;
    if (ftwCode !== subAreaId && !ftwCode.startsWith(`${subAreaId}.`)) {
      problem(
        t,
        `FTW Defect Code ${ftwCode} is not under ${subCode ? 'its Code Sub-Area' : 'its Code Area'} ${subAreaId}`,
        line,
      );
      continue;
    }
    const firstLine = ftwLines.get(ftwCode);
    if (firstLine !== undefined) {
      problem(t, `FTW Defect Code ${ftwCode} is also on row ${firstLine}`, line);
      continue;
    }
    ftwLines.set(ftwCode, line);

    if (once(areaNames, areaId, areaName, 'Area', line, t, problem)) {
      areas.push({ id: areaId, name: areaName, sort: (areas.length + 1) * 10 });
    }
    if (subCode) {
      explicit.add(subCode);
      once(subAreaArea, subCode, areaId, 'Sub-Area code is under area', line, t, problem);
      if (once(subAreaNames, subCode, subName, 'Sub-Area', line, t, problem)) {
        subAreas.push({ id: subCode, areaId, name: subName, sort: subAreas.length + 1 });
      }
    } else if (!implicit.has(areaId)) {
      implicit.add(areaId);
      subAreaArea.set(areaId, areaId);
      subAreas.push({ id: areaId, areaId, name: areaName, sort: subAreas.length + 1 });
    }
    if (once(ctqNames, ctqCode, ctqName, 'CTQ Defect Code', line, t, problem)) {
      families.push({ id: ctqCode, name: ctqName });
    }
    defects.push({
      id: ftwCode,
      name,
      description,
      classification: category,
      ctqCode,
      ctqCategory: ctqName,
    });
    areaMap.push({
      mapId: mapIdOf(ftwCode),
      areaId,
      subAreaId,
      familyId: ctqCode,
      defectId: ftwCode,
    });

    const used = stored.usedPlacements.get(ftwCode);
    if (
      used &&
      (used.areaId !== areaId || used.subAreaId !== subAreaId || used.familyId !== ctqCode)
    ) {
      problem(
        t,
        `FTW Defect Code ${ftwCode} is used by submissions under ${used.areaId} › ${used.subAreaId} › ${used.familyId} and cannot move to ${areaId} › ${subAreaId} › ${ctqCode}`,
        line,
      );
    }
  }

  // An implicit sub-area takes its area's code: no explicit sub-area may have that code (doc 02 §3.5).
  for (const code of implicit) {
    if (explicit.has(code)) {
      problem(t, `Code Area ${code} without sub-areas collides with the Code Sub-Area ${code}`);
    }
  }
  for (const [subAreaId, areaId] of subAreaArea) {
    const storedArea = stored.subAreaAreas.get(subAreaId);
    if (storedArea !== undefined && storedArea !== areaId) {
      problem(
        t,
        `Sub-area ${subAreaId} is stored under area ${storedArea}, not ${areaId}; a sub-area belongs to one area`,
      );
    }
  }

  const legacy = parseLegacy(tables.legacy, new Set(ftwLines.keys()), stored, problem);
  const soiling = parseSoiling(
    tables.soiling ?? null,
    new Set(subAreas.map((s) => s.id)),
    new Set(families.map((f) => f.id)),
    stored,
    problem,
  );

  return {
    areas,
    subAreas,
    families,
    defects,
    areaMap,
    legacy,
    soiling,
    report: {
      rows: t.rows.length,
      areas: areas.length,
      subAreas: subAreas.length - implicit.size,
      implicitSubAreas: implicit.size,
      ctq: families.length,
      defects: defects.length,
      withoutCategory: defects.filter((d) => d.classification === null).length,
      legacyRows: legacy.length,
      soilingAreas: soiling ? soiling.areas.length : null,
      soilingMapRows: soiling ? soiling.map.length : null,
    },
  };
}

const SOILING_CODE = /^S[0-9]{2,3}$/;

/**
 * The sheet `Soiling Areas` (ADR-027, doc 02 §5.1a): the soiling areas and which of them a sub-area and CTQ offer. A
 * sub-area or CTQ must be in the file or stored; the name is upper case, one per code.
 */
function parseSoiling(
  table: Table | null,
  fileSubAreas: ReadonlySet<string>,
  fileFamilies: ReadonlySet<string>,
  stored: StoredCatalogue,
  problem: Problem,
): { areas: SoilingAreaInput[]; map: SoilingMapInput[] } | null {
  if (!table) return null;
  const areas: SoilingAreaInput[] = [];
  const map: SoilingMapInput[] = [];
  const names = new Map<string, string>();
  const rows = new Map<string, number>();
  table.rows.forEach(({ line, cells }, index) => {
    const cell = (column: (typeof SOILING_COLUMNS)[number]) => cells[column] ?? null;
    const areaId = codeOf(cell('Code Area'), 'Code Area', line, table, problem);
    const subCode = codeOf(cell('Code Sub-Area'), 'Code Sub-Area', line, table, problem);
    const ctq = codeOf(cell('CTQ Defect Code'), 'CTQ Defect Code', line, table, problem);
    const code = textOf(cell('Soiling Area Code'));
    const name = textOf(cell('Soiling Area'));
    const sortText = textOf(cell('Sort'));
    const sort = sortText === '' ? index + 1 : Number(sortText);
    const subAreaId = subCode || areaId;
    let ok = true;
    const bad = (message: string) => {
      problem(table, message, line);
      ok = false;
    };
    if (!AREA_CODE.test(areaId)) bad(`Code Area "${areaId}" is not a code of 3 or 4 digits`);
    if (subCode && !AREA_CODE.test(subCode))
      bad(`Code Sub-Area "${subCode}" is not a code of 3 or 4 digits`);
    if (!CTQ_CODE.test(ctq)) bad(`CTQ Defect Code "${ctq}" is not like 51.4`);
    if (!SOILING_CODE.test(code)) bad(`Soiling Area Code "${code}" is not like S01`);
    if (!name) bad('Soiling Area is empty');
    else if (name !== name.toUpperCase()) bad(`Soiling Area "${name}" is not in upper case`);
    if (!Number.isInteger(sort)) bad(`Sort "${sortText}" is not a whole number`);
    if (!ok) return;
    if (!fileSubAreas.has(subAreaId) && !stored.subAreaAreas.has(subAreaId)) {
      problem(table, `Sub-area ${subAreaId} is neither in the Defects sheet nor stored`, line);
      return;
    }
    if (!fileFamilies.has(ctq) && !(stored.familyIds?.has(ctq) ?? false)) {
      problem(table, `CTQ Defect Code ${ctq} is neither in the Defects sheet nor stored`, line);
      return;
    }
    if (once(names, code, name, 'Soiling Area', line, table, problem)) {
      areas.push({ id: code, name, sort: areas.length + 1 });
    }
    const key = `${subAreaId}/${ctq}/${code}`;
    const first = rows.get(key);
    if (first !== undefined) {
      problem(
        table,
        `Soiling area ${code} for ${subAreaId} and CTQ ${ctq} is also on row ${first}`,
        line,
      );
      return;
    }
    rows.set(key, line);
    map.push({ subAreaId, familyId: ctq, soilingAreaId: code, sort });
  });
  return { areas, map };
}

function parseLegacy(
  table: Table | null,
  fileDefects: ReadonlySet<string>,
  stored: StoredCatalogue,
  problem: Problem,
): LegacyMapInput[] {
  if (!table) return [];
  const rows: LegacyMapInput[] = [];
  const lines = new Map<string, number>();
  for (const { line, cells } of table.rows) {
    const legacyId = codeOf(
      cells['Legacy Defect ID'] ?? null,
      'Legacy Defect ID',
      line,
      table,
      problem,
    );
    const ftw = codeOf(cells['FTW Defect Code'] ?? null, 'FTW Defect Code', line, table, problem);
    if (!LEGACY_ID.test(legacyId)) {
      problem(table, `Legacy Defect ID "${legacyId}" is not like D001`, line);
      continue;
    }
    if (!stored.defectIds.has(legacyId)) {
      problem(table, `Legacy Defect ID ${legacyId} is not a stored defect`, line);
      continue;
    }
    if (!FTW_CODE.test(ftw) || !(fileDefects.has(ftw) || stored.defectIds.has(ftw))) {
      problem(table, `FTW Defect Code "${ftw}" is neither in the Defects sheet nor stored`, line);
      continue;
    }
    const first = lines.get(legacyId);
    if (first !== undefined) {
      problem(table, `Legacy Defect ID ${legacyId} is also on row ${first}`, line);
      continue;
    }
    lines.set(legacyId, line);
    rows.push({ legacyDefectId: legacyId, defectId: ftw });
  }
  return rows;
}
