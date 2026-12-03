/**
 * The tablet's SHAS check (ADR-028, doc 03 §4.12, doc 04 §3.5). For each PO in the logged-in PSI's list it asks
 * `GET /pos/{po}/shas` and stores the answer in `shasLinks`; a PDF whose SHA-256 the tablet does not hold is fetched
 * with `GET /shas/{serviceIdentifier}`, checked and stored once per Service Identifier in `shasFiles`. Then PDFs and
 * links no PO in any PO list on the tablet uses are removed (AC-18.6). One request at a time; a failed request ends
 * the check and leaves what is stored, the next check tries again. It never runs in the tap path (NFR-03).
 */
import { apiFetch, apiFetchBlob, type Fetch } from '../api/client';
import { ApiError } from '../data/sources';
import type { M100Db, ShasFileRow, ShasLinkRow } from '../db/schema';

/** `ShasInfo` of `04-openapi.yaml`. */
interface ShasInfo {
  po: string;
  serviceIdentifier: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
}

export interface ShasCheckDeps {
  db: M100Db;
  deviceKey: () => string | null;
  /** The logged-in PSI's token; no check without one. */
  token: () => string | null;
  /** The POs of the logged-in PSI's list (factory and cell of the login). */
  pos: () => readonly string[];
  fetch?: Fetch;
  now?: () => string;
  /** Hex SHA-256 of a blob; `crypto.subtle` by default. */
  sha256?: (blob: Blob) => Promise<string>;
  /** Called after anything stored changed, so the screens can show it. */
  onChange?: () => void;
}

export interface ShasChecker {
  /** One check of every listed PO; a call during a check runs once more after it. Never rejects. */
  check: () => Promise<void>;
  /** One PO now (LIHAT SHAS of a PO not downloaded yet). Rejects when the API cannot be asked. */
  checkPo: (po: string) => Promise<void>;
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The SHAS a PO shows on Home: its stored PDF, known to have none, or not known yet. */
export type ShasOfPo =
  | { state: 'ready'; link: Extract<ShasLinkRow, { none: false }>; file: ShasFileRow }
  | { state: 'none' }
  | { state: 'unknown' };

export async function shasOfPo(db: M100Db, po: string): Promise<ShasOfPo> {
  const link = await db.shasLinks.get(po);
  if (!link) return { state: 'unknown' };
  if (link.none) return { state: 'none' };
  const file = await db.shasFiles.get(link.serviceIdentifier);
  return file && file.sha256 === link.sha256
    ? { state: 'ready', link, file }
    : { state: 'unknown' };
}

export function createShasChecker(deps: ShasCheckDeps): ShasChecker {
  const { db, fetch: fetchImpl } = deps;
  const now = deps.now ?? (() => new Date().toISOString());
  const hash = deps.sha256 ?? sha256Hex;
  let running: Promise<void> | null = null;
  let again = false;

  /** Asks for one PO and stores the answer; true when anything stored changed. */
  async function checkOne(po: string, deviceKey: string, token: string): Promise<boolean> {
    let info: ShasInfo | null;
    try {
      const { body } = await apiFetch(
        { path: `/pos/${encodeURIComponent(po)}/shas`, deviceKey, token },
        fetchImpl,
      );
      info = body as ShasInfo;
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'SHAS_NOT_FOUND')) throw error;
      info = null;
    }
    const before = await db.shasLinks.get(po);
    if (!info) {
      await db.shasLinks.put({ po, none: true, checkedAt: now() });
      return !before?.none;
    }
    let changed = before?.none !== false || before.sha256 !== info.sha256;
    const held = await db.shasFiles.get(info.serviceIdentifier);
    if (held?.sha256 !== info.sha256) {
      const blob = await apiFetchBlob(
        {
          path: `/shas/${encodeURIComponent(info.serviceIdentifier)}`,
          deviceKey,
          token,
          accept: 'application/pdf',
        },
        fetchImpl,
      );
      if ((await hash(blob)) !== info.sha256) {
        throw new Error(`SHAS ${info.serviceIdentifier}: the PDF does not match its SHA-256`);
      }
      const file: ShasFileRow = {
        serviceIdentifier: info.serviceIdentifier,
        sha256: info.sha256,
        sizeBytes: blob.size,
        fileName: info.fileName,
        blob,
        fetchedAt: now(),
      };
      await db.shasFiles.put(file);
      changed = true;
    }
    await db.shasLinks.put({
      po,
      none: false,
      serviceIdentifier: info.serviceIdentifier,
      fileName: info.fileName,
      sha256: info.sha256,
      checkedAt: now(),
    });
    return changed;
  }

  /** Links of POs in no PO list on the tablet, and PDFs no remaining link uses (AC-18.6). */
  async function prune(): Promise<boolean> {
    return db.transaction('rw', db.poList, db.shasLinks, db.shasFiles, async () => {
      const listed = new Set((await db.poList.toArray()).map((p) => p.po));
      const links = await db.shasLinks.toArray();
      const stale = links.filter((l) => !listed.has(l.po)).map((l) => l.po);
      const used = new Set(
        links.flatMap((l) => (listed.has(l.po) && !l.none ? [l.serviceIdentifier] : [])),
      );
      const unused = (await db.shasFiles.toCollection().primaryKeys()).filter(
        (id) => !used.has(id),
      );
      await db.shasLinks.bulkDelete(stale);
      await db.shasFiles.bulkDelete(unused);
      return stale.length + unused.length > 0;
    });
  }

  async function run(pos: readonly string[]): Promise<boolean> {
    const deviceKey = deps.deviceKey();
    const token = deps.token();
    if (!deviceKey || !token) return false;
    let changed = false;
    try {
      for (const po of pos) {
        if (await checkOne(po, deviceKey, token)) changed = true;
      }
    } finally {
      if (await prune()) changed = true;
      if (changed) deps.onChange?.();
    }
    return changed;
  }

  const check = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await run(deps.pos());
        } catch (error) {
          // Offline, a server error or a PDF that did not arrive whole: the next check tries again.
          console.warn('SHAS check stopped', error);
        }
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  };

  return {
    check,
    checkPo: async (po) => {
      await run([po]);
    },
  };
}
