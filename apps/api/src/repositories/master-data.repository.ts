/**
 * Master data (doc 02 §3): PSI users, factories and cells, defects and the area map. Reads serve `/master-data`,
 * login (doc 04 §3.1) and the submission checks (doc 04 §4.2); writes serve the import (doc 02 §5.1) and the admin app
 * (doc 02 §5.2). Rows are deactivated, never deleted. Callers that change what tablets download bump
 * `settings.master_version` in the same transaction (`SettingsRepository.bumpMasterVersion`).
 */
import type {
  Area,
  AreaId,
  AreaMapRow,
  Cell,
  Classification,
  DefectId,
  Factory,
  Family,
  PsiLevel,
  SoilingArea,
  SoilingMapEntry,
  User,
} from '@m100/shared';
import type { Database, Queryable } from '../db/database';
import { NO_CHANGES, upsert, type UpsertCounts } from './upsert';

export const MASTER_DATA_REPOSITORY = Symbol('MasterDataRepository');

export interface MasterDefect {
  id: DefectId;
  /** Exactly as imported; defects may share a name (ADR-009, ADR-026). */
  name: string;
  /** `null`: no category (the Other Defects of the adidas catalogue, ADR-026). */
  classification: Classification | null;
  /** The catalogue's threshold text (ADR-026); `null` for the old catalogue. */
  description: string | null;
  ctqCategory: string | null;
  ctqCode: string | null;
  active: boolean;
}

export interface SubAreaRef {
  id: string;
  areaId: AreaId;
  active: boolean;
}

export interface MapRowRef extends AreaMapRow {
  active: boolean;
}

/** A defect as the imports write it: an FTW defect may have no category and has a description (ADR-026). */
export interface DefectInput {
  id: DefectId;
  name: string;
  classification: Classification | null;
  ctqCategory: string | null;
  ctqCode: string | null;
  /** Absent for the old catalogue, written as NULL. */
  description?: string | null;
}

/** A row of `legacy_defect_map` (doc 02 §3.6). */
/** A soiling area as the catalogue import writes it (doc 02 §3.7, ADR-027). */
export interface SoilingAreaInput {
  id: string;
  name: string;
  sort: number;
}

/** A soiling area offered for a sub-area and CTQ (doc 02 §3.7, ADR-027). */
export interface SoilingMapInput {
  subAreaId: string;
  familyId: string;
  soilingAreaId: string;
  sort: number;
}

/** The key of a soiling map row as `archiveMissingSoiling` reports it: `<sub-area>/<CTQ>/<soiling area>`. */
export const soilingMapKey = (r: Omit<SoilingMapInput, 'sort'>): string =>
  `${r.subAreaId}/${r.familyId}/${r.soilingAreaId}`;

export interface LegacyMapInput {
  legacyDefectId: DefectId;
  defectId: DefectId;
}

/** The catalogue tables `archiveMissing` may archive (doc 02 §5.1a). */
export const CATALOGUE_TABLES = ['areas', 'sub_areas', 'families', 'defects', 'area_map'] as const;
export type CatalogueTable = (typeof CATALOGUE_TABLES)[number];
export interface CellInput {
  code: string;
  factory: string;
}
export interface AreaInput {
  id: AreaId;
  name: string;
  sort: number;
}
export interface SubAreaInput {
  id: string;
  areaId: AreaId;
  name: string;
  sort: number;
}
export type AreaMapInput = AreaMapRow;

/** Master tables whose rows can be deactivated and reactivated, with their key column. */
export const MASTER_ENTITIES = {
  psi_users: 'id',
  factories: 'id',
  cells: 'id',
  pos: 'po',
  defects: 'id',
  areas: 'id',
  sub_areas: 'id',
  families: 'id',
  area_map: 'id',
} as const;
export type MasterEntity = keyof typeof MASTER_ENTITIES;

export interface MasterDataRepository {
  /** Active (username, level) pairs, by name then level. */
  activeUsers(q?: Queryable): Promise<User[]>;
  /** Active factories of the form `F <number>` with their active cells, both in the order they were added. */
  activeFactories(q?: Queryable): Promise<Factory[]>;
  /** Active areas by `sort`, each with its active sub-areas by `sort`. */
  activeAreas(q?: Queryable): Promise<Area[]>;
  activeFamilies(q?: Queryable): Promise<Family[]>;
  activeDefects(q?: Queryable): Promise<MasterDefect[]>;
  /** Active map rows whose area, sub-area, family and defect are active too. */
  activeAreaMap(q?: Queryable): Promise<AreaMapRow[]>;
  /** Active soiling areas by sort (ADR-027). */
  activeSoilingAreas(q?: Queryable): Promise<SoilingArea[]>;
  /** Active soiling map rows of active soiling areas, sub-areas and CTQ classifications, by sort (ADR-027). */
  activeSoilingMap(q?: Queryable): Promise<SoilingMapEntry[]>;
  /**
   * Soiling map rows, active or not, of these soiling areas: a finding stays valid when its row was deactivated
   * after the PSI tapped it (doc 04 §4.2 rule 5a).
   */
  findSoilingMap(
    soilingAreaIds: readonly string[],
    q?: Queryable,
  ): Promise<(SoilingMapEntry & { soilingAreaName: string })[]>;
  /**
   * The family of each defect that has a map row, preferring an active row. `defects` has no family column
   * (doc 02 §3.4); the import gives every map row of a defect the defect's family from `Defect_Master`.
   */
  defectFamilies(q?: Queryable): Promise<{ defectId: DefectId; familyId: string }[]>;

  findActiveUser(username: string, level: PsiLevel, q?: Queryable): Promise<User | null>;
  /** The levels a name has in `psi_users`, active or not (an admin correction, ADR-024). */
  findUserLevels(username: string, q?: Queryable): Promise<PsiLevel[]>;
  /** The cell when it belongs to that factory, active or not (an admin correction, ADR-024). */
  findCell(factory: string, cell: string, q?: Queryable): Promise<Cell | null>;
  /** The cell when it and its factory are both active and it belongs to that factory. */
  findActiveCell(factory: string, cell: string, q?: Queryable): Promise<Cell | null>;
  /** Defects by id, active or not; ids that do not exist are missing from the result. */
  findDefects(ids: readonly string[], q?: Queryable): Promise<MasterDefect[]>;
  findSubAreas(ids: readonly string[], q?: Queryable): Promise<SubAreaRef[]>;
  /**
   * Map rows, active or not, for (sub-area, defect) pairs: a finding stays valid when its map row was deactivated
   * after the PSI tapped it (doc 04 §4.2 rule 4).
   */
  findMapRows(
    pairs: readonly { subAreaId: string; defectId: string }[],
    q?: Queryable,
  ): Promise<MapRowRef[]>;

  // Upserts by natural key; `active` of an existing row is left as an admin set it.
  upsertUsers(rows: readonly User[], q?: Queryable): Promise<UpsertCounts>;
  upsertFactories(names: readonly string[], q?: Queryable): Promise<UpsertCounts>;
  /** Every cell's factory must exist. */
  upsertCells(rows: readonly CellInput[], q?: Queryable): Promise<UpsertCounts>;
  upsertDefects(rows: readonly DefectInput[], q?: Queryable): Promise<UpsertCounts>;
  upsertAreas(rows: readonly AreaInput[], q?: Queryable): Promise<UpsertCounts>;
  upsertSubAreas(rows: readonly SubAreaInput[], q?: Queryable): Promise<UpsertCounts>;
  upsertFamilies(rows: readonly Family[], q?: Queryable): Promise<UpsertCounts>;
  upsertAreaMap(rows: readonly AreaMapInput[], q?: Queryable): Promise<UpsertCounts>;
  /** Upserts by legacy id; `actor` goes to `updated_by` of new and changed rows. */
  upsertLegacyMap(
    rows: readonly LegacyMapInput[],
    actor: string,
    q?: Queryable,
  ): Promise<UpsertCounts>;
  /**
   * Archives every row of `table` that is not archived and whose id is not in `keep` (doc 02 §5.1a,
   * `--archive-missing`); returns the archived ids, sorted. Deletes nothing.
   */
  /** Upserts by id; name and sort are overwritten. */
  upsertSoilingAreas(rows: readonly SoilingAreaInput[], q?: Queryable): Promise<UpsertCounts>;
  /** Upserts by (sub-area, CTQ, soiling area); sort is overwritten. */
  upsertSoilingMap(rows: readonly SoilingMapInput[], q?: Queryable): Promise<UpsertCounts>;
  /**
   * Archives the soiling areas and soiling map rows that are not archived and not in `keepAreas` / `keepMap`
   * (ADR-027 decision 7); returns the archived ids (map rows as `soilingMapKey`), sorted. Deletes nothing.
   */
  archiveMissingSoiling(
    keepAreas: readonly string[],
    keepMap: readonly Omit<SoilingMapInput, 'sort'>[],
    actor: string,
    q?: Queryable,
  ): Promise<{ soiling_areas: string[]; soiling_area_map: string[] }>;
  archiveMissing(
    table: CatalogueTable,
    keep: readonly string[],
    actor: string,
    q?: Queryable,
  ): Promise<string[]>;

  /** Deactivates or reactivates one row; `false` when no row has that key. */
  setActive(
    entity: MasterEntity,
    key: string | number,
    active: boolean,
    q?: Queryable,
  ): Promise<boolean>;
}

const FACTORY_NAME = '^F [0-9]+$';

const DEFECT_SELECT = `SELECT id, name, severity AS classification, description, ctq_category AS "ctqCategory",
                              ctq_code AS "ctqCode", active
                         FROM defects`;

export class PgMasterDataRepository implements MasterDataRepository {
  constructor(private readonly db: Database) {}

  async activeUsers(q: Queryable = this.db): Promise<User[]> {
    const { rows } = await q.query<User>(
      `SELECT username, level FROM psi_users WHERE active ORDER BY username, level`,
    );
    return rows;
  }

  async activeFactories(q: Queryable = this.db): Promise<Factory[]> {
    const { rows } = await q.query<Factory>(
      `SELECT f.name AS factory,
              coalesce(array_agg(c.code ORDER BY c.id) FILTER (WHERE c.id IS NOT NULL), '{}') AS cells
         FROM factories f
         LEFT JOIN cells c ON c.factory_id = f.id AND c.active
        WHERE f.active AND f.name ~ $1
        GROUP BY f.id
        ORDER BY f.id`,
      [FACTORY_NAME],
    );
    return rows;
  }

  async activeAreas(q: Queryable = this.db): Promise<Area[]> {
    const { rows } = await q.query<Area>(
      `SELECT a.id, a.name, a.sort AS "order",
              coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'order', s.sort)
                                ORDER BY s.sort, s.id) FILTER (WHERE s.id IS NOT NULL), '[]') AS "subAreas"
         FROM areas a
         LEFT JOIN sub_areas s ON s.area_id = a.id AND s.active
        WHERE a.active
        GROUP BY a.id
        ORDER BY a.sort, a.id`,
    );
    return rows;
  }

  async activeFamilies(q: Queryable = this.db): Promise<Family[]> {
    const { rows } = await q.query<Family>(
      `SELECT id, name FROM families WHERE active ORDER BY id`,
    );
    return rows;
  }

  async activeDefects(q: Queryable = this.db): Promise<MasterDefect[]> {
    const { rows } = await q.query<MasterDefect>(`${DEFECT_SELECT} WHERE active ORDER BY id`);
    return rows;
  }

  async activeAreaMap(q: Queryable = this.db): Promise<AreaMapRow[]> {
    const { rows } = await q.query<AreaMapRow>(
      `SELECT m.id AS "mapId", m.area_id AS "areaId", m.sub_area_id AS "subAreaId",
              m.family_id AS "familyId", m.defect_id AS "defectId"
         FROM area_map m
         JOIN areas a ON a.id = m.area_id AND a.active
         JOIN sub_areas s ON s.id = m.sub_area_id AND s.active
         JOIN families f ON f.id = m.family_id AND f.active
         JOIN defects d ON d.id = m.defect_id AND d.active
        WHERE m.active
        ORDER BY m.id`,
    );
    return rows;
  }

  async defectFamilies(
    q: Queryable = this.db,
  ): Promise<{ defectId: DefectId; familyId: string }[]> {
    const { rows } = await q.query<{ defectId: DefectId; familyId: string }>(
      `SELECT DISTINCT ON (defect_id) defect_id AS "defectId", family_id AS "familyId"
         FROM area_map
        ORDER BY defect_id, active DESC, id`,
    );
    return rows;
  }

  async findActiveUser(
    username: string,
    level: PsiLevel,
    q: Queryable = this.db,
  ): Promise<User | null> {
    const { rows } = await q.query<User>(
      `SELECT username, level FROM psi_users WHERE active AND username = $1 AND level = $2`,
      [username, level],
    );
    return rows[0] ?? null;
  }

  async findUserLevels(username: string, q: Queryable = this.db): Promise<PsiLevel[]> {
    const { rows } = await q.query<{ level: PsiLevel }>(
      'SELECT level FROM psi_users WHERE username = $1 ORDER BY level',
      [username],
    );
    return rows.map((r) => r.level);
  }

  async findCell(factory: string, cell: string, q: Queryable = this.db): Promise<Cell | null> {
    const { rows } = await q.query<Cell>(
      `SELECT f.name AS factory, c.code AS cell
         FROM cells c JOIN factories f ON f.id = c.factory_id
        WHERE f.name = $1 AND c.code = $2`,
      [factory, cell],
    );
    return rows[0] ?? null;
  }

  async findActiveCell(
    factory: string,
    cell: string,
    q: Queryable = this.db,
  ): Promise<Cell | null> {
    const { rows } = await q.query<Cell>(
      `SELECT f.name AS factory, c.code AS cell
         FROM cells c JOIN factories f ON f.id = c.factory_id
        WHERE c.active AND f.active AND f.name = $1 AND c.code = $2`,
      [factory, cell],
    );
    return rows[0] ?? null;
  }

  async findDefects(ids: readonly string[], q: Queryable = this.db): Promise<MasterDefect[]> {
    const { rows } = await q.query<MasterDefect>(
      `${DEFECT_SELECT} WHERE id = ANY($1::text[]) ORDER BY id`,
      [ids],
    );
    return rows;
  }

  async findSubAreas(ids: readonly string[], q: Queryable = this.db): Promise<SubAreaRef[]> {
    const { rows } = await q.query<SubAreaRef>(
      `SELECT id, area_id AS "areaId", active FROM sub_areas WHERE id = ANY($1::text[]) ORDER BY id`,
      [ids],
    );
    return rows;
  }

  async activeSoilingAreas(q: Queryable = this.db): Promise<SoilingArea[]> {
    const { rows } = await q.query<SoilingArea>(
      `SELECT id, name, sort AS "order" FROM soiling_areas WHERE active ORDER BY sort, id`,
    );
    return rows;
  }

  async activeSoilingMap(q: Queryable = this.db): Promise<SoilingMapEntry[]> {
    const { rows } = await q.query<SoilingMapEntry>(
      `SELECT m.sub_area_id AS "subAreaId", m.family_id AS "familyId", m.soiling_area_id AS "soilingAreaId",
              m.sort AS "order"
         FROM soiling_area_map m
         JOIN soiling_areas s ON s.id = m.soiling_area_id AND s.active
         JOIN sub_areas sa ON sa.id = m.sub_area_id AND sa.active
         JOIN families f ON f.id = m.family_id AND f.active
        WHERE m.active
        ORDER BY m.sub_area_id, m.family_id, m.sort, m.soiling_area_id`,
    );
    return rows;
  }

  async findSoilingMap(
    soilingAreaIds: readonly string[],
    q: Queryable = this.db,
  ): Promise<(SoilingMapEntry & { soilingAreaName: string })[]> {
    if (soilingAreaIds.length === 0) return [];
    const { rows } = await q.query<SoilingMapEntry & { soilingAreaName: string }>(
      `SELECT m.sub_area_id AS "subAreaId", m.family_id AS "familyId", m.soiling_area_id AS "soilingAreaId",
              m.sort AS "order", s.name AS "soilingAreaName"
         FROM soiling_area_map m
         JOIN soiling_areas s ON s.id = m.soiling_area_id
        WHERE m.soiling_area_id = ANY ($1::text[])`,
      [soilingAreaIds],
    );
    return rows;
  }

  async findMapRows(
    pairs: readonly { subAreaId: string; defectId: string }[],
    q: Queryable = this.db,
  ): Promise<MapRowRef[]> {
    const { rows } = await q.query<MapRowRef>(
      `SELECT m.id AS "mapId", m.area_id AS "areaId", m.sub_area_id AS "subAreaId",
              m.family_id AS "familyId", m.defect_id AS "defectId", m.active
         FROM area_map m
         JOIN unnest($1::text[], $2::text[]) AS p (sub_area_id, defect_id)
           ON p.sub_area_id = m.sub_area_id AND p.defect_id = m.defect_id
        ORDER BY m.id`,
      [pairs.map((p) => p.subAreaId), pairs.map((p) => p.defectId)],
    );
    return rows;
  }

  upsertUsers(rows: readonly User[], q: Queryable = this.db): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'psi_users',
        key: ['username', 'level'],
        columns: [
          { name: 'username', type: 'text', value: (r) => r.username },
          { name: 'level', type: 'text', value: (r) => r.level },
        ],
        update: [],
      },
      rows,
    );
  }

  upsertFactories(names: readonly string[], q: Queryable = this.db): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'factories',
        key: ['name'],
        columns: [{ name: 'name', type: 'text', value: (name: string) => name }],
        update: [],
      },
      names,
    );
  }

  async upsertCells(rows: readonly CellInput[], q: Queryable = this.db): Promise<UpsertCounts> {
    if (rows.length === 0) return { ...NO_CHANGES };
    const { rows: factories } = await q.query<{ id: number; name: string }>(
      `SELECT id, name FROM factories WHERE name = ANY($1::text[])`,
      [[...new Set(rows.map((r) => r.factory))]],
    );
    const idOf = new Map(factories.map((f) => [f.name, f.id]));
    const missing = [...new Set(rows.map((r) => r.factory))].filter((name) => !idOf.has(name));
    if (missing.length > 0) throw new Error(`Unknown factories for cells: ${missing.join(', ')}`);
    return upsert(
      q,
      {
        table: 'cells',
        key: ['code'],
        columns: [
          { name: 'code', type: 'text', value: (r) => r.code },
          { name: 'factory_id', type: 'integer', value: (r) => idOf.get(r.factory) },
        ],
        update: ['factory_id'],
      },
      rows,
    );
  }

  upsertDefects(rows: readonly DefectInput[], q: Queryable = this.db): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'defects',
        key: ['id'],
        columns: [
          { name: 'id', type: 'text', value: (r) => r.id },
          { name: 'name', type: 'text', value: (r) => r.name },
          { name: 'severity', type: 'text', value: (r) => r.classification },
          { name: 'ctq_category', type: 'text', value: (r) => r.ctqCategory },
          { name: 'ctq_code', type: 'text', value: (r) => r.ctqCode },
          { name: 'description', type: 'text', value: (r) => r.description ?? null },
        ],
        update: ['name', 'severity', 'ctq_category', 'ctq_code', 'description'],
      },
      rows,
    );
  }

  upsertAreas(rows: readonly AreaInput[], q: Queryable = this.db): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'areas',
        key: ['id'],
        columns: [
          { name: 'id', type: 'text', value: (r) => r.id },
          { name: 'name', type: 'text', value: (r) => r.name },
          { name: 'sort', type: 'integer', value: (r) => r.sort },
        ],
        update: ['name', 'sort'],
      },
      rows,
    );
  }

  upsertSubAreas(rows: readonly SubAreaInput[], q: Queryable = this.db): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'sub_areas',
        key: ['id'],
        columns: [
          { name: 'id', type: 'text', value: (r) => r.id },
          { name: 'area_id', type: 'text', value: (r) => r.areaId },
          { name: 'name', type: 'text', value: (r) => r.name },
          { name: 'sort', type: 'integer', value: (r) => r.sort },
        ],
        update: ['area_id', 'name', 'sort'],
      },
      rows,
    );
  }

  upsertFamilies(rows: readonly Family[], q: Queryable = this.db): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'families',
        key: ['id'],
        columns: [
          { name: 'id', type: 'text', value: (r) => r.id },
          { name: 'name', type: 'text', value: (r) => r.name },
        ],
        update: ['name'],
      },
      rows,
    );
  }

  upsertAreaMap(rows: readonly AreaMapInput[], q: Queryable = this.db): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'area_map',
        key: ['id'],
        columns: [
          { name: 'id', type: 'text', value: (r) => r.mapId },
          { name: 'area_id', type: 'text', value: (r) => r.areaId },
          { name: 'sub_area_id', type: 'text', value: (r) => r.subAreaId },
          { name: 'family_id', type: 'text', value: (r) => r.familyId },
          { name: 'defect_id', type: 'text', value: (r) => r.defectId },
        ],
        update: ['area_id', 'sub_area_id', 'family_id', 'defect_id'],
      },
      rows,
    );
  }

  upsertLegacyMap(
    rows: readonly LegacyMapInput[],
    actor: string,
    q: Queryable = this.db,
  ): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'legacy_defect_map',
        key: ['legacy_defect_id'],
        columns: [
          { name: 'legacy_defect_id', type: 'text', value: (r) => r.legacyDefectId },
          { name: 'defect_id', type: 'text', value: (r) => r.defectId },
          { name: 'updated_by', type: 'text', value: () => actor },
        ],
        update: ['defect_id', 'updated_by'],
        compare: ['defect_id'],
      },
      rows,
    );
  }

  upsertSoilingAreas(
    rows: readonly SoilingAreaInput[],
    q: Queryable = this.db,
  ): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'soiling_areas',
        key: ['id'],
        columns: [
          { name: 'id', type: 'text', value: (r) => r.id },
          { name: 'name', type: 'text', value: (r) => r.name },
          { name: 'sort', type: 'integer', value: (r) => r.sort },
        ],
        update: ['name', 'sort'],
      },
      rows,
    );
  }

  upsertSoilingMap(
    rows: readonly SoilingMapInput[],
    q: Queryable = this.db,
  ): Promise<UpsertCounts> {
    return upsert(
      q,
      {
        table: 'soiling_area_map',
        key: ['sub_area_id', 'family_id', 'soiling_area_id'],
        columns: [
          { name: 'sub_area_id', type: 'text', value: (r) => r.subAreaId },
          { name: 'family_id', type: 'text', value: (r) => r.familyId },
          { name: 'soiling_area_id', type: 'text', value: (r) => r.soilingAreaId },
          { name: 'sort', type: 'integer', value: (r) => r.sort },
        ],
        update: ['sort'],
      },
      rows,
    );
  }

  async archiveMissingSoiling(
    keepAreas: readonly string[],
    keepMap: readonly Omit<SoilingMapInput, 'sort'>[],
    actor: string,
    q: Queryable = this.db,
  ): Promise<{ soiling_areas: string[]; soiling_area_map: string[] }> {
    const map = await q.query<{ id: string }>(
      `UPDATE soiling_area_map
          SET active = false, archived_at = now(), archived_by = $2, updated_at = now()
        WHERE archived_at IS NULL
          AND NOT ((sub_area_id || '/' || family_id || '/' || soiling_area_id) = ANY ($1::text[]))
        RETURNING sub_area_id || '/' || family_id || '/' || soiling_area_id AS id`,
      [keepMap.map(soilingMapKey), actor],
    );
    const areas = await q.query<{ id: string }>(
      `UPDATE soiling_areas
          SET active = false, archived_at = now(), archived_by = $2, updated_at = now()
        WHERE archived_at IS NULL AND NOT (id = ANY ($1::text[]))
        RETURNING id`,
      [keepAreas, actor],
    );
    return {
      soiling_areas: areas.rows.map((r) => r.id).sort(),
      soiling_area_map: map.rows.map((r) => r.id).sort(),
    };
  }

  async archiveMissing(
    table: CatalogueTable,
    keep: readonly string[],
    actor: string,
    q: Queryable = this.db,
  ): Promise<string[]> {
    // The table name goes into the SQL text, so accept only the known ones.
    if (!CATALOGUE_TABLES.includes(table)) throw new Error(`Not a catalogue table: ${table}`);
    const { rows } = await q.query<{ id: string }>(
      `UPDATE ${table}
          SET active = false, archived_at = now(), archived_by = $2, updated_at = now()
        WHERE archived_at IS NULL AND NOT (id = ANY ($1::text[]))
        RETURNING id`,
      [keep, actor],
    );
    return rows.map((r) => r.id).sort();
  }

  async setActive(
    entity: MasterEntity,
    key: string | number,
    active: boolean,
    q: Queryable = this.db,
  ): Promise<boolean> {
    // The table name goes into the SQL text, so accept only the known ones.
    if (!Object.hasOwn(MASTER_ENTITIES, entity)) throw new Error(`Not a master table: ${entity}`);
    const column = MASTER_ENTITIES[entity];
    // "found" is true also when the row already had that state.
    const { rows } = await q.query<{ found: boolean }>(
      `WITH changed AS (
         UPDATE ${entity} SET active = $2, updated_at = now() WHERE ${column} = $1 AND active <> $2 RETURNING 1
       )
       SELECT EXISTS (SELECT 1 FROM changed) OR EXISTS (SELECT 1 FROM ${entity} WHERE ${column} = $1) AS found`,
      [key, active],
    );
    return rows[0]?.found === true;
  }
}
