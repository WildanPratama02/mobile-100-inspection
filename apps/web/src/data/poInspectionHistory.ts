import { useEffect, useState } from 'react';
import type { PoInspection, SubmissionRequest } from '@m100/shared';
import type { CorrectionRow, M100Db, OutboxRow } from '../db/schema';
import type { PoSource } from './sources';

interface CachedHistory {
  requestedAt: number;
  items: PoInspection[];
}

export async function loadPoInspectionHistory(
  db: M100Db,
  po: string,
  fetchHistory?: PoSource['inspectionHistory'],
): Promise<PoInspection[]> {
  const key = `po-inspections:${po}`;
  const cached = async () => (await db.meta.get(key))?.value as CachedHistory | undefined;
  if (fetchHistory) {
    const requestedAt = Date.now();
    try {
      const items = await fetchHistory(po);
      return await db.transaction('rw', db.meta, async () => {
        const previous = await cached();
        if (previous && previous.requestedAt > requestedAt) return previous.items;
        await db.meta.put({ key, value: { requestedAt, items } satisfies CachedHistory });
        return items;
      });
    } catch {
      // Use previously received quantities when the tablet cannot reach the server.
    }
  }
  return (await cached())?.items ?? [];
}

export function usePoInspectionHistory(
  db: M100Db,
  po: string | undefined,
  fetchHistory: PoSource['inspectionHistory'],
  online: boolean,
  revisionKey: string,
): readonly PoInspection[] {
  const [snapshot, setSnapshot] = useState<{ po: string; items: PoInspection[] }>();
  useEffect(() => {
    if (!po) return;
    let current = true;
    const load = (fetcher?: PoSource['inspectionHistory']) =>
      loadPoInspectionHistory(db, po, fetcher).then((items) => {
        if (current) setSnapshot({ po, items });
      });
    void load()
      .then(() => (current && online ? load(fetchHistory) : undefined))
      .catch(console.error);
    return () => {
      current = false;
    };
  }, [db, po, fetchHistory, online, revisionKey]);

  return snapshot && snapshot.po === po ? snapshot.items : [];
}

type InspectionIdentity = Pick<PoInspection, 'submissionUuid' | 'sealedAt'>;
type PendingInspection = Pick<
  OutboxRow,
  'submissionUuid' | 'sealedAt' | 'state' | 'po' | 'payloadJson'
>;

function precedes(candidate: InspectionIdentity, current: InspectionIdentity): boolean {
  const time = Date.parse(candidate.sealedAt) - Date.parse(current.sealedAt);
  return time < 0 || (time === 0 && candidate.submissionUuid < current.submissionUuid);
}

/** The remaining PO quantity before a report's own submission, or for a new inspection. */
export function balanceChecking(
  po: string,
  orderQty: number,
  history: readonly PoInspection[],
  outbox: readonly PendingInspection[],
  corrections: Readonly<Record<string, CorrectionRow>>,
  before?: InspectionIdentity,
): number {
  const inspections = new Map(history.map((entry) => [entry.submissionUuid, entry]));
  for (const item of outbox) {
    if (item.state === 'failed' || inspections.has(item.submissionUuid)) continue;
    const corrected = corrections[item.submissionUuid]?.submission;
    if ((corrected?.po ?? item.po) !== po) continue;
    const counts = corrected?.counts ?? queuedCounts(item);
    if (!counts) continue;
    const qtyInspection =
      counts.qtyInspection ?? (counts.noDefect ?? 0) + counts.rework + counts.bGrade;
    inspections.set(item.submissionUuid, {
      submissionUuid: item.submissionUuid,
      sealedAt: item.sealedAt,
      qtyInspection,
    });
  }

  let balance = orderQty;
  for (const entry of inspections.values()) {
    if (!before || (entry.submissionUuid !== before.submissionUuid && precedes(entry, before))) {
      balance -= entry.qtyInspection;
    }
  }
  return balance;
}

function queuedCounts(item: PendingInspection): SubmissionRequest['counts'] | undefined {
  try {
    return (JSON.parse(item.payloadJson) as SubmissionRequest | null)?.counts;
  } catch {
    return undefined;
  }
}
