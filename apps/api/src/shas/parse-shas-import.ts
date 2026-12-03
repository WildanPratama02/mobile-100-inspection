/**
 * The SHAS list of the admin import (ADR-028, doc 02 §5.2): columns `PO`, `Service Identifier`, `File SHAS`. Each
 * field is trimmed; the PO stays text (AC-03.5), the file name is NFC so it matches the uploaded file's name. A row
 * equal to an earlier one is skipped. `TIDAK ADA DI SHAS` as the file says the customer has no SHAS: the row is valid,
 * its PO is not mapped (decided 1 Dec 2026). A PO with two Service Identifiers, or a Service Identifier with two file
 * names (the marker counting as one), makes every row involved an error. With any error nothing is applied (AC-14.9).
 */
import { isPhotoKey } from '../photos/photo-store';
import type { ShasMappingRow } from '../repositories/shas.repository';
import { text } from '../import/parse-master';
import { type CellValue, type Table } from '../import/sources';

export const SHAS_IMPORT_SHEET = 'SHAS';
export const SHAS_IMPORT_COLUMNS = ['PO', 'Service Identifier', 'File SHAS'] as const;

/** Doc 02 §3.8; also a safe key segment, since it names the folder of its PDFs in the store (doc 02 §7). */
const SERVICE_IDENTIFIER = /^[A-Za-z0-9._-]{1,40}$/;

/** In `File SHAS`: this customer has no SHAS (ignoring case and surrounding spaces). */
export const NO_SHAS = 'TIDAK ADA DI SHAS';

export function isServiceIdentifier(value: string): boolean {
  return SERVICE_IDENTIFIER.test(value) && isPhotoKey(value);
}

export interface ShasImportError {
  /** Row number in the file (1 is the header). */
  row: number;
  /** Indonesian, shown in the import report as is. */
  message: string;
}

export interface ParsedShasImport {
  /** Rows with a value in any column. */
  read: number;
  /** Rows equal to an earlier row. */
  skipped: number;
  /** POs whose customer has no SHAS (`NO_SHAS`); they are not mapped. */
  noShas: number;
  /** One per mapped PO, without the rows of a conflict; complete only when `errors` is empty. */
  rows: ShasMappingRow[];
  errors: ShasImportError[];
}

const field = (value: CellValue | undefined) => text(value ?? null).trim();

export function parseShasImport(table: Table): ParsedShasImport {
  const errors: ShasImportError[] = [];
  const seen = new Set<string>();
  const valid: (ShasMappingRow & { row: number })[] = [];
  let skipped = 0;

  for (const { line, cells } of table.rows) {
    const po = field(cells.PO);
    const serviceIdentifier = field(cells['Service Identifier']);
    const raw = field(cells['File SHAS']).normalize('NFC');
    const noShas = raw.toUpperCase() === NO_SHAS;
    const fileName = noShas ? NO_SHAS : raw;
    const problems: string[] = [];
    if (po === '') problems.push('Kolom PO kosong.');
    if (serviceIdentifier === '') problems.push('Kolom Service Identifier kosong.');
    else if (!isServiceIdentifier(serviceIdentifier)) {
      problems.push(
        `Service Identifier "${serviceIdentifier}" tidak valid (huruf, angka, titik, garis bawah, tanda hubung; maks. 40).`,
      );
    }
    if (fileName === '') problems.push('Kolom File SHAS kosong.');
    else if (!noShas && !fileName.toLowerCase().endsWith('.pdf')) {
      problems.push(`File SHAS "${fileName}" bukan file .pdf atau ${NO_SHAS}.`);
    }
    if (problems.length > 0) {
      for (const message of problems) errors.push({ row: line, message });
      continue;
    }
    const key = JSON.stringify([po, serviceIdentifier, fileName]);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    valid.push({ row: line, po, serviceIdentifier, fileName });
  }

  conflicts(
    valid,
    (r) => r.po,
    (r) => r.serviceIdentifier,
    (po, rows) => `PO ${po} ada di baris ${rows} dengan Service Identifier berbeda.`,
    errors,
  );
  conflicts(
    valid,
    (r) => r.serviceIdentifier,
    (r) => r.fileName,
    (id, rows) => `Service Identifier ${id} ada di baris ${rows} dengan nama File SHAS berbeda.`,
    errors,
  );

  errors.sort((a, b) => a.row - b.row);
  const failed = new Set(errors.map((e) => e.row));
  const kept = valid.filter((r) => !failed.has(r.row));
  return {
    read: table.rows.length,
    skipped,
    noShas: kept.filter((r) => r.fileName === NO_SHAS).length,
    rows: kept
      .filter((r) => r.fileName !== NO_SHAS)
      .map(({ po, serviceIdentifier, fileName }) => ({ po, serviceIdentifier, fileName })),
    errors,
  };
}

/** Every row of a `key` whose rows disagree on `value` becomes an error. */
function conflicts<R extends { row: number }>(
  rows: readonly R[],
  key: (r: R) => string,
  value: (r: R) => string,
  message: (key: string, rows: string) => string,
  errors: ShasImportError[],
): void {
  const groups = new Map<string, R[]>();
  for (const r of rows) {
    const group = groups.get(key(r));
    if (group) group.push(r);
    else groups.set(key(r), [r]);
  }
  for (const [k, group] of groups) {
    if (new Set(group.map(value)).size < 2) continue;
    const lines = group.map((r) => r.row).join(', ');
    for (const r of group) errors.push({ row: r.row, message: message(k, lines) });
  }
}
