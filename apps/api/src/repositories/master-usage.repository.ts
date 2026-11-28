/**
 * Layered delete of master data (ADR-026 decision 5, doc 02 §5.2): who uses a master row, and delete it when nothing
 * does, else archive it. "Used" means a submission, a revision or a finding refers to the row (by foreign key or by
 * the snapshot keys username + level, factory, cell, PO) or another master row does. A map row counts as used when a
 * finding has its area, sub-area and defect, because the API accepts a finding whose map row existed when it was
 * tapped (doc 04 §4.2 rule 4). The legacy map is used by nothing and is always deleted.
 *
 * The usage check and the change run in one transaction with the row locked, so a submission written meanwhile
 * either sees the row or waits; the foreign keys (`ON DELETE RESTRICT`) are the last guard.
 */
import type { Database, Queryable } from '../db/database';

export const MASTER_USAGE_REPOSITORY = Symbol('MasterUsageRepository');

export const MASTER_ENTITIES = [
  'psi-users',
  'factories',
  'cells',
  'pos',
  'areas',
  'sub-areas',
  'ctq',
  'defects',
  'area-map',
  'legacy-map',
  'soiling-areas',
  'soiling-map',
] as const;
export type MasterEntity = (typeof MASTER_ENTITIES)[number];

export interface MasterUsage {
  /** Submissions whose original refers to the row. */
  submissions: number;
  /** Corrections (revisions) that refer to the row. */
  revisions: number;
  /** Other master rows that refer to it (cells of a factory, sub-areas and map rows, legacy map rows). */
  masterRows: number;
  inUse: boolean;
  /** What `remove` will do. */
  action: 'delete' | 'archive';
}

export interface RemoveResult {
  action: 'deleted' | 'archived';
  usage: MasterUsage;
  /** The row before the change, for the audit log. */
  before: Record<string, unknown>;
}

export interface MasterUsageRepository {
  /** `null` when no row has this id. */
  usage(entity: MasterEntity, id: string | number, q?: Queryable): Promise<MasterUsage | null>;
  /** Deletes an unused row, archives a used one (`actor` = `admin:<username>`); `null` when no row has this id. */
  remove(
    entity: MasterEntity,
    id: string | number,
    actor: string,
    q?: Queryable,
  ): Promise<RemoveResult | null>;
  /** Clears the archive of an archived row; the row stays inactive. `false` when the row is unknown or not archived. */
  restore(entity: MasterEntity, id: string | number, q?: Queryable): Promise<boolean>;
}

interface Table {
  table: string;
  key: string;
  /** Archive columns exist (every master table but the legacy map). */
  archivable: boolean;
  /** SQL with `$1` = the row's key, answering `submissions`, `revisions`, `master_rows`. */
  usage: string;
}

/** Distinct submissions / revisions with a finding (or photo) matching `cond` (on alias `f` / `p`). */
const byFindings = (cond: string, photos = false): string => `
  (SELECT count(DISTINCT s) FROM (
     SELECT f.submission_id AS s FROM submission_findings f WHERE ${cond}
     ${photos ? `UNION SELECT p.submission_id FROM submission_photos p WHERE ${cond.replaceAll('f.', 'p.')}` : ''}
   ) x)::integer AS submissions,
  (SELECT count(DISTINCT r) FROM (
     SELECT f.revision_id AS r FROM submission_revision_findings f WHERE ${cond}
     ${photos ? `UNION SELECT p.revision_id FROM submission_revision_photos p WHERE ${cond.replaceAll('f.', 'p.')}` : ''}
   ) x)::integer AS revisions`;

/** Submissions / revisions whose snapshot column `column` equals `value` (a SQL expression). */
const bySnapshot = (column: string, value: string): string => `
  (SELECT count(*) FROM submissions s WHERE s.${column} = ${value})::integer AS submissions,
  (SELECT count(*) FROM submission_revisions r WHERE r.${column} = ${value})::integer AS revisions`;

const TABLES: Readonly<Record<MasterEntity, Table>> = {
  'psi-users': {
    table: 'psi_users',
    key: 'id',
    archivable: true,
    // A revision keeps the original's level (ADR-024), so its level is the submission's.
    usage: `SELECT
      (SELECT count(*) FROM submissions s WHERE s.username = u.username AND s.level = u.level)::integer AS submissions,
      (SELECT count(*) FROM submission_revisions r JOIN submissions s ON s.id = r.submission_id
        WHERE r.username = u.username AND s.level = u.level)::integer AS revisions,
      0 AS master_rows
      FROM psi_users u WHERE u.id = $1`,
  },
  factories: {
    table: 'factories',
    key: 'id',
    archivable: true,
    usage: `SELECT ${bySnapshot('factory', 'fa.name')},
      (SELECT count(*) FROM cells c WHERE c.factory_id = fa.id)::integer AS master_rows
      FROM factories fa WHERE fa.id = $1`,
  },
  cells: {
    table: 'cells',
    key: 'id',
    archivable: true,
    usage: `SELECT ${bySnapshot('cell', 'c.code')}, 0 AS master_rows FROM cells c WHERE c.id = $1`,
  },
  pos: {
    table: 'pos',
    key: 'po',
    archivable: true,
    usage: `SELECT ${bySnapshot('po', 'o.po')}, 0 AS master_rows FROM pos o WHERE o.po = $1`,
  },
  areas: {
    table: 'areas',
    key: 'id',
    archivable: true,
    usage: `SELECT ${byFindings('f.area_id = $1')},
      ((SELECT count(*) FROM sub_areas WHERE area_id = $1) + (SELECT count(*) FROM area_map WHERE area_id = $1))::integer
        AS master_rows
      FROM areas WHERE id = $1`,
  },
  'sub-areas': {
    table: 'sub_areas',
    key: 'id',
    archivable: true,
    usage: `SELECT ${byFindings('f.sub_area_id = $1')},
      (SELECT count(*) FROM area_map WHERE sub_area_id = $1)::integer AS master_rows
      FROM sub_areas WHERE id = $1`,
  },
  ctq: {
    table: 'families',
    key: 'id',
    archivable: true,
    usage: `SELECT ${byFindings('f.family_id = $1')},
      ((SELECT count(*) FROM area_map WHERE family_id = $1) + (SELECT count(*) FROM defects WHERE ctq_code = $1))::integer AS master_rows
      FROM families WHERE id = $1`,
  },
  defects: {
    table: 'defects',
    key: 'id',
    archivable: true,
    usage: `SELECT ${byFindings('f.defect_id = $1', true)},
      ((SELECT count(*) FROM area_map WHERE defect_id = $1)
        + (SELECT count(*) FROM legacy_defect_map WHERE legacy_defect_id = $1 OR defect_id = $1))::integer AS master_rows
      FROM defects WHERE id = $1`,
  },
  'area-map': {
    table: 'area_map',
    key: 'id',
    archivable: true,
    usage: `SELECT ${byFindings('f.area_id = m.area_id AND f.sub_area_id = m.sub_area_id AND f.defect_id = m.defect_id')},
      0 AS master_rows
      FROM area_map m WHERE m.id = $1`,
  },
  'legacy-map': {
    table: 'legacy_defect_map',
    key: 'legacy_defect_id',
    archivable: false,
    usage: `SELECT 0 AS submissions, 0 AS revisions, 0 AS master_rows
      FROM legacy_defect_map WHERE legacy_defect_id = $1`,
  },
  // ADR-027: a soiling area is used by findings and by its map rows; a map row by findings of its sub-area, CTQ and
  // soiling area, which the API accepts because the row existed when the PSI tapped (doc 04 §4.2 rule 5a).
  'soiling-areas': {
    table: 'soiling_areas',
    key: 'id',
    archivable: true,
    usage: `SELECT ${byFindings('f.soiling_area_id = $1')},
      (SELECT count(*) FROM soiling_area_map WHERE soiling_area_id = $1)::integer AS master_rows
      FROM soiling_areas WHERE id = $1`,
  },
  'soiling-map': {
    table: 'soiling_area_map',
    key: 'id',
    archivable: true,
    usage: `SELECT ${byFindings(
      'f.sub_area_id = m.sub_area_id AND f.family_id = m.family_id AND f.soiling_area_id = m.soiling_area_id',
    )},
      0 AS master_rows
      FROM soiling_area_map m WHERE m.id = $1::integer`,
  },
};

export class PgMasterUsageRepository implements MasterUsageRepository {
  /**
   * `db` serves calls without a `Queryable`; a caller that always passes its own transaction (the admin service,
   * inside a TypeORM transaction) constructs it without one.
   */
  constructor(private readonly db: Database | null = null) {}

  private queryable(q?: Queryable): Queryable {
    if (q) return q;
    if (!this.db) throw new Error('PgMasterUsageRepository needs a Queryable or a Database');
    return this.db;
  }

  async usage(
    entity: MasterEntity,
    id: string | number,
    q?: Queryable,
  ): Promise<MasterUsage | null> {
    const { rows } = await this.queryable(q).query<{
      submissions: number;
      revisions: number;
      master_rows: number;
    }>(TABLES[entity].usage, [id]);
    const row = rows[0];
    if (!row) return null;
    const inUse = row.submissions + row.revisions + row.master_rows > 0;
    return {
      submissions: row.submissions,
      revisions: row.revisions,
      masterRows: row.master_rows,
      inUse,
      action: inUse ? 'archive' : 'delete',
    };
  }

  remove(
    entity: MasterEntity,
    id: string | number,
    actor: string,
    q?: Queryable,
  ): Promise<RemoveResult | null> {
    const run = async (tx: Queryable): Promise<RemoveResult | null> => {
      const { table, key, archivable } = TABLES[entity];
      const locked = await tx.query<Record<string, unknown>>(
        `SELECT * FROM ${table} WHERE ${key} = $1 FOR UPDATE`,
        [id],
      );
      const before = locked.rows[0];
      if (!before) return null;
      const usage = (await this.usage(entity, id, tx))!;
      if (!usage.inUse || !archivable) {
        await tx.query(`DELETE FROM ${table} WHERE ${key} = $1`, [id]);
        return { action: 'deleted', usage, before };
      }
      // An archived row keeps its first archive time and author.
      await tx.query(
        `UPDATE ${table}
            SET active = false, archived_at = COALESCE(archived_at, now()),
                archived_by = COALESCE(archived_by, $2), updated_at = now()
          WHERE ${key} = $1`,
        [id, actor],
      );
      return { action: 'archived', usage, before };
    };
    if (q) return run(q);
    if (!this.db) throw new Error('PgMasterUsageRepository needs a Queryable or a Database');
    return this.db.transaction(run);
  }

  async restore(entity: MasterEntity, id: string | number, q?: Queryable): Promise<boolean> {
    const { table, key, archivable } = TABLES[entity];
    if (!archivable) return false;
    const { rowCount } = await this.queryable(q).query(
      `UPDATE ${table} SET active = false, archived_at = NULL, archived_by = NULL, updated_at = now()
        WHERE ${key} = $1 AND archived_at IS NOT NULL`,
      [id],
    );
    return rowCount === 1;
  }
}
