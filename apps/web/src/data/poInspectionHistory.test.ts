import { expect, it } from 'vitest';
import { createDb } from '../db/schema';
import { balanceChecking, loadPoInspectionHistory } from './poInspectionHistory';

const PO = '0903359388';
const prior = { submissionUuid: 'prior', sealedAt: '2026-11-29T02:00:00Z', qtyInspection: 120 };
const queued = { submissionUuid: 'queued', sealedAt: '2026-11-30T02:00:00Z' };
const current = { submissionUuid: 'current', sealedAt: '2026-12-01T02:00:00Z', qtyInspection: 40 };
const later = { submissionUuid: 'later', sealedAt: '2026-12-01T03:00:00Z', qtyInspection: 1 };

it('uses the prior quantities for an export and counts each submission once', () => {
  const pending = {
    ...queued,
    po: PO,
    state: 'waiting' as const,
    payloadJson: JSON.stringify({ counts: { rework: 5, bGrade: 2, noDefect: 13 } }),
  };
  const outbox = [
    pending,
    { ...pending, ...prior, state: 'sent' as const },
    { ...pending, submissionUuid: 'refused', state: 'failed' as const },
    { ...pending, submissionUuid: 'other-po', po: 'OTHER' },
  ];
  const history = [prior, current, later];
  expect(balanceChecking(PO, 1000, history, outbox, {}, current)).toBe(860);
  expect(balanceChecking(PO, 1000, history, outbox, {})).toBe(819);
  expect(balanceChecking(PO, 1000, [{ ...prior, qtyInspection: 0 }], outbox, {})).toBe(980);
});

it('uses the last synced inspection history when a refresh fails', async () => {
  const db = createDb(`history-${crypto.randomUUID()}`);
  try {
    await loadPoInspectionHistory(db, PO, () => Promise.resolve([prior]));
    const unavailable = () => Promise.reject(new Error('offline'));
    await expect(loadPoInspectionHistory(db, PO, unavailable)).resolves.toEqual([prior]);
    await expect(loadPoInspectionHistory(db, 'OTHER')).resolves.toEqual([]);
  } finally {
    await db.delete();
  }
});
