import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as api from '../api/endpoints';
import { ApiError } from '../api/client';
import type { AdminShasDocument, ShasImportReport } from '../api/types';
import { ToastProvider } from '../common/toast';
import { Shas } from './Shas';

vi.mock('../api/endpoints');

const USA: AdminShasDocument = {
  serviceIdentifier: '600000',
  fileName: 'SHAS - 600000 - U.S.A.pdf',
  poCount: 2,
  hasPdf: true,
  sizeBytes: 1_258_291,
  sha256: 'ab'.repeat(32),
  uploadedAt: '2026-12-01T09:00:00+07:00',
  uploadedBy: 'admin:qip.digital',
};
const MEXICO: AdminShasDocument = {
  serviceIdentifier: '652014',
  fileName: 'SHAS - 652014 - ADIDAS INDUSTRIAL, S.A. DE C.V..pdf',
  poCount: 0,
  hasPdf: false,
  sizeBytes: null,
  sha256: null,
  uploadedAt: null,
  uploadedBy: null,
};
const REPORT: ShasImportReport = {
  dryRun: true,
  counts: {
    read: 5604,
    skipped: 64,
    noShas: 11,
    added: 5529,
    changed: 0,
    removed: 3,
    unchanged: 0,
    documentsAdded: 141,
    documentsRenamed: 0,
  },
  errors: [],
};

const mount = () =>
  render(
    <ToastProvider>
      <Shas />
    </ToastProvider>,
  );
const pdf = (name: string, bytes = 10) =>
  new File(['%PDF-'.padEnd(bytes, 'x')], name, { type: 'application/pdf' });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listShas).mockResolvedValue({
    items: [USA, MEXICO],
    totals: { pos: 5529, documents: 141, withPdf: 1 },
  });
  vi.mocked(api.shasFileUrl).mockImplementation((id) => `/v1/admin/shas/${id}/file`);
});

describe('A8 SHAS (doc 05 §20.7, ADR-028)', () => {
  it('shows the summary and each document with its PDF state and actions', async () => {
    mount();
    expect(await screen.findByLabelText('Ringkasan SHAS')).toHaveTextContent(
      '5.529 PO · 141 Service Identifier · 1 PDF tersedia · 140 PDF belum ada',
    );
    const table = screen.getByRole('region', { name: 'Dokumen SHAS' });
    const usa = within(table).getByText('600000').closest('tr')!;
    expect(usa).toHaveTextContent('Ada · 1,2 MB');
    expect(within(usa).getByRole('link', { name: 'Lihat PDF SHAS 600000' })).toHaveAttribute(
      'href',
      '/v1/admin/shas/600000/file',
    );
    expect(within(usa).getByRole('button', { name: 'Ganti PDF SHAS 600000' })).toBeVisible();
    // A document a PO uses cannot be deleted (AC-14.11).
    expect(within(usa).queryByRole('button', { name: /^Hapus/ })).toBeNull();

    const mexico = within(table).getByText('652014').closest('tr')!;
    expect(mexico).toHaveTextContent('Belum ada');
    expect(within(mexico).queryByRole('link')).toBeNull();
    expect(within(mexico).getByRole('button', { name: 'Hapus SHAS 652014' })).toBeVisible();
  });

  it('filters by text and by missing PDF', async () => {
    mount();
    await screen.findByRole('region', { name: 'Dokumen SHAS' });
    fireEvent.change(screen.getByLabelText('Cari Service Identifier / nama file'), {
      target: { value: 'adidas' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'CARI' }));
    await waitFor(() =>
      expect(api.listShas).toHaveBeenLastCalledWith({ q: 'adidas', missing: false }),
    );
    fireEvent.click(screen.getByLabelText('Hanya yang belum ada PDF'));
    await waitFor(() =>
      expect(api.listShas).toHaveBeenLastCalledWith({ q: 'adidas', missing: true }),
    );
  });

  it('imports the mapping: dry run report, then a confirmation naming the removed POs', async () => {
    vi.mocked(api.importShas).mockImplementation((_file, dryRun) =>
      Promise.resolve({ ...REPORT, dryRun }),
    );
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'IMPOR MAPPING' }));
    const dialog = screen.getByRole('dialog', { name: 'Impor mapping SHAS' });
    fireEvent.change(within(dialog).getByLabelText('File'), {
      target: { files: [new File(['x'], 'Mapping_PO_SHAS.csv', { type: 'text/csv' })] },
    });
    const report = await within(dialog).findByRole('region', { name: 'Laporan impor' });
    expect(report).toHaveTextContent('Tanpa SHAS11');
    expect(report).toHaveTextContent('PO baru5.529');
    expect(report).toHaveTextContent('PO dihapus dari mapping3');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Terapkan' }));

    const confirm = await screen.findByRole('alertdialog', { name: 'Terapkan mapping SHAS?' });
    expect(confirm).toHaveTextContent('3 PO dihapus dari mapping');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Terapkan' }));
    await waitFor(() => expect(api.importShas).toHaveBeenLastCalledWith(expect.any(File), false));
    expect(await screen.findByText('Mapping SHAS diterapkan.')).toBeInTheDocument();
  });

  it('keeps Terapkan disabled while the report has errors', async () => {
    vi.mocked(api.importShas).mockResolvedValue({
      ...REPORT,
      errors: [{ row: 4, message: 'File SHAS "a.docx" bukan file .pdf atau TIDAK ADA DI SHAS.' }],
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'IMPOR MAPPING' }));
    const dialog = screen.getByRole('dialog', { name: 'Impor mapping SHAS' });
    fireEvent.change(within(dialog).getByLabelText('File'), {
      target: { files: [new File(['x'], 'm.csv', { type: 'text/csv' })] },
    });
    expect(await within(dialog).findByText(/bukan file \.pdf/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Terapkan' })).toBeDisabled();
  });

  it('matches chosen PDFs, sends 10 per request and shows the result per file', async () => {
    vi.mocked(api.uploadShas).mockImplementation((files) =>
      Promise.resolve({
        results: files.map((f) =>
          f.name.toLowerCase().startsWith('shas - 600000')
            ? { fileName: f.name, serviceIdentifier: '600000', status: 'unchanged' as const }
            : { fileName: f.name, serviceIdentifier: '652014', status: 'uploaded' as const },
        ),
      }),
    );
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'UPLOAD PDF' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload PDF SHAS' });
    await waitFor(() => expect(api.listShas).toHaveBeenCalledTimes(2));
    const many = Array.from({ length: 11 }, (_, i) => pdf(`SHAS - 652014 - copy ${i}.pdf`));
    fireEvent.change(within(dialog).getByLabelText('File PDF (boleh banyak)'), {
      target: {
        files: [
          pdf('shas - 600000 - u.s.a.PDF'),
          ...many,
          pdf('unknown.pdf'),
          pdf('SHAS - 652014 - big.pdf', 20 * 1024 * 1024 + 1),
        ],
      },
    });
    const chosen = within(dialog).getByRole('region', { name: 'File dipilih' });
    expect(within(chosen).getByText('unknown.pdf').closest('tr')).toHaveTextContent('Tidak cocok');
    expect(within(chosen).getByText('SHAS - 652014 - big.pdf').closest('tr')).toHaveTextContent(
      'Lebih dari 20 MB',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'KIRIM (12)' }));
    await waitFor(() => expect(api.uploadShas).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.uploadShas).mock.calls.map(([files]) => files.length)).toEqual([10, 2]);
    expect(await screen.findByText('11 PDF terunggah.')).toBeInTheDocument();
    expect(within(chosen).getByText('shas - 600000 - u.s.a.PDF').closest('tr')).toHaveTextContent(
      'Sama (tidak berubah)',
    );
  });

  it('replaces the PDF of one row for its Service Identifier whatever the file name', async () => {
    vi.mocked(api.uploadShas).mockResolvedValue({
      results: [{ fileName: 'scan.pdf', serviceIdentifier: '600000', status: 'uploaded' }],
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Ganti PDF SHAS 600000' }));
    const dialog = screen.getByRole('dialog', { name: 'PDF SHAS 600000' });
    fireEvent.change(within(dialog).getByLabelText('File PDF'), {
      target: { files: [pdf('scan.pdf')] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'KIRIM (1)' }));
    await waitFor(() => expect(api.uploadShas).toHaveBeenCalledWith([expect.any(File)], '600000'));
  });

  it('deletes an unused document after confirming, and shows the API refusal of a used one', async () => {
    vi.mocked(api.deleteShas)
      .mockRejectedValueOnce(
        new ApiError({ status: 409, code: 'IN_USE', detail: 'SHAS 652014 dipakai oleh 1 PO.' }),
      )
      .mockResolvedValueOnce({ deleted: true });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus SHAS 652014' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Hapus SHAS' });
    expect(confirm).toHaveTextContent('Hapus SHAS 652014? File PDF ikut dihapus.');
    fireEvent.click(within(confirm).getByRole('button', { name: 'HAPUS' }));
    expect(await within(confirm).findByText('SHAS 652014 dipakai oleh 1 PO.')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'HAPUS' }));
    expect(await screen.findByText('Dihapus.')).toBeInTheDocument();
    expect(api.deleteShas).toHaveBeenLastCalledWith('652014');
  });

  it('finds mapped POs by number', async () => {
    vi.mocked(api.findShasPos).mockResolvedValue({
      items: [
        {
          po: '4502535275-1',
          serviceIdentifier: 'IT33',
          fileName: 'SHAS - IT33 - X.pdf',
          hasPdf: false,
        },
      ],
    });
    mount();
    await screen.findByRole('region', { name: 'Dokumen SHAS' });
    fireEvent.change(screen.getByLabelText('Nomor PO'), { target: { value: '4502535275' } });
    fireEvent.click(screen.getByRole('button', { name: 'CARI PO' }));
    const table = await screen.findByRole('region', { name: 'PO dengan SHAS' });
    expect(table).toHaveTextContent('4502535275-1');
    expect(table).toHaveTextContent('Belum ada');
    expect(api.findShasPos).toHaveBeenCalledWith('4502535275');
  });
});
