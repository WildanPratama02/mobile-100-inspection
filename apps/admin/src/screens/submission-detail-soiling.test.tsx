import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import * as api from '../api/endpoints';
import type { AdminFinding, AdminSubmissionDetail } from '../api/types';
import { ToastProvider } from '../common/toast';
import { SubmissionDetail } from './SubmissionDetail';

vi.mock('../api/endpoints');

const finding = (soilingAreaId: string | null, soilingAreaName: string | null, qty: number) =>
  ({
    inspectionType: 'REWORK',
    areaId: '300',
    areaName: 'UPPER',
    subAreaId: '340',
    subAreaName: 'UPPER APPEARANCE',
    familyId: '51.4',
    familyName: 'Soiling',
    defectId: '340.01',
    defectName: 'UPPER APPEARANCE : CONTAMINATION (Stains, printing mark)',
    defectDescription: '<2 dots, <2mm',
    classification: 'MINOR',
    qty,
    firstRecordedAt: '2026-11-28T09:00:01.000+07:00',
    soilingAreaId,
    soilingAreaName,
  }) satisfies AdminFinding;

const detail = {
  id: '0f6b6c1e-6a52-4c9f-9a3e-5d7a2b0c41f2',
  displayNo: 'M100-000123',
  sealedAt: '2026-11-28T09:30:00.000+07:00',
  inspectionDate: '2026-11-28',
  username: 'BUDI',
  level: 'PSI lv.2',
  factory: 'F 3',
  cell: 'F3-10',
  po: '0903359388',
  partialText: null,
  qtyInspection: 30,
  qtyDefect: 3,
  qtyAGrade: 27,
  qtyBGrade: 0,
  rft: 0.9,
  defectRate: 0.1,
  photoCount: 0,
  revisionNo: 0,
  receivedAt: '2026-11-28T09:30:02.000+07:00',
  appVersion: '1.0.0',
  article: 'ART-1',
  model: 'MODEL 1',
  destination: 'JAPAN',
  orderQty: 100,
  podd: null,
  crd: null,
  partial: null,
  countingRule: 'ADR-008',
  counts: { rework: 4, bGrade: 0, noDefect: 26, qtyInspection: 30, reworkApproved: 0 },
  photoRule: 'ALL',
  findings: [finding('S05', 'TOE CAP', 2), finding('S06', 'VAMP', 1)],
  top5: [],
  photos: [],
  audit: [],
  latestRevisionNo: 0,
  correctedAt: null,
  correctedBy: null,
  correctionReason: null,
} as unknown as AdminSubmissionDetail;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getSubmission).mockResolvedValue(detail);
  vi.mocked(api.getRevisions).mockResolvedValue({ items: [] });
});

it('shows the soiling area of each finding, one row per defect and soiling area (ADR-027)', async () => {
  render(
    <ToastProvider>
      <SubmissionDetail id={detail.id} />
    </ToastProvider>,
  );
  const table = await screen.findByRole('region', { name: 'Temuan' });
  expect(within(table).getByRole('columnheader', { name: 'Area soiling' })).toBeVisible();
  const rows = within(table).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(2);
  expect(within(rows[0]!).getByText('TOE CAP')).toBeVisible();
  expect(within(rows[1]!).getByText('VAMP')).toBeVisible();
});

it('shows "–" for a finding without soiling area', async () => {
  vi.mocked(api.getSubmission).mockResolvedValue({
    ...detail,
    findings: [finding(null, null, 1)],
  });
  render(
    <ToastProvider>
      <SubmissionDetail id={detail.id} />
    </ToastProvider>,
  );
  const table = await screen.findByRole('region', { name: 'Temuan' });
  expect(within(within(table).getAllByRole('row')[1]!).getByText('–')).toBeVisible();
});
