/**
 * The SHAS of a PO (ADR-028, doc 02 §3.8, §5.2): `shas_documents` (one per Service Identifier, its PDF once uploaded)
 * and `po_shas_map` (PO -> Service Identifier). Not tablet master data: no change here bumps `master_version`.
 * The service validates import rows (one Service Identifier per PO, one file name per Service Identifier) before
 * they reach this repository.
 */
import type { Database, Queryable } from '../db/database';

export const SHAS_REPOSITORY = Symbol('ShasRepository');

/** One validated row of the SHAS list: PO as text, exactly as in the file (AC-03.5). */
export interface ShasMappingRow {
  po: string;
  serviceIdentifier: string;
  fileName: string;
}

/** What replacing the mapping with a list changes (doc 04 `ShasImportReport.counts` without `read` / `skipped`). */
export interface ShasMappingDiff {
  /** POs new to the mapping. */
  added: number;
  /** POs mapped to another Service Identifier. */
  changed: number;
  /** Mapped POs missing from the list. */
  removed: number;
  unchanged: number;
  documentsAdded: number;
  /** Stored Service Identifiers with another file name in the list. */
  documentsRenamed: number;
}

export interface ShasPdf {
  storeKey: string;
  sizeBytes: number;
  /** Lower-case hex. */
  sha256: string;
  uploadedAt: Date;
  uploadedBy: string;
}

export interface ShasDocument {
  serviceIdentifier: string;
  fileName: string;
  poCount: number;
  pdf: ShasPdf | null;
}

/** The tablet's view of a PO's SHAS (doc 04 §3.5): only when the PO is mapped and its document has a PDF. */
export interface ShasOfPo {
  po: string;
  serviceIdentifier: string;
  fileName: string;
  storeKey: string;
  sha256: string;
  sizeBytes: number;
  uploadedAt: Date;
}

export interface ShasPoMatch {
  po: string;
  serviceIdentifier: string;
  fileName: string;
  hasPdf: boolean;
}

export interface ShasTotals {
  pos: number;
  documents: number;
  withPdf: number;
}

export type ShasDeleteResult =
  | { status: 'deleted'; storeKey: string | null }
  | { status: 'in_use'; poCount: number }
  | { status: 'not_found' };

export interface ShasRepository {
  /** What `replaceMapping(rows)` would change; writes nothing (the dry run). */
  diffMapping(rows: readonly ShasMappingRow[], q?: Queryable): Promise<ShasMappingDiff>;
  /**
   * Makes the mapping equal to `rows` (doc 02 §5.2): new documents without PDF, changed file names updated (the PDF
   * kept), POs missing from `rows` removed; documents no PO uses stay. Pass the transaction that also writes the
   * audit row. Concurrent replacements are serialised by a table lock.
   */
  replaceMapping(rows: readonly ShasMappingRow[], q: Queryable): Promise<ShasMappingDiff>;
  findDocument(serviceIdentifier: string, q?: Queryable): Promise<ShasDocument | null>;
  /** The Service Identifier whose `file_name` equals `fileName`, ignoring case (both NFC). */
  findByFileName(fileName: string, q?: Queryable): Promise<string | null>;
  /** Ordered by Service Identifier. `search` matches Service Identifier or file name, ignoring case. */
  listDocuments(
    filter?: { search?: string; missingPdf?: boolean },
    q?: Queryable,
  ): Promise<ShasDocument[]>;
  totals(q?: Queryable): Promise<ShasTotals>;
  /** Mapped POs containing `search`, ignoring case; ordered by PO. */
  findPos(search: string, limit: number, q?: Queryable): Promise<ShasPoMatch[]>;
  findForPo(po: string, q?: Queryable): Promise<ShasOfPo | null>;
  /**
   * Points the document to a new PDF and returns the previous one (null: none), or `undefined` when the Service
   * Identifier is unknown. Locks the row; pass the transaction that also writes the audit row.
   */
  setPdf(
    serviceIdentifier: string,
    pdf: ShasPdf,
    q: Queryable,
  ): Promise<ShasPdf | null | undefined>;
  /** Deletes a document no PO uses (doc 02 §5.2). Pass the transaction that also writes the audit row. */
  deleteDocument(serviceIdentifier: string, q: Queryable): Promise<ShasDeleteResult>;
}

interface DocumentRow {
  serviceIdentifier: string;
  fileName: string;
  poCount: number;
  storeKey: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  uploadedAt: Date | null;
  uploadedBy: string | null;
}

const DOCUMENT_COLUMNS = `
  d.service_identifier AS "serviceIdentifier",
  d.file_name AS "fileName",
  (SELECT count(*)::int FROM po_shas_map m WHERE m.service_identifier = d.service_identifier) AS "poCount",
  d.store_key AS "storeKey",
  d.size_bytes AS "sizeBytes",
  encode(d.sha256, 'hex') AS sha256,
  d.uploaded_at AS "uploadedAt",
  d.uploaded_by AS "uploadedBy"`;

/** The rows as one array per column, for `unnest` (doc 02 §5.1: a few statements, not thousands). */
const INPUT = `
  input AS (
    SELECT * FROM unnest($1::text[], $2::text[], $3::text[]) AS i (po, service_identifier, file_name)
  ),
  docs AS (SELECT DISTINCT service_identifier, file_name FROM input)`;

const columns = (rows: readonly ShasMappingRow[]) => [
  rows.map((r) => r.po),
  rows.map((r) => r.serviceIdentifier),
  rows.map((r) => r.fileName),
];

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

export class PgShasRepository implements ShasRepository {
  constructor(private readonly db: Database) {}

  async diffMapping(
    rows: readonly ShasMappingRow[],
    q: Queryable = this.db,
  ): Promise<ShasMappingDiff> {
    const { rows: result } = await q.query<ShasMappingDiff>(
      `WITH ${INPUT}
       SELECT
         (SELECT count(*)::int FROM input i WHERE NOT EXISTS (SELECT 1 FROM po_shas_map m WHERE m.po = i.po))
           AS added,
         (SELECT count(*)::int FROM input i JOIN po_shas_map m ON m.po = i.po
           WHERE m.service_identifier <> i.service_identifier) AS changed,
         (SELECT count(*)::int FROM po_shas_map m WHERE NOT EXISTS (SELECT 1 FROM input i WHERE i.po = m.po))
           AS removed,
         (SELECT count(*)::int FROM input i JOIN po_shas_map m ON m.po = i.po
           WHERE m.service_identifier = i.service_identifier) AS unchanged,
         (SELECT count(*)::int FROM docs x
           WHERE NOT EXISTS (SELECT 1 FROM shas_documents d WHERE d.service_identifier = x.service_identifier))
           AS "documentsAdded",
         (SELECT count(*)::int FROM docs x JOIN shas_documents d ON d.service_identifier = x.service_identifier
           WHERE d.file_name <> x.file_name) AS "documentsRenamed"`,
      columns(rows),
    );
    return result[0]!;
  }

  async replaceMapping(rows: readonly ShasMappingRow[], q: Queryable): Promise<ShasMappingDiff> {
    // Two imports at once would each see the other's rows half written; the second waits for the first.
    await q.query('LOCK TABLE po_shas_map IN SHARE ROW EXCLUSIVE MODE');
    const diff = await this.diffMapping(rows, q);
    const params = columns(rows);
    await q.query(
      `WITH ${INPUT}
       INSERT INTO shas_documents (service_identifier, file_name)
       SELECT service_identifier, file_name FROM docs
       ON CONFLICT (service_identifier) DO UPDATE SET file_name = EXCLUDED.file_name, updated_at = now()
        WHERE shas_documents.file_name IS DISTINCT FROM EXCLUDED.file_name`,
      params,
    );
    await q.query(
      `DELETE FROM po_shas_map m
        WHERE NOT EXISTS (SELECT 1 FROM unnest($1::text[]) AS i (po) WHERE i.po = m.po)`,
      [params[0]],
    );
    await q.query(
      `WITH ${INPUT}
       INSERT INTO po_shas_map (po, service_identifier)
       SELECT po, service_identifier FROM input
       ON CONFLICT (po) DO UPDATE SET service_identifier = EXCLUDED.service_identifier, updated_at = now()
        WHERE po_shas_map.service_identifier IS DISTINCT FROM EXCLUDED.service_identifier`,
      params,
    );
    return diff;
  }

  async findDocument(
    serviceIdentifier: string,
    q: Queryable = this.db,
  ): Promise<ShasDocument | null> {
    const { rows } = await q.query<DocumentRow>(
      `SELECT ${DOCUMENT_COLUMNS} FROM shas_documents d WHERE d.service_identifier = $1`,
      [serviceIdentifier],
    );
    return rows[0] ? toDocument(rows[0]) : null;
  }

  async findByFileName(fileName: string, q: Queryable = this.db): Promise<string | null> {
    const { rows } = await q.query<{ serviceIdentifier: string }>(
      `SELECT service_identifier AS "serviceIdentifier" FROM shas_documents
        WHERE lower(file_name) = lower($1) ORDER BY service_identifier LIMIT 1`,
      [fileName.normalize('NFC')],
    );
    return rows[0]?.serviceIdentifier ?? null;
  }

  async listDocuments(
    { search, missingPdf = false }: { search?: string; missingPdf?: boolean } = {},
    q: Queryable = this.db,
  ): Promise<ShasDocument[]> {
    const pattern = search?.trim() ? `%${escapeLike(search.trim())}%` : null;
    const { rows } = await q.query<DocumentRow>(
      `SELECT ${DOCUMENT_COLUMNS} FROM shas_documents d
        WHERE ($1::text IS NULL OR d.service_identifier ILIKE $1 OR d.file_name ILIKE $1)
          AND (NOT $2::boolean OR d.store_key IS NULL)
        ORDER BY d.service_identifier`,
      [pattern, missingPdf],
    );
    return rows.map(toDocument);
  }

  async totals(q: Queryable = this.db): Promise<ShasTotals> {
    const { rows } = await q.query<ShasTotals>(
      `SELECT (SELECT count(*)::int FROM po_shas_map) AS pos,
              (SELECT count(*)::int FROM shas_documents) AS documents,
              (SELECT count(*)::int FROM shas_documents WHERE store_key IS NOT NULL) AS "withPdf"`,
    );
    return rows[0]!;
  }

  async findPos(search: string, limit: number, q: Queryable = this.db): Promise<ShasPoMatch[]> {
    const { rows } = await q.query<ShasPoMatch>(
      `SELECT m.po, m.service_identifier AS "serviceIdentifier", d.file_name AS "fileName",
              d.store_key IS NOT NULL AS "hasPdf"
         FROM po_shas_map m JOIN shas_documents d USING (service_identifier)
        WHERE m.po ILIKE $1
        ORDER BY m.po
        LIMIT $2`,
      [`%${escapeLike(search.trim())}%`, limit],
    );
    return rows;
  }

  async findForPo(po: string, q: Queryable = this.db): Promise<ShasOfPo | null> {
    const { rows } = await q.query<ShasOfPo>(
      `SELECT m.po, d.service_identifier AS "serviceIdentifier", d.file_name AS "fileName",
              d.store_key AS "storeKey", encode(d.sha256, 'hex') AS sha256, d.size_bytes AS "sizeBytes",
              d.uploaded_at AS "uploadedAt"
         FROM po_shas_map m JOIN shas_documents d USING (service_identifier)
        WHERE m.po = $1 AND d.store_key IS NOT NULL`,
      [po],
    );
    return rows[0] ?? null;
  }

  async setPdf(
    serviceIdentifier: string,
    pdf: ShasPdf,
    q: Queryable,
  ): Promise<ShasPdf | null | undefined> {
    const { rows } = await q.query<DocumentRow>(
      `SELECT ${DOCUMENT_COLUMNS} FROM shas_documents d WHERE d.service_identifier = $1 FOR UPDATE`,
      [serviceIdentifier],
    );
    if (!rows[0]) return undefined;
    await q.query(
      `UPDATE shas_documents
          SET store_key = $2, size_bytes = $3, sha256 = decode($4, 'hex'), uploaded_at = $5, uploaded_by = $6,
              updated_at = now()
        WHERE service_identifier = $1`,
      [serviceIdentifier, pdf.storeKey, pdf.sizeBytes, pdf.sha256, pdf.uploadedAt, pdf.uploadedBy],
    );
    return toDocument(rows[0]).pdf;
  }

  async deleteDocument(serviceIdentifier: string, q: Queryable): Promise<ShasDeleteResult> {
    const { rows } = await q.query<DocumentRow>(
      `SELECT ${DOCUMENT_COLUMNS} FROM shas_documents d WHERE d.service_identifier = $1 FOR UPDATE`,
      [serviceIdentifier],
    );
    const row = rows[0];
    if (!row) return { status: 'not_found' };
    if (row.poCount > 0) return { status: 'in_use', poCount: row.poCount };
    // A mapping import committed after the count makes ON DELETE RESTRICT refuse this (SQLSTATE 23001); the caller
    // answers 409 IN_USE.
    await q.query('DELETE FROM shas_documents WHERE service_identifier = $1', [serviceIdentifier]);
    return { status: 'deleted', storeKey: row.storeKey };
  }
}

function toDocument(row: DocumentRow): ShasDocument {
  return {
    serviceIdentifier: row.serviceIdentifier,
    fileName: row.fileName,
    poCount: row.poCount,
    pdf:
      row.storeKey === null
        ? null
        : {
            storeKey: row.storeKey,
            sizeBytes: row.sizeBytes!,
            sha256: row.sha256!,
            uploadedAt: row.uploadedAt!,
            uploadedBy: row.uploadedBy!,
          },
  };
}
