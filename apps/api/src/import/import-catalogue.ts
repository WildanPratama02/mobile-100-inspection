/**
 * Writes a parsed catalogue (ADR-026 decision 7, doc 02 §5.1a): one transaction; parents before children; upserts by
 * code, never a delete; with `archiveMissing`, every area, sub-area, CTQ, defect and map row not in the file is
 * archived. One `audit_log` row, and `master_version` bumped when anything changed. A dry run does the same writes
 * and rolls them back, so its counts and archive lists are exactly what a real run would do.
 */
import type { Database, Queryable } from '../db/database';
import { CATALOGUE_TABLES, type CatalogueTable } from '../repositories/master-data.repository';
import type { Actor } from '../repositories/audit-log.repository';
import type { UpsertCounts } from '../repositories/upsert';
import type { ImportRepositories } from './import-master';
import type { ParsedCatalogue, StoredCatalogue } from './parse-catalogue';

/** ADR-027: the soiling tables, written and archived only when the file has a `Soiling Areas` sheet. */
type SoilingTable = 'soiling_areas' | 'soiling_area_map';

export type CatalogueCounts = Record<
  CatalogueTable | 'legacy_defect_map' | SoilingTable,
  UpsertCounts
>;

export interface CatalogueImportResult {
  dryRun: boolean;
  tables: CatalogueCounts;
  /** Ids archived (or, in a dry run, to be archived) per table; empty without `archiveMissing`. */
  archived: Record<CatalogueTable | SoilingTable, string[]>;
  changed: boolean;
  masterVersion: number;
}

export interface CatalogueImportOptions {
  dryRun: boolean;
  archiveMissing: boolean;
  /** `script:import-master` or `admin:<username>`. */
  actor: Actor;
  /** For the audit row: the file name. */
  file: string;
}

class DryRunRollback extends Error {
  constructor(readonly result: CatalogueImportResult) {
    super('dry run');
  }
}

/** What the file must agree with (doc 02 §5.1a validation). */
export async function loadStoredCatalogue(q: Queryable): Promise<StoredCatalogue> {
  const subAreas = await q.query<{ id: string; area_id: string }>(
    'SELECT id, area_id FROM sub_areas',
  );
  const defects = await q.query<{ id: string }>('SELECT id FROM defects');
  const families = await q.query<{ id: string }>('SELECT id FROM families');
  // A defect is placed by its map row; one that findings use keeps its place (decision 7).
  const used = await q.query<{
    defect_id: string;
    area_id: string;
    sub_area_id: string;
    family_id: string;
  }>(
    `SELECT DISTINCT ON (m.defect_id) m.defect_id, m.area_id, m.sub_area_id, m.family_id
       FROM area_map m
      WHERE m.defect_id !~ '^D[0-9]{3}$'
        AND (EXISTS (SELECT 1 FROM submission_findings f WHERE f.defect_id = m.defect_id)
             OR EXISTS (SELECT 1 FROM submission_revision_findings f WHERE f.defect_id = m.defect_id))
      ORDER BY m.defect_id, m.active DESC, m.id`,
  );
  return {
    subAreaAreas: new Map(subAreas.rows.map((r) => [r.id, r.area_id])),
    defectIds: new Set(defects.rows.map((r) => r.id)),
    familyIds: new Set(families.rows.map((r) => r.id)),
    usedPlacements: new Map(
      used.rows.map((r) => [
        r.defect_id,
        { areaId: r.area_id, subAreaId: r.sub_area_id, familyId: r.family_id },
      ]),
    ),
  };
}

const EMPTY_ARCHIVE = (): Record<CatalogueTable | SoilingTable, string[]> => ({
  areas: [],
  sub_areas: [],
  families: [],
  defects: [],
  area_map: [],
  soiling_areas: [],
  soiling_area_map: [],
});

const NO_CHANGE: UpsertCounts = { inserted: 0, updated: 0, unchanged: 0 };

export async function importCatalogue(
  db: Database,
  repos: Pick<ImportRepositories, 'masterData' | 'settings' | 'auditLog'>,
  parsed: ParsedCatalogue,
  options: CatalogueImportOptions,
): Promise<CatalogueImportResult> {
  const { masterData, settings, auditLog } = repos;
  try {
    return await db.transaction(async (tx) => {
      const versionBefore = await settings.masterVersion(tx);
      // Parents before children: a map row needs its area, sub-area, CTQ and defect; the legacy map its defects.
      const tables: CatalogueCounts = {
        areas: await masterData.upsertAreas(parsed.areas, tx),
        sub_areas: await masterData.upsertSubAreas(parsed.subAreas, tx),
        families: await masterData.upsertFamilies(parsed.families, tx),
        defects: await masterData.upsertDefects(parsed.defects, tx),
        area_map: await masterData.upsertAreaMap(parsed.areaMap, tx),
        legacy_defect_map: await masterData.upsertLegacyMap(parsed.legacy, options.actor, tx),
        // ADR-027: after the sub-areas and CTQ classifications they refer to.
        soiling_areas: parsed.soiling
          ? await masterData.upsertSoilingAreas(parsed.soiling.areas, tx)
          : NO_CHANGE,
        soiling_area_map: parsed.soiling
          ? await masterData.upsertSoilingMap(parsed.soiling.map, tx)
          : NO_CHANGE,
      };
      const archived = EMPTY_ARCHIVE();
      if (options.archiveMissing) {
        const keep: Record<CatalogueTable, string[]> = {
          areas: parsed.areas.map((r) => r.id),
          sub_areas: parsed.subAreas.map((r) => r.id),
          families: parsed.families.map((r) => r.id),
          defects: parsed.defects.map((r) => r.id),
          area_map: parsed.areaMap.map((r) => r.mapId),
        };
        // Children first, so an archived parent never has an active child.
        for (const table of [...CATALOGUE_TABLES].reverse()) {
          archived[table] = await masterData.archiveMissing(table, keep[table], options.actor, tx);
        }
        // Without a `Soiling Areas` sheet the soiling data is left alone (ADR-027 decision 7).
        if (parsed.soiling) {
          Object.assign(
            archived,
            await masterData.archiveMissingSoiling(
              parsed.soiling.areas.map((a) => a.id),
              parsed.soiling.map,
              options.actor,
              tx,
            ),
          );
        }
      }
      const changed =
        Object.values(tables).some((c) => c.inserted + c.updated > 0) ||
        Object.values(archived).some((ids) => ids.length > 0);
      if (options.dryRun) {
        throw new DryRunRollback({
          dryRun: true,
          tables,
          archived,
          changed,
          masterVersion: versionBefore,
        });
      }
      const masterVersion = changed ? await settings.bumpMasterVersion(tx) : versionBefore;
      await auditLog.append(
        {
          actor: options.actor,
          action: 'import',
          entity: 'catalogue',
          details: {
            file: options.file,
            tables,
            archiveMissing: options.archiveMissing,
            archived: Object.fromEntries(
              Object.entries(archived).map(([table, ids]) => [table, ids.length]),
            ),
            report: parsed.report,
            masterVersion,
          },
        },
        tx,
      );
      return { dryRun: false, tables, archived, changed, masterVersion };
    });
  } catch (error) {
    if (error instanceof DryRunRollback) return error.result;
    throw error;
  }
}
