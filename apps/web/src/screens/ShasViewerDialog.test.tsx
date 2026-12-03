import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Po } from '@m100/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../app/toast';
import { ALL_PO_MASTER } from '../data/fixtures/pos';
import { createDb, type Auth, type M100Db } from '../db/schema';
import type { OpenPdf, PdfDocument } from '../shas/pdfRenderer';
import type { ShasChecker } from '../shas/shasChecker';
import { ShasContext } from '../shas/useShas';
import { AppStoreContext, createAppStore, type AppStore } from '../state/store';
import { HomeScreen } from './HomeScreen';
import { ShasViewerDialog } from './ShasViewerDialog';

const AUTH: Auth = {
  username: 'ANDI CONTOH',
  level: 'PSI lv.1',
  factory: 'F 3',
  cell: 'F3-10',
  token: 'token',
  tokenExpiresAt: null,
};
const PO: Po = ALL_PO_MASTER.find((p) => p.po === '0903359388')!;
const USA = 'SHAS - 600000 - U.S.A.pdf';
const NOW = '2026-12-01T03:00:00.000Z';

let db: M100Db;
let store: AppStore;
let rendered: Array<{ page: number; zoom: number }>;
let destroyed: number;

/** pdf.js is covered by the Playwright test (e2e/shas.spec.ts); jsdom has no canvas. */
const fakePdf =
  (pages: number): OpenPdf =>
  () =>
    Promise.resolve<PdfDocument>({
      pages,
      render: (page, _canvas, _width, zoom) => {
        rendered.push({ page, zoom });
        return Promise.resolve();
      },
      destroy: () => {
        destroyed += 1;
      },
    });

async function storeShas(po: string) {
  await db.shasFiles.put({
    serviceIdentifier: '600000',
    sha256: 'v1',
    sizeBytes: 2,
    fileName: USA,
    blob: new Blob(['%PDF'], { type: 'application/pdf' }),
    fetchedAt: NOW,
  });
  await db.shasLinks.put({
    po,
    none: false,
    serviceIdentifier: '600000',
    fileName: USA,
    sha256: 'v1',
    checkedAt: NOW,
  });
}

beforeEach(async () => {
  db = createDb(`shas-viewer-${crypto.randomUUID()}`);
  store = createAppStore(db);
  await store.getState().hydrate();
  await store.getState().login(AUTH);
  await store.getState().addPo(PO, null);
  rendered = [];
  destroyed = 0;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await db.delete();
});

function renderWith(node: React.ReactNode, checker: ShasChecker | null = null) {
  return render(
    <AppStoreContext.Provider value={store}>
      <ShasContext.Provider value={{ checker, version: 0 }}>
        <ToastProvider>{node}</ToastProvider>
      </ShasContext.Provider>
    </AppStoreContext.Provider>,
  );
}

const shasButton = () => screen.getByRole('button', { name: 'LIHAT SHAS' });

describe('LIHAT SHAS on Home (doc 05 §8.1, FR-18)', () => {
  it('opens a downloaded SHAS, also offline (AC-18.2)', async () => {
    await storeShas(PO.po);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderWith(<HomeScreen auth={AUTH} />);
    await waitFor(() => expect(shasButton()).toBeEnabled());
    expect(screen.queryByText(/SHAS belum/)).toBeNull();
  });

  it('is disabled with its reason for a PO without SHAS (AC-18.3)', async () => {
    await db.shasLinks.put({ po: PO.po, none: true, checkedAt: NOW });
    renderWith(<HomeScreen auth={AUTH} />);
    expect(await screen.findByText('SHAS belum tersedia untuk PO ini.')).toBeInTheDocument();
    expect(shasButton()).toBeDisabled();
    expect(shasButton()).toHaveAccessibleDescription('SHAS belum tersedia untuk PO ini.');
  });

  it('is disabled offline for a SHAS not downloaded yet, and enabled online (AC-18.3)', () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderWith(<HomeScreen auth={AUTH} />);
    expect(shasButton()).toBeDisabled();
    expect(screen.getByText('SHAS belum diunduh. Sambungkan Wi-Fi.')).toBeInTheDocument();
    onLine.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(shasButton()).toBeEnabled();
  });

  it('is not shown without a selected PO', async () => {
    await act(async () => {
      await store.getState().setView({ selectedPo: null });
    });
    renderWith(<HomeScreen auth={AUTH} />);
    expect(screen.queryByRole('button', { name: 'LIHAT SHAS' })).toBeNull();
  });
});

describe('S10 SHAS viewer (doc 05 §14a)', () => {
  it('shows the stored PDF with page and zoom buttons, records nothing and closes (AC-18.5)', async () => {
    await storeShas(PO.po);
    const events = await db.events.count();
    const onClose = vi.fn();
    renderWith(<ShasViewerDialog po={PO.po} onClose={onClose} openPdf={fakePdf(3)} />);
    const dialog = await screen.findByRole('dialog', { name: 'SHAS' });
    expect(await within(dialog).findByText('Halaman 1 dari 3')).toBeInTheDocument();
    expect(within(dialog).getByText(USA)).toBeInTheDocument();
    expect(within(dialog).getByText('600000')).toBeInTheDocument();

    const button = (name: string) => within(dialog).getByRole('button', { name });
    expect(button('SEBELUMNYA')).toBeDisabled();
    expect(button('PERKECIL')).toBeDisabled();
    fireEvent.click(button('BERIKUTNYA'));
    fireEvent.click(button('BERIKUTNYA'));
    expect(within(dialog).getByText('Halaman 3 dari 3')).toBeInTheDocument();
    expect(button('BERIKUTNYA')).toBeDisabled();
    for (let i = 0; i < 3; i += 1) fireEvent.click(button('PERBESAR'));
    expect(within(dialog).getByText('300%')).toBeInTheDocument();
    expect(button('PERBESAR')).toBeDisabled();
    await waitFor(() => expect(rendered.at(-1)).toEqual({ page: 3, zoom: 3 }));

    fireEvent.click(button('Tutup'));
    expect(onClose).toHaveBeenCalled();
    expect(await db.events.count()).toBe(events);
  });

  it('asks for a SHAS not downloaded yet, then shows it', async () => {
    const checkPo = vi.fn((po: string) => storeShas(po));
    const checker: ShasChecker = { check: () => Promise.resolve(), checkPo };
    renderWith(
      <ShasViewerDialog po={PO.po} onClose={() => undefined} openPdf={fakePdf(1)} />,
      checker,
    );
    expect(screen.getByText('Memuat SHAS…')).toBeInTheDocument();
    expect(await screen.findByText('Halaman 1 dari 1')).toBeInTheDocument();
    expect(checkPo).toHaveBeenCalledWith(PO.po);
  });

  it('offers COBA LAGI when the download fails', async () => {
    let fail = true;
    const checker: ShasChecker = {
      check: () => Promise.resolve(),
      checkPo: (po) => (fail ? Promise.reject(new Error('offline')) : storeShas(po)),
    };
    renderWith(
      <ShasViewerDialog po={PO.po} onClose={() => undefined} openPdf={fakePdf(2)} />,
      checker,
    );
    expect(
      await screen.findByText('SHAS gagal dimuat. Periksa Wi-Fi, lalu coba lagi.'),
    ).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'COBA LAGI' }));
    expect(await screen.findByText('Halaman 1 dari 2')).toBeInTheDocument();
  });

  it('says so when the PO has no SHAS, or the stored PDF cannot be read', async () => {
    const checker: ShasChecker = {
      check: () => Promise.resolve(),
      checkPo: async (po) => {
        await db.shasLinks.put({ po, none: true, checkedAt: NOW });
      },
    };
    const { unmount } = renderWith(
      <ShasViewerDialog po={PO.po} onClose={() => undefined} openPdf={fakePdf(1)} />,
      checker,
    );
    expect(await screen.findByText('SHAS belum tersedia untuk PO ini.')).toBeInTheDocument();
    unmount();

    await storeShas(PO.po);
    renderWith(
      <ShasViewerDialog
        po={PO.po}
        onClose={() => undefined}
        openPdf={() => Promise.reject(new Error('Invalid PDF structure'))}
      />,
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(
      await screen.findByText('File SHAS tidak bisa dibuka. Hubungi admin.'),
    ).toBeInTheDocument();
  });

  it('releases the PDF when it closes', async () => {
    await storeShas(PO.po);
    const { unmount } = renderWith(
      <ShasViewerDialog po={PO.po} onClose={() => undefined} openPdf={fakePdf(1)} />,
    );
    await screen.findByText('Halaman 1 dari 1');
    unmount();
    expect(destroyed).toBe(1);
  });
});
