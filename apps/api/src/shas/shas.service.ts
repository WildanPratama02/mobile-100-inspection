/**
 * The SHAS of a PO (ADR-028): the tablet's two reads (doc 04 §3.5) and the admin's import, upload, list, lookup, view
 * and delete (doc 04 §8.3, doc 02 §5.2). No change here bumps `master_version`; every admin change writes one
 * `audit_log` row in the transaction of the change.
 */
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { toWibIso } from '@m100/shared';
import { z } from 'zod';
import type { AdminPrincipal } from '../auth/auth.decorator';
import { Database, isDbUnavailable, type Queryable } from '../db/database';
import { ApiProblem, type ProblemError } from '../errors/problem';
import { validationFailed } from '../errors/validation';
import { SourceError, tableFromUpload } from '../import/sources';
import { ReadinessService, RETRY_MS } from '../master-data/readiness.service';
import { PHOTO_STORE, type PhotoStore, PhotoNotFound } from '../photos/photo-store';
import type { Upload } from '../admin/upload';
import {
  AUDIT_LOG_REPOSITORY,
  type Actor,
  type AuditLogRepository,
} from '../repositories/audit-log.repository';
import {
  SHAS_REPOSITORY,
  type ShasDocument,
  type ShasMappingDiff,
  type ShasRepository,
} from '../repositories/shas.repository';
import {
  isServiceIdentifier,
  parseShasImport,
  SHAS_IMPORT_COLUMNS,
  SHAS_IMPORT_SHEET,
  type ShasImportError,
} from './parse-shas-import';
import type { ShasUpload } from './shas-upload';

/** `ShasInfo` of `04-openapi.yaml`. */
export interface ShasInfo {
  po: string;
  serviceIdentifier: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  uploadedAt: string;
}

/** `ShasImportReport` of `04-openapi.yaml`. */
export interface ShasImportReport {
  dryRun: boolean;
  counts: { read: number; skipped: number; noShas: number } & ShasMappingDiff;
  errors: ShasImportError[];
}

/** `ShasUploadResult` of `04-openapi.yaml`. */
export interface ShasUploadResult {
  fileName: string;
  serviceIdentifier?: string;
  status: 'uploaded' | 'unchanged' | 'error';
  code?: 'NOT_PDF' | 'TOO_LARGE' | 'NO_MATCH';
  detail?: string;
}

/** `AdminShasDocument` of `04-openapi.yaml`. */
export interface AdminShasDocument {
  serviceIdentifier: string;
  fileName: string;
  poCount: number;
  hasPdf: boolean;
  sizeBytes: number | null;
  sha256: string | null;
  uploadedAt: string | null;
  uploadedBy: string | null;
}

export interface AdminShasList {
  items: AdminShasDocument[];
  totals: { pos: number; documents: number; withPdf: number };
}

export interface ShasPdfStream {
  fileName: string;
  sha256: string;
  sizeBytes: number;
  stream: Readable;
}

const PDF_MAGIC = Buffer.from('%PDF-', 'latin1');
/** `SHAS - <Service Identifier> - <anything>.pdf`, the naming of QIP's files (ADR-028 decision 3). */
const SHAS_FILE_NAME = /^SHAS - (\S+) - .*\.pdf$/i;
export const SHAS_POS_LIMIT = 50;

const SHAS_NOT_FOUND = () => new ApiProblem('SHAS_NOT_FOUND');
const RESTRICT_VIOLATION = '23001';

const listQuery = z.strictObject({
  q: z.string().max(100).optional(),
  missing: z.enum(['true', 'false']).optional(),
});
const posQuery = z.strictObject({
  q: z
    .string()
    .trim()
    .refine((s) => [...s].length >= 3, { message: 'At least 3 characters' })
    .refine((s) => [...s].length <= 40, { message: 'At most 40 characters' }),
});

@Injectable()
export class ShasService {
  private readonly logger = new Logger('Shas');

  constructor(
    @Inject(SHAS_REPOSITORY) private readonly shas: ShasRepository,
    @Inject(AUDIT_LOG_REPOSITORY) private readonly audit: AuditLogRepository,
    @Inject(PHOTO_STORE) private readonly store: PhotoStore,
    @Inject(Database) private readonly db: Database,
    @Inject(ReadinessService) private readonly readiness: ReadinessService,
  ) {}

  // Tablet (doc 04 §3.5)

  async ofPo(po: string): Promise<ShasInfo> {
    const found = await this.read(() => this.shas.findForPo(po));
    if (!found) throw SHAS_NOT_FOUND();
    return {
      po: found.po,
      serviceIdentifier: found.serviceIdentifier,
      fileName: found.fileName,
      sha256: found.sha256,
      sizeBytes: found.sizeBytes,
      uploadedAt: toWibIso(found.uploadedAt),
    };
  }

  /** The stored PDF, or only its SHA-256 when the tablet holds it already (`304`). */
  async pdf(
    serviceIdentifier: string,
    ifNoneMatch?: string,
  ): Promise<ShasPdfStream | 'not-modified'> {
    const document = await this.read(() => this.shas.findDocument(serviceIdentifier));
    if (!document?.pdf) throw SHAS_NOT_FOUND();
    if (etagMatches(ifNoneMatch, document.pdf.sha256)) return 'not-modified';
    return {
      fileName: document.fileName,
      sha256: document.pdf.sha256,
      sizeBytes: document.pdf.sizeBytes,
      stream: await this.open(document, SHAS_NOT_FOUND),
    };
  }

  // Admin (doc 04 §8.3)

  async list(query: unknown): Promise<AdminShasList> {
    const parsed = listQuery.safeParse(query);
    if (!parsed.success) throw validationFailed(parsed.error, query);
    const filter = { search: parsed.data.q, missingPdf: parsed.data.missing === 'true' };
    const [documents, totals] = await this.read(() =>
      Promise.all([this.shas.listDocuments(filter), this.shas.totals()]),
    );
    return { items: documents.map(toAdminDocument), totals };
  }

  async findPos(query: unknown) {
    const parsed = posQuery.safeParse(query);
    if (!parsed.success) throw validationFailed(parsed.error, query);
    return { items: await this.read(() => this.shas.findPos(parsed.data.q, SHAS_POS_LIMIT)) };
  }

  async importMapping(
    admin: AdminPrincipal,
    upload: Upload,
    dryRun: boolean,
  ): Promise<ShasImportReport> {
    let table;
    try {
      table = await tableFromUpload(
        upload.bytes,
        upload.name,
        SHAS_IMPORT_SHEET,
        SHAS_IMPORT_COLUMNS,
      );
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      throw importInvalid([{ path: 'file', code: 'FILE_INVALID', message: error.message }]);
    }
    const parsed = parseShasImport(table);
    // Applying an empty list would remove every SHAS of every PO; refused, also as a dry run (decided 1 Dec 2026).
    if (parsed.read === 0) {
      throw importInvalid([
        { path: 'file', code: 'FILE_EMPTY', message: 'File tidak berisi baris data.' },
      ]);
    }
    if (parsed.errors.length > 0 && !dryRun) {
      throw importInvalid(
        parsed.errors.map((e) => ({
          path: `baris ${e.row}`,
          code: 'ROW_INVALID',
          message: e.message,
        })),
      );
    }
    const counts = { read: parsed.read, skipped: parsed.skipped, noShas: parsed.noShas };
    if (dryRun) {
      const diff = await this.read(() => this.shas.diffMapping(parsed.rows));
      return { dryRun, counts: { ...counts, ...diff }, errors: parsed.errors };
    }
    const diff = await this.write((tx) =>
      this.shas.replaceMapping(parsed.rows, tx).then(async (diff) => {
        if (changes(diff)) {
          await this.audit.append(
            {
              actor: actorOf(admin),
              action: 'shas.import',
              entity: 'po_shas_map',
              entityId: null,
              details: { file: upload.name, ...counts, ...diff },
            },
            tx,
          );
        }
        return diff;
      }),
    );
    return { dryRun, counts: { ...counts, ...diff }, errors: [] };
  }

  async uploadFiles(admin: AdminPrincipal, upload: ShasUpload): Promise<ShasUploadResult[]> {
    if (upload.serviceIdentifier !== undefined && upload.files.length !== 1) {
      throw new ApiProblem('VALIDATION_FAILED', {
        detail: 'Data tidak lengkap: serviceIdentifier',
        errors: [
          {
            path: 'serviceIdentifier',
            code: 'INVALID',
            message: 'serviceIdentifier hanya boleh dengan satu file.',
          },
        ],
      });
    }
    const results: ShasUploadResult[] = [];
    for (const file of upload.files) {
      results.push(await this.uploadOne(admin, file.name, file, upload.serviceIdentifier));
    }
    return results;
  }

  async adminPdf(serviceIdentifier: string): Promise<ShasPdfStream> {
    const notFound = () => new ApiProblem('NOT_FOUND', { detail: 'PDF SHAS tidak ditemukan.' });
    const document = await this.read(() => this.shas.findDocument(serviceIdentifier));
    if (!document?.pdf) throw notFound();
    return {
      fileName: document.fileName,
      sha256: document.pdf.sha256,
      sizeBytes: document.pdf.sizeBytes,
      stream: await this.open(document, notFound),
    };
  }

  async remove(admin: AdminPrincipal, serviceIdentifier: string): Promise<{ deleted: true }> {
    const inUse = (count?: number) =>
      new ApiProblem('IN_USE', {
        detail:
          count === undefined
            ? `SHAS ${serviceIdentifier} dipakai oleh PO.`
            : `SHAS ${serviceIdentifier} dipakai oleh ${count} PO.`,
      });
    let result;
    try {
      result = await this.write(async (tx) => {
        const before = await this.shas.findDocument(serviceIdentifier, tx);
        const outcome = await this.shas.deleteDocument(serviceIdentifier, tx);
        if (outcome.status === 'deleted') {
          await this.audit.append(
            {
              actor: actorOf(admin),
              action: 'shas.delete',
              entity: 'shas_documents',
              entityId: serviceIdentifier,
              details: {
                fileName: before?.fileName,
                sha256: before?.pdf?.sha256 ?? null,
                storeKey: outcome.storeKey,
              },
            },
            tx,
          );
        }
        return outcome;
      });
    } catch (error) {
      if ((error as { code?: string }).code === RESTRICT_VIOLATION) throw inUse();
      throw error;
    }
    if (result.status === 'not_found') {
      throw new ApiProblem('NOT_FOUND', { detail: 'SHAS tidak ditemukan.' });
    }
    if (result.status === 'in_use') throw inUse(result.poCount);
    if (result.storeKey) await this.dropObject(result.storeKey);
    return { deleted: true };
  }

  /** Doc 02 §5.2: match, check, put the object, point the row to it, then drop the previous object. */
  private async uploadOne(
    admin: AdminPrincipal,
    fileName: string,
    file: { bytes: Buffer; tooLarge: boolean },
    forced?: string,
  ): Promise<ShasUploadResult> {
    const error = (code: ShasUploadResult['code'], detail: string): ShasUploadResult => ({
      fileName,
      status: 'error',
      code,
      detail,
    });
    if (file.tooLarge) return error('TOO_LARGE', 'File lebih dari 20 MB.');
    if (file.bytes.length === 0 || !file.bytes.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      return error('NOT_PDF', 'File bukan PDF.');
    }
    const document = await this.read(() => this.match(fileName, forced));
    if (!document) {
      return error('NO_MATCH', 'File tidak cocok dengan Service Identifier di mapping.');
    }
    const { serviceIdentifier } = document;
    const sha256 = createHash('sha256').update(file.bytes).digest('hex');
    if (document.pdf?.sha256 === sha256) {
      return { fileName, serviceIdentifier, status: 'unchanged' };
    }
    const storeKey = `shas/${serviceIdentifier}/${sha256}.pdf`;
    try {
      await this.store.put(storeKey, file.bytes, sha256);
    } catch (cause) {
      this.readiness.reportFailure('PHOTO_STORE', cause);
      throw new ApiProblem('PHOTO_STORE_UNAVAILABLE', { retryAfter: RETRY_MS / 1000 });
    }
    const previous = await this.write(async (tx) => {
      const previous = await this.shas.setPdf(
        serviceIdentifier,
        {
          storeKey,
          sizeBytes: file.bytes.length,
          sha256,
          uploadedAt: new Date(),
          uploadedBy: actorOf(admin),
        },
        tx,
      );
      if (previous === undefined) return undefined;
      await this.audit.append(
        {
          actor: actorOf(admin),
          action: 'shas.upload',
          entity: 'shas_documents',
          entityId: serviceIdentifier,
          details: {
            fileName,
            sizeBytes: file.bytes.length,
            sha256,
            previousSha256: previous?.sha256 ?? null,
          },
        },
        tx,
      );
      return previous;
    });
    if (previous === undefined) {
      // Deleted by another admin between the match and the write; the object just put is dropped.
      await this.dropObject(storeKey);
      return error('NO_MATCH', 'File tidak cocok dengan Service Identifier di mapping.');
    }
    if (previous && previous.storeKey !== storeKey) await this.dropObject(previous.storeKey);
    return { fileName, serviceIdentifier, status: 'uploaded' };
  }

  /** The named document, else the one whose file name is `fileName`, else the one its name pattern names. */
  private async match(fileName: string, forced?: string): Promise<ShasDocument | null> {
    if (forced !== undefined) {
      return isServiceIdentifier(forced) ? this.shas.findDocument(forced) : null;
    }
    const byName = await this.shas.findByFileName(fileName);
    if (byName) return this.shas.findDocument(byName);
    const id = SHAS_FILE_NAME.exec(fileName)?.[1];
    return id && isServiceIdentifier(id) ? this.shas.findDocument(id) : null;
  }

  private async open(document: ShasDocument, notFound: () => ApiProblem): Promise<Readable> {
    try {
      return await this.store.get(document.pdf!.storeKey);
    } catch (error) {
      if (error instanceof PhotoNotFound) {
        this.logger.error(
          `SHAS ${document.serviceIdentifier} has a row but no object (${document.pdf!.storeKey})`,
        );
        throw notFound();
      }
      this.readiness.reportFailure('PHOTO_STORE', error);
      throw new ApiProblem('PHOTO_STORE_UNAVAILABLE', { retryAfter: RETRY_MS / 1000 });
    }
  }

  /** An object no row points to any more; a failure leaves it behind and is logged, never answered. */
  private async dropObject(key: string): Promise<void> {
    try {
      await this.store.delete(key);
    } catch (error) {
      this.logger.warn(`Could not delete ${key}: ${(error as Error).message}`);
    }
  }

  private async read<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw this.dbProblem(error);
    }
  }

  private async write<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(fn);
    } catch (error) {
      throw this.dbProblem(error);
    }
  }

  /** A database that cannot be reached flips the `DB` check and answers `503` (doc 03 §5.7). */
  private dbProblem(error: unknown): unknown {
    if (error instanceof ApiProblem || !isDbUnavailable(error)) return error;
    this.readiness.reportFailure('DB', error);
    return new ApiProblem('DB_UNAVAILABLE', { retryAfter: RETRY_MS / 1000 });
  }
}

function actorOf(admin: AdminPrincipal): Actor {
  return `admin:${admin.username}`;
}

function changes(diff: ShasMappingDiff): boolean {
  return diff.added + diff.changed + diff.removed + diff.documentsAdded + diff.documentsRenamed > 0;
}

function importInvalid(errors: ProblemError[]): ApiProblem {
  return new ApiProblem('IMPORT_INVALID', {
    detail: `Impor ditolak: ${errors.length} masalah. Tidak ada data yang diubah.`,
    errors,
  });
}

/** `If-None-Match` lists ETags, weak or strong; `*` matches any stored PDF. */
function etagMatches(header: string | undefined, sha256: string): boolean {
  if (!header) return false;
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === `"${sha256}"`);
}

function toAdminDocument(document: ShasDocument): AdminShasDocument {
  return {
    serviceIdentifier: document.serviceIdentifier,
    fileName: document.fileName,
    poCount: document.poCount,
    hasPdf: document.pdf !== null,
    sizeBytes: document.pdf?.sizeBytes ?? null,
    sha256: document.pdf?.sha256 ?? null,
    uploadedAt: document.pdf ? toWibIso(document.pdf.uploadedAt) : null,
    uploadedBy: document.pdf?.uploadedBy ?? null,
  };
}
