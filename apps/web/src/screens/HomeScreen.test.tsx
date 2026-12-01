import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  applyEvent,
  defaultMapping,
  findings,
  formatPartial,
  type AreaMapEntry,
  type Classification,
  type Po,
} from '@m100/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../app/toast';
import { ALL_PO_MASTER } from '../data/fixtures/pos';
import { appendEvent, listOutboxPhotos } from '../db/repo';
import { createDb, type Auth, type M100Db, type OutboxRow } from '../db/schema';
import type { OutboxSender } from '../outbox/sender';
import { OutboxSenderContext } from '../outbox/useOutboxSender';
import { exportFile } from '../export/exportFile';
import { sealedExport } from '../export/report';
import { saveFile } from '../export/saveFile';
import { PhotoDecodeError, toJpeg } from '../photos/resize';
import { AppStoreContext, createAppStore, type AppStore, type TapCommand } from '../state/store';
import { HomeScreen, LONG_PRESS_MS } from './HomeScreen';
import { MappingContext } from '../app/mapping';
import { soilingCatalogue } from './catalogue-fixture';

// jsdom has no canvas: the resize itself is covered by the Playwright test (e2e/photos.spec.ts).
vi.mock('../photos/resize', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../photos/resize')>()),
  toJpeg: vi.fn(),
}));
// The files themselves are tested in src/export and e2e/export.spec.ts; here only what Home does with them.
vi.mock('../export/exportFile', () => ({ exportFile: vi.fn() }));
vi.mock('../export/saveFile', () => ({ saveFile: vi.fn() }));

const AUTH: Auth = {
  username: 'DEWI CONTOH',
  level: 'PSI lv.2',
  factory: 'F 3',
  cell: 'F3-10',
  token: null,
  tokenExpiresAt: null,
};
const PO: Po = ALL_PO_MASTER.find((p) => p.po === '0903359388')!;
const CX: Po = ALL_PO_MASTER.find((p) => p.po === 'CX-0902368685')!;

const mapping = defaultMapping();

/** A map entry of the given classification, in the given area, other than the ones in `not`. */
function entry(classification: Classification, areaId: string, not: AreaMapEntry[] = []) {
  const found = mapping.map.find(
    (e) =>
      e.areaId === areaId &&
      mapping.defect(e.defectId)?.classification === classification &&
      !not.some((n) => n.defectId === e.defectId),
  );
  if (!found) throw new Error(`No ${classification} defect in ${areaId}`);
  return found;
}

const nameOf = (e: AreaMapEntry) => mapping.defect(e.defectId)!.name;

let db: M100Db;
let store: AppStore;

beforeEach(async () => {
  db = createDb(`home-${crypto.randomUUID()}`);
  store = createAppStore(db);
  await store.getState().hydrate();
  await store.getState().login(AUTH);
});

afterEach(async () => {
  await db.delete();
});

function renderHome(auth: Auth = AUTH) {
  render(
    <AppStoreContext.Provider value={store}>
      <ToastProvider>
        <HomeScreen auth={auth} />
      </ToastProvider>
    </AppStoreContext.Provider>,
  );
}

async function tap(po: string, ...commands: TapCommand[]) {
  for (const command of commands) {
    await act(async () => {
      if (command.type === 'DEFECT' && store.getState().auth?.level === 'PSI lv.2') {
        await olderDefect(po, command);
        return;
      }
      expect(await store.getState().tap(po, command)).not.toBeNull();
    });
  }
}

/**
 * A PSI lv.2 defect tap as an app version before ADR-029 stored it: any number per inspection, ended with END
 * INSPECTION. Such sessions stay valid and Home shows them as before (ADR-029 decision 4), so the Home figures here
 * keep their meaning; the one-defect input of ADR-029 is covered by DefectScreen.test.tsx.
 */
async function olderDefect(po: string, command: Extract<TapCommand, { type: 'DEFECT' }>) {
  const { auth, sessions } = store.getState();
  const open = sessions[po];
  if (!auth || !open?.state.active) throw new Error('Tap not allowed');
  const { areaId, subAreaId, familyId, defectId } = command.entry;
  const payload = {
    type: 'DEFECT' as const,
    areaId,
    subAreaId,
    familyId,
    defectId,
    ...(command.soilingAreaId ? { soilingAreaId: command.soilingAreaId } : {}),
  };
  const { sessionId, seq, at } = await appendEvent(
    db,
    auth.username,
    open.session.id,
    payload,
    new Date().toISOString(),
  );
  // As the store folds a tap: the event is stored, the session state follows; photos stay as they are.
  const stored = { ...payload, sessionId, seq, at };
  store.setState((s) => ({
    sessions: {
      ...s.sessions,
      [po]: { ...open, events: [...open.events, stored], state: applyEvent(open.state, stored) },
    },
  }));
}

const defect = (e: AreaMapEntry): TapCommand => ({ type: 'DEFECT', entry: e });
const START_REWORK: TapCommand = { type: 'START', inspection: 'REWORK' };
const START_BGRADE: TapCommand = { type: 'START', inspection: 'B-GRADE' };
const END: TapCommand = { type: 'END' };
const NO_DEFECT: TapCommand = { type: 'NO_DEFECT' };
/** `n` NO DEFECT taps: PSI lv.2 counts Qty Inspection with them (ADR-021). */
const noDefects = (n: number): TapCommand[] => Array.from({ length: n }, () => NO_DEFECT);
const LV1: Auth = { ...AUTH, username: 'ANDI CONTOH', level: 'PSI lv.1' };

/** Logs PSI lv.1 in instead, who enters Qty Inspection (ADR-019). */
async function asLv1() {
  await act(async () => {
    await store.getState().logout();
    await store.getState().login(LV1);
  });
}

/** The value shown beside a results label. */
function stat(label: string): string {
  const row = within(screen.getByRole('region', { name: 'Hasil' }))
    .getByText(label)
    .closest('.m100-stat');
  return row?.querySelector('b')?.textContent ?? '';
}

const infoValue = (label: string) =>
  within(screen.getByLabelText('Info PO')).getByText(label).nextElementSibling?.textContent;

const defectNames = () =>
  within(screen.getByRole('region', { name: 'ALL DEFECT' }))
    .queryAllByRole('listitem')
    .map((row) => row.querySelector('.m100-t5__nm')?.firstChild?.textContent);

const BOTTOM = ['INSPECTION', 'EXPORT PDF', 'EXPORT EXCEL', 'SUBMIT PO', 'HAPUS DATA DEFECT'];

describe('Home states (doc 05 §8.2)', () => {
  it('without a PO: says how to add one, shows "-" and empty results, disables the bottom row', () => {
    renderHome();
    expect(screen.getByText('Belum ada PO')).toBeInTheDocument();
    expect(screen.getByText('Tekan tombol + di PO List untuk menambahkan PO.')).toBeInTheDocument();
    expect(infoValue('PO NUMBER')).toBe('-');
    expect(infoValue('FACTORY/CELL')).toBe('F3-10');
    expect(stat('Qty PO Order')).toBe('—');
    expect(stat('Qty Inspection')).toBe('\u2014');
    expect(stat('Defect Rate')).toBe('—');
    for (const name of BOTTOM) expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'PO PARTIAL' })).not.toBeInTheDocument();
  });

  it('with a PO and an empty session: says how to start, zeros and "—" (AC-05.2)', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    expect(screen.getByText('Belum ada defect')).toBeInTheDocument();
    expect(screen.getByText('Tekan INSPECTION untuk mulai input.')).toBeInTheDocument();
    expect(infoValue('PO NUMBER')).toBe('0903359388');
    expect(infoValue('ARTIKEL')).toBe(PO.article);
    expect(infoValue('MODEL')).toBe(PO.model);
    expect(infoValue('DESTINATION')).toBe(PO.destination);
    expect(stat('Qty PO Order')).toBe('10.002');
    // PSI lv.2 counts Qty Inspection from 0; it is not a button (ADR-021).
    expect(stat('Qty Inspection')).toBe('0');
    expect(screen.queryByRole('button', { name: 'Ubah Qty Inspection' })).not.toBeInTheDocument();
    expect(screen.queryByText('Ketuk untuk isi')).not.toBeInTheDocument();
    expect(stat('Pass Rate (RFT)')).toBe('0,0%');
    for (const name of ['INSPECTION', 'SUBMIT PO']) {
      expect(screen.getByRole('button', { name })).toBeEnabled();
    }
    // Exports wait for SUBMIT PO (FR-12); HAPUS DATA DEFECT has nothing to clear yet.
    for (const name of ['EXPORT PDF', 'EXPORT EXCEL', 'HAPUS DATA DEFECT']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });

  it('PSI lv.1 with an empty session: "—" and QTY INSPECTION to tap (ADR-019)', async () => {
    await asLv1();
    await store.getState().addPo(PO, null);
    renderHome(LV1);
    expect(stat('Qty Inspection')).toBe('\u2014');
    expect(screen.getByRole('button', { name: 'Ubah Qty Inspection' })).toBeInTheDocument();
    expect(screen.getByText('Ketuk untuk isi')).toBeInTheDocument();
  });

  it('while an inspection is active: marks the PO and says how to go on', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    expect(screen.queryByText(/^Inspeksi berjalan\./)).not.toBeInTheDocument();
    await tap(PO.po, START_BGRADE, defect(entry('MAJOR', 'A01')));

    const row = screen.getByRole('button', { name: /^0903359388/ });
    expect(row).toHaveTextContent('Inspeksi berjalan · B-GRADE');
    expect(
      screen.getByText(
        'Inspeksi berjalan. Lanjutkan di INSPECTION atau selesaikan dengan END INSPECTION.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'SUBMIT PO' })).toBeEnabled();
  });
});

describe('results panel (FR-04, AC-04.1)', () => {
  it('PSI lv.1: uses the entered quantity and finding totals (ADR-019)', async () => {
    await asLv1();
    await store.getState().addPo(PO, null);
    renderHome(LV1);
    const a = entry('MINOR', 'A01');
    await tap(PO.po, START_REWORK, defect(a), defect(a), END);
    expect(stat('Qty Inspection')).toBe('\u2014');
    expect(stat('Qty Defect')).toBe('2');
    expect(stat('Qty A-Grade')).toBe('0');
    expect(stat('Defect Rate')).toBe('0,0%');
    await tap(PO.po, START_BGRADE, defect(a), END, { type: 'SET_QTY_INSPECTION', qty: 30 });
    expect(stat('Qty Inspection')).toBe('30');
    expect(stat('Qty Defect')).toBe('3');
    expect(stat('Qty A-Grade')).toBe('27');
    expect(stat('Qty B-Grade')).toBe('1');
    expect(stat('Defect Rate')).toBe('10,0%');
    expect(stat('Pass Rate (RFT)')).toBe('90,0%');
    expect(await store.getState().tap(PO.po, { type: 'UNDO' })).toBeNull();
  });

  it('PSI lv.2: counts NO DEFECT and ended inspections; A-Grade is NO DEFECT (ADR-021)', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    const a = entry('MINOR', 'A01');
    await tap(PO.po, ...noDefects(8));
    expect(stat('Qty Inspection')).toBe('8');
    expect(stat('Qty A-Grade')).toBe('8');
    expect(stat('Pass Rate (RFT)')).toBe('100,0%');
    await tap(PO.po, START_REWORK, defect(a), defect(a));
    // The active pair counts at END INSPECTION.
    expect(stat('Qty Inspection')).toBe('8');
    await tap(PO.po, END, START_BGRADE, defect(a), END);
    expect(stat('Qty Inspection')).toBe('10');
    expect(stat('Qty Defect')).toBe('3');
    expect(stat('Qty A-Grade')).toBe('8');
    expect(stat('Qty B-Grade')).toBe('1');
    expect(stat('Defect Rate')).toBe('30,0%');
    expect(stat('Pass Rate (RFT)')).toBe('80,0%');
  });

  it('marks Defect Rate above 5,0% only (U3)', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    const rate = () =>
      within(screen.getByRole('region', { name: 'Hasil' }))
        .getByText('Defect Rate')
        .closest('.m100-stat');
    await tap(PO.po, ...noDefects(19));
    await tap(PO.po, START_REWORK, defect(entry('MINOR', 'A01')), END);
    expect(stat('Defect Rate')).toBe('5,0%');
    expect(rate()).not.toHaveClass('m100-stat--bad');

    await tap(PO.po, START_REWORK, defect(entry('MINOR', 'A01')));
    expect(stat('Defect Rate')).toBe('10,0%');
    expect(rate()).toHaveClass('m100-stat--bad');
  });
});

describe('ALL DEFECT (FR-05, ADR-022)', () => {
  it('orders by quantity, then CRITICAL › MAJOR › MINOR, then first recorded (AC-05.1)', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    const minor = entry('MINOR', 'A01');
    const major = entry('MAJOR', 'A01');
    const critical = mapping.map.find(
      (e) => mapping.defect(e.defectId)?.classification === 'CRITICAL',
    )!;
    const minorTwice = entry('MINOR', 'A02', [minor]);
    const minorLater = entry('MINOR', 'A01', [minor, minorTwice]);

    await tap(PO.po, START_REWORK, defect(minor), defect(major), defect(critical));
    await tap(PO.po, defect(minorTwice), defect(minorTwice), defect(minorLater));

    expect(defectNames()).toEqual([
      nameOf(minorTwice),
      nameOf(critical),
      nameOf(major),
      nameOf(minor),
      nameOf(minorLater),
    ]);
  });

  it('sums a defect across areas and lists those areas as on the shoe map', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    const vamp = entry('MAJOR', 'A02');
    const toe = mapping.map.find((e) => e.areaId === 'A01' && e.defectId === vamp.defectId)!;
    await tap(PO.po, START_REWORK, defect(vamp), defect(toe), defect(toe));

    const [row] = within(screen.getByRole('region', { name: 'ALL DEFECT' })).getAllByRole(
      'listitem',
    );
    expect(row).toHaveTextContent('VAMP, TOE BOX');
    expect(row).toHaveTextContent('MAJOR');
    expect(row?.querySelector('.m100-t5__q')).toHaveTextContent('3');
    // PSI lv.2: the row carries its photo control (FR-10).
    expect(within(row!).getByRole('button', { name: 'Foto wajib' })).toBeInTheDocument();
  });

  it('lists every defect, not only five, in a list that scrolls inside its pane', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    const seen: AreaMapEntry[] = [];
    for (let i = 0; i < 7; i++) seen.push(entry('MINOR', 'A01', seen));
    await tap(PO.po, START_REWORK, ...seen.map(defect));
    // All MINOR with one finding each: first recorded first (AC-05.1).
    expect(defectNames()).toEqual(seen.map(nameOf));
    const pane = screen.getByRole('region', { name: 'ALL DEFECT' });
    expect(within(pane).getByRole('heading', { name: 'ALL DEFECT' })).toBeInTheDocument();
    expect(within(pane).getByRole('list')).toHaveClass('home__dlist');
    expect(screen.queryByText('TOP 5 DEFECT')).not.toBeInTheDocument();
  });
});

describe('INSPECTION REWORK QTY and REWORK AND APPROVED (FR-16, BR-11, doc 05 §8.1, §8.2)', () => {
  const row = (label: string) =>
    within(screen.getByRole('region', { name: 'Hasil' }))
      .getByText(label)
      .closest('.m100-stat')!;
  const editButton = () => screen.queryByRole('button', { name: 'Ubah REWORK AND APPROVED' });
  const setApproved = (qty: number | null) =>
    act(async () => {
      expect(
        await store.getState().tap(PO.po, { type: 'SET_REWORK_APPROVED', qty }),
      ).not.toBeNull();
    });
  const NOTICE =
    'REWORK AND APPROVED melebihi INSPECTION REWORK QTY. Ubah angkanya sebelum SUBMIT PO.';

  it('lists the nine results in the order of doc 05 §8.1', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    const labels = screen
      .getByRole('region', { name: 'Hasil' })
      .querySelectorAll('.m100-stat > span');
    expect([...labels].map((label) => label.textContent)).toEqual([
      'Qty PO Order',
      'Qty Inspection',
      'Qty Defect',
      'Qty A-Grade',
      'Qty B-Grade',
      'INSPECTION REWORK QTY',
      'REWORK AND APPROVED',
      'Defect Rate',
      'Pass Rate (RFT)',
    ]);
  });

  it('without a PO: both rows read-only', () => {
    renderHome();
    expect(stat('INSPECTION REWORK QTY')).toBe('0');
    expect(stat('REWORK AND APPROVED')).toBe('—');
    expect(editButton()).not.toBeInTheDocument();
  });

  it('at 0 rework: disabled, grey, and says why', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_BGRADE, defect(entry('MAJOR', 'A01')), END);
    renderHome();
    expect(stat('INSPECTION REWORK QTY')).toBe('0');
    expect(stat('REWORK AND APPROVED')).toBe('—');
    expect(editButton()).not.toBeInTheDocument();
    expect(row('REWORK AND APPROVED')).toHaveClass('home__stat--off');
    expect(screen.getByText('Belum ada inspeksi REWORK.')).toBeInTheDocument();
  });

  it('with rework: INSPECTION REWORK QTY is read-only; REWORK AND APPROVED opens S5c and shows the value', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')), END, START_REWORK);
    renderHome();
    expect(stat('INSPECTION REWORK QTY')).toBe('2');
    expect(screen.queryByRole('button', { name: 'Ubah INSPECTION REWORK QTY' })).toBeNull();
    expect(stat('REWORK AND APPROVED')).toContain('—');
    expect(screen.getByText('Ketuk untuk isi')).toBeInTheDocument();
    expect(screen.queryByText('Belum ada inspeksi REWORK.')).not.toBeInTheDocument();
    fireEvent.click(editButton()!);
    expect(screen.getByRole('dialog', { name: 'REWORK AND APPROVED' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'BATAL' }));

    await setApproved(2);
    expect(stat('REWORK AND APPROVED')).toContain('2');
    expect(row('REWORK AND APPROVED')).not.toHaveClass('m100-stat--bad');
    expect(screen.queryByText('Ketuk untuk isi')).not.toBeInTheDocument();
    // No rework term in the existing formulas (ADR-022 decisions 5, 6): one pair ended, with a defect.
    expect(stat('Qty Inspection')).toBe('1');
    expect(stat('Defect Rate')).toBe('100,0%');
  });

  it('not valid after UNDO: keeps the value in bad tone, warns, stays tappable at 0 rework, and SUBMIT PO refuses', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, NO_DEFECT, START_REWORK);
    await setApproved(1);
    await tap(PO.po, { type: 'UNDO' });
    renderHome();
    expect(stat('INSPECTION REWORK QTY')).toBe('0');
    expect(stat('REWORK AND APPROVED')).toContain('1');
    expect(row('REWORK AND APPROVED')).toHaveClass('m100-stat--bad');
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.queryByText('Belum ada inspeksi REWORK.')).not.toBeInTheDocument();
    expect(editButton()).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'SUBMIT PO' }));
    const dialog = screen.getByRole('alertdialog', { name: 'REWORK AND APPROVED tidak valid' });
    expect(dialog).toHaveTextContent(NOTICE);
    // Must be answered: no close button, the scrim does not close it.
    expect(within(dialog).queryByRole('button', { name: /tutup/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('scrim'));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ubah REWORK AND APPROVED' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'REWORK AND APPROVED' })).toHaveTextContent(
      '(maks. 0)',
    );
    expect(await db.outbox.count()).toBe(0);
  });

  it('PSI lv.1 has the same rows (both levels)', async () => {
    await asLv1();
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')), END);
    renderHome(LV1);
    expect(stat('INSPECTION REWORK QTY')).toBe('1');
    expect(editButton()).toBeInTheDocument();
  });
});

describe('PO list (FR-03)', () => {
  it('keeps leading zeros and prefixes, and shows each PO with its defect count (AC-03.2, AC-03.5)', async () => {
    await store.getState().addPo(PO, null);
    await store.getState().addPo(CX, null);
    renderHome();
    const list = screen.getByRole('region', { name: 'PO LIST' });
    const rows = within(list).getAllByRole('button', { name: /^(0|CX)/ });
    expect(rows.map((r) => r.firstChild?.textContent)).toEqual(['CX-0902368685', '0903359388']);
    expect(rows[1]).toHaveTextContent(`${PO.model} · ${PO.destination}`);

    await tap(PO.po, START_REWORK, defect(entry('MINOR', 'A01')), defect(entry('MINOR', 'A01')));
    expect(within(rows[1]!).getByLabelText('2 defect')).toHaveTextContent('2');
  });

  it('selecting a PO switches the info strip and the results (AC-03.3)', async () => {
    await store.getState().addPo(PO, null);
    await store.getState().addPo(CX, null);
    await tap(PO.po, ...noDefects(3));
    renderHome();
    expect(infoValue('PO NUMBER')).toBe('CX-0902368685');
    expect(stat('Qty PO Order')).toBe('2.400');
    expect(stat('Qty Inspection')).toBe('0');

    fireEvent.click(screen.getByRole('button', { name: /^0903359388/ }));
    await waitFor(() => expect(infoValue('PO NUMBER')).toBe('0903359388'));
    expect(screen.getByRole('button', { name: /^0903359388/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(stat('Qty PO Order')).toBe('10.002');
    expect(stat('Qty Inspection')).toBe('3');
  });

  it('shows the partial with UBAH PARTIAL, or PO PARTIAL without one (U9)', async () => {
    await store.getState().addPo(PO, { number: 1, qty: 1200 });
    renderHome();
    expect(infoValue('PARTIAL')).toBe('P1 · 1.200 dari 10.002');
    expect(screen.getByRole('button', { name: 'UBAH PARTIAL' })).toBeInTheDocument();

    await act(() => store.getState().setPartial(PO.po, null));
    expect(screen.queryByText('PARTIAL')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'PO PARTIAL' })).toBeInTheDocument();
  });
});

describe('removing a PO by long press (AC-03.4)', () => {
  const longPress = async (name: RegExp) => {
    const row = screen.getByRole('button', { name });
    fireEvent.pointerDown(row);
    await act(() => new Promise((resolve) => setTimeout(resolve, LONG_PRESS_MS + 50)));
    fireEvent.pointerUp(row);
    fireEvent.click(row);
  };

  it('asks first, then removes a PO without data', async () => {
    await store.getState().addPo(CX, null);
    await store.getState().addPo(PO, null);
    renderHome();
    await longPress(/^CX-0902368685/);

    const dialog = screen.getByRole('dialog', { name: 'Hapus PO dari list?' });
    expect(dialog).toHaveTextContent('CX-0902368685');
    // The click that ends the long press does not select the PO.
    expect(infoValue('PO NUMBER')).toBe('0903359388');

    fireEvent.click(within(dialog).getByRole('button', { name: 'BATAL' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^CX-0902368685/ })).toBeInTheDocument();

    await longPress(/^CX-0902368685/);
    fireEvent.click(screen.getByRole('button', { name: 'HAPUS' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^CX-0902368685/ })).not.toBeInTheDocument(),
    );
    expect(await db.poList.count()).toBe(1);
  });

  it('does not respond on a PO with data, and a short tap only selects', async () => {
    await store.getState().addPo(PO, null);
    await store.getState().addPo(CX, null);
    await tap(PO.po, START_REWORK);
    renderHome();
    await longPress(/^0903359388/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(infoValue('PO NUMBER')).toBe('0903359388'));
  });
});

describe('photos (FR-10, doc 05 §12)', () => {
  const shot = (name = 'shot.jpg') => new File(['raw'], name, { type: 'image/jpeg' });
  let hashes = 0;

  beforeEach(() => {
    hashes = 0;
    vi.mocked(toJpeg).mockReset();
    vi.mocked(toJpeg).mockImplementation(() =>
      Promise.resolve({
        blob: new Blob(['jpeg'], { type: 'image/jpeg' }),
        sha256: `hash-${++hashes}`,
      }),
    );
  });

  const rows = () =>
    within(screen.getByRole('region', { name: 'ALL DEFECT' })).getAllByRole('listitem');
  const camera = () => screen.getByTestId<HTMLInputElement>('camera');
  const gallery = () => screen.getByTestId<HTMLInputElement>('gallery');
  const stored = () => store.getState().sessions[PO.po]!.photos;
  /** The S7a photo menu (ADR-023). */
  const menu = () => screen.getByRole('dialog', { name: 'Foto defect' });

  /** Taps the first row's photo button and a source in the menu. */
  function choose(source: 'Ambil Foto' | 'Pilih dari Galeri') {
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Foto wajib' }));
    fireEvent.click(within(menu()).getByRole('button', { name: source }));
  }

  /** What the camera hands back: a file, or nothing when it is cancelled. Callers wait for the result. */
  function returnFromCamera(...files: File[]) {
    fireEvent.change(camera(), { target: { files } });
  }

  /** What the gallery or file picker hands back. */
  function returnFromGallery(...files: File[]) {
    fireEvent.change(gallery(), { target: { files } });
  }

  async function withDefects(...entries: AreaMapEntry[]) {
    await store.getState().addPo(PO, null);
    await store.getState().tap(PO.po, START_REWORK);
    for (const e of entries) await tap(PO.po, defect(e));
  }

  it('marks a row without a photo and counts the missing photos (AC-10.3)', async () => {
    const a = entry('MAJOR', 'A01');
    const b = entry('MINOR', 'A01');
    await withDefects(a, b);
    renderHome();

    for (const row of rows()) {
      expect(within(row).getByRole('button', { name: 'Foto wajib' })).toBeInTheDocument();
      expect(row.querySelector('.m100-t5__flag')).toHaveTextContent('Foto wajib');
    }
    expect(screen.getByText('2 foto belum ada.')).toBeInTheDocument();
    expect(
      screen.getByText(/PSI lv.2 wajib melampirkan foto pada setiap defect sebelum SUBMIT PO/),
    ).toBeInTheDocument();
  });

  it('the photo button opens the menu: Ambil Foto opens the camera, Pilih dari Galeri the gallery (ADR-023)', async () => {
    const a = entry('MAJOR', 'A01');
    await withDefects(a);
    renderHome();
    const cameraClick = vi.spyOn(camera(), 'click');
    const galleryClick = vi.spyOn(gallery(), 'click');
    expect(camera()).toHaveAttribute('accept', 'image/*');
    expect(camera()).toHaveAttribute('capture', 'environment');
    expect(gallery()).toHaveAttribute('accept', 'image/*');
    expect(gallery()).not.toHaveAttribute('capture');

    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Foto wajib' }));
    const sourceMenu = menu();
    expect(sourceMenu).toHaveTextContent(nameOf(a));
    expect(sourceMenu).toHaveTextContent('MAJOR');
    expect(cameraClick).not.toHaveBeenCalled();
    fireEvent.click(within(sourceMenu).getByRole('button', { name: 'Ambil Foto' }));
    expect(cameraClick).toHaveBeenCalledOnce();
    expect(galleryClick).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Foto defect' })).not.toBeInTheDocument();

    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Foto wajib' }));
    fireEvent.click(within(menu()).getByRole('button', { name: 'Pilih dari Galeri' }));
    expect(galleryClick).toHaveBeenCalledOnce();
    expect(cameraClick).toHaveBeenCalledOnce();
  });

  it('BATAL, the close button and Escape close the menu and change nothing', async () => {
    await withDefects(entry('MAJOR', 'A01'));
    renderHome();
    const cameraClick = vi.spyOn(camera(), 'click');
    const galleryClick = vi.spyOn(gallery(), 'click');
    for (const close of [
      () => fireEvent.click(within(menu()).getByRole('button', { name: 'BATAL' })),
      () => fireEvent.click(within(menu()).getByRole('button', { name: 'Tutup' })),
      () => fireEvent.keyDown(document, { key: 'Escape' }),
    ]) {
      fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Foto wajib' }));
      close();
      expect(screen.queryByRole('dialog', { name: 'Foto defect' })).not.toBeInTheDocument();
    }
    expect(cameraClick).not.toHaveBeenCalled();
    expect(galleryClick).not.toHaveBeenCalled();
    expect(stored()).toEqual({});
  });

  it('stores the resized camera photo and shows its thumbnail (S7a, AC-10.1, AC-10.2)', async () => {
    const a = entry('MAJOR', 'A01');
    await withDefects(a);
    renderHome();
    choose('Ambil Foto');
    returnFromCamera(shot());

    expect(await screen.findByText('Foto tersimpan')).toBeInTheDocument();
    expect(toJpeg).toHaveBeenCalledOnce();
    expect(stored()[a.defectId]?.sha256).toBe('hash-1');
    const row = rows()[0]!;
    expect(
      within(row).getByRole('button', { name: `Lihat foto ${nameOf(a)}` }),
    ).toBeInTheDocument();
    expect(row.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);
    expect(row.querySelector('.m100-t5__flag')).toBeNull();
    expect(screen.queryByText(/foto belum ada/)).not.toBeInTheDocument();
  });

  it('a gallery photo goes through the same resize and is stored (AC-10.7)', async () => {
    const a = entry('MAJOR', 'A01');
    await withDefects(a);
    renderHome();
    choose('Pilih dari Galeri');
    const picked = new File(['png'], 'gallery.png', { type: 'image/png' });
    returnFromGallery(picked);

    expect(await screen.findByText('Foto tersimpan')).toBeInTheDocument();
    expect(toJpeg).toHaveBeenCalledExactlyOnceWith(picked);
    expect(stored()[a.defectId]?.sha256).toBe('hash-1');
  });

  it('changes nothing when the camera or the gallery is cancelled', async () => {
    await withDefects(entry('MAJOR', 'A01'));
    renderHome();
    choose('Ambil Foto');
    returnFromCamera();
    choose('Pilih dari Galeri');
    returnFromGallery();
    expect(toJpeg).not.toHaveBeenCalled();
    expect(stored()).toEqual({});
    expect(screen.queryByText('Foto tersimpan')).not.toBeInTheDocument();
  });

  it('refuses an image it cannot read with its own message, and stores nothing (AC-10.7)', async () => {
    vi.mocked(toJpeg).mockRejectedValueOnce(new PhotoDecodeError(new Error('HEIC')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await withDefects(entry('MAJOR', 'A01'));
    renderHome();
    choose('Pilih dari Galeri');
    returnFromGallery(new File(['heic'], 'IMG_0001.heic', { type: 'image/heic' }));

    expect(
      await screen.findByText('Foto tidak bisa dibaca. Pilih foto JPG atau PNG.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Foto gagal disimpan. Coba lagi.')).not.toBeInTheDocument();
    expect(stored()).toEqual({});
    expect(await db.photos.count()).toBe(0);
    expect(within(rows()[0]!).getByRole('button', { name: 'Foto wajib' })).toBeInTheDocument();
  });

  it('says so when the photo cannot be processed otherwise, and keeps the row as it was', async () => {
    vi.mocked(toJpeg).mockRejectedValueOnce(new Error('storage full'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await withDefects(entry('MAJOR', 'A01'));
    renderHome();
    choose('Ambil Foto');
    returnFromCamera(shot());

    expect(await screen.findByText('Foto gagal disimpan. Coba lagi.')).toBeInTheDocument();
    expect(stored()).toEqual({});
    expect(within(rows()[0]!).getByRole('button', { name: 'Foto wajib' })).toBeInTheDocument();
  });

  it('shows the photo large; GANTI FOTO replaces it and HAPUS removes it (S7b, AC-10.5)', async () => {
    const a = entry('CRITICAL', 'A01');
    await withDefects(a);
    renderHome();
    choose('Ambil Foto');
    returnFromCamera(shot());
    await screen.findByText('Foto tersimpan');

    const openView = () => {
      fireEvent.click(screen.getByRole('button', { name: `Lihat foto ${nameOf(a)}` }));
      return screen.getByRole('dialog', { name: 'Foto defect' });
    };
    const view = openView();
    expect(view).toHaveTextContent(nameOf(a));
    expect(view).toHaveTextContent('CRITICAL');
    expect(within(view).getByRole('img', { name: `Foto defect ${nameOf(a)}` })).toBeInTheDocument();

    // GANTI FOTO opens the same menu; BATAL returns to the photo, unchanged (ADR-023).
    fireEvent.click(within(view).getByRole('button', { name: 'GANTI FOTO' }));
    fireEvent.click(within(menu()).getByRole('button', { name: 'BATAL' }));
    expect(
      within(screen.getByRole('dialog', { name: 'Foto defect' })).getByRole('img'),
    ).toBeInTheDocument();

    // From the gallery this time: the photo is replaced, so there is still one.
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Foto defect' })).getByRole('button', {
        name: 'GANTI FOTO',
      }),
    );
    fireEvent.click(within(menu()).getByRole('button', { name: 'Pilih dari Galeri' }));
    returnFromGallery(shot('second.jpg'));
    await waitFor(() => expect(stored()[a.defectId]?.sha256).toBe('hash-2'));
    expect(await db.photos.count()).toBe(1);
    expect(screen.queryByRole('dialog', { name: 'Foto defect' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: `Lihat foto ${nameOf(a)}` }));
    fireEvent.click(screen.getByRole('button', { name: 'HAPUS' }));
    expect(await screen.findByText('Foto dihapus')).toBeInTheDocument();
    expect(stored()).toEqual({});
    expect(await db.photos.count()).toBe(0);
    expect(within(rows()[0]!).getByRole('button', { name: 'Foto wajib' })).toBeInTheDocument();
  });

  it('keeps the photo of a defect whose rank drops below five, and still shows it (AC-10.4)', async () => {
    const seen: AreaMapEntry[] = [];
    for (let i = 0; i < 6; i++) seen.push(entry('MINOR', 'A01', seen));
    const [first, ...others] = seen as [AreaMapEntry, ...AreaMapEntry[]];
    await withDefects(first);
    renderHome();
    choose('Ambil Foto');
    returnFromCamera(shot());
    await screen.findByText('Foto tersimpan');

    // Five other defects, twice each, push the photographed one to rank 6; it stays in ALL DEFECT.
    for (const e of others) await tap(PO.po, defect(e), defect(e));

    expect(defectNames()[5]).toBe(nameOf(first));
    expect(stored()[first.defectId]?.sha256).toBe('hash-1');
    expect(
      within(rows()[5]!).getByRole('button', { name: `Lihat foto ${nameOf(first)}` }),
    ).toBeInTheDocument();
    expect(screen.getByText('5 foto belum ada.')).toBeInTheDocument();
  });

  it('shows no photo column, no flag, no notice and no camera for PSI lv.1 (AC-10.6)', async () => {
    await store.getState().logout();
    await store.getState().login(LV1);
    await withDefects(entry('MAJOR', 'A01'));
    renderHome(LV1);

    expect(rows()[0]!.querySelector('.m100-t5--nophoto')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /foto/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Foto wajib')).not.toBeInTheDocument();
    expect(screen.queryByText(/foto belum ada/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('camera')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gallery')).not.toBeInTheDocument();
  });
});

it('edits a selected B-GRADE finding and deletes only the targeted REWORK finding from Home', async () => {
  const original = entry('MINOR', 'A01');
  const replacement = entry('MAJOR', 'A01', [original]);
  await store.getState().addPo(PO, null);
  await tap(PO.po, START_REWORK, defect(original), END, START_BGRADE, defect(original), END);
  await store
    .getState()
    .savePhoto(PO.po, original.defectId, { blob: new Blob(['photo']), sha256: 'photo-hash' });
  renderHome();

  const manage = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name: `Ubah atau hapus defect ${name}` }));
  manage(nameOf(original));
  const editor = () => within(screen.getByRole('dialog', { name: 'Ubah atau hapus defect' }));
  const target = editor().getByRole('option', { name: /^2\. B-GRADE/ });
  fireEvent.change(editor().getByLabelText('Temuan'), {
    target: { value: target.getAttribute('value') },
  });
  fireEvent.change(editor().getByLabelText('Jenis inspeksi'), { target: { value: 'REWORK' } });
  const option = editor().getByRole('option', { name: new RegExp(replacement.defectId) });
  fireEvent.change(editor().getByLabelText('Defect'), {
    target: { value: option.getAttribute('value') },
  });
  fireEvent.click(editor().getByRole('button', { name: 'SIMPAN' }));
  await screen.findByText('Defect diperbarui.');
  expect(store.getState().sessions[PO.po]!.state.counts).toEqual({ rework: 2, bGrade: 0 });
  expect(await db.photos.count()).toBe(1);

  manage(nameOf(original));
  fireEvent.click(screen.getByRole('button', { name: 'HAPUS DEFECT' }));
  const confirm = within(screen.getByRole('alertdialog', { name: 'Hapus temuan defect?' }));
  expect(confirm.getByText(/Menghapusnya juga menghapus satu pasangan REWORK/)).toBeVisible();
  fireEvent.click(confirm.getByRole('button', { name: 'HAPUS' }));
  await screen.findByText('Defect dihapus.');
  expect(defectNames()).toEqual([nameOf(replacement)]);
  expect(stat('Qty Inspection')).toBe('1');
  expect(await db.photos.count()).toBe(0);

  const reloaded = createAppStore(db);
  await reloaded.getState().hydrate();
  const replayed = reloaded.getState().sessions[PO.po]!.state;
  expect(replayed.counts).toEqual({ rework: 1, bGrade: 0 });
  expect(replayed.recorded).toMatchObject([
    { defectId: replacement.defectId, inspectionType: 'REWORK' },
  ]);
});

it('adds and subtracts REWORK pairs and B-GRADE findings in Home and exports the saved amounts', async () => {
  const rework = entry('MAJOR', 'A01');
  const sibling = entry('MINOR', 'A01', [rework]);
  const bGrade = entry('MINOR', 'A02');
  const photo = { blob: new Blob(['photo']), sha256: 'photo-hash' };
  const partial = { number: 1, qty: 5 };
  await store.getState().addPo(PO, partial);
  await tap(
    PO.po,
    START_REWORK,
    defect(rework),
    defect(sibling),
    END,
    START_BGRADE,
    defect(bGrade),
    defect(bGrade),
    END,
  );
  await store.getState().savePhoto(PO.po, rework.defectId, photo);
  await store.getState().savePhoto(PO.po, sibling.defectId, photo);
  await store.getState().savePhoto(PO.po, bGrade.defectId, photo);
  renderHome();

  async function setQty(label: string, qty: string, reduce = false) {
    fireEvent.click(screen.getByRole('button', { name: `Ubah ${label}` }));
    const dialog = within(screen.getByRole('dialog', { name: `Ubah ${label}` }));
    const pad = within(dialog.getByRole('group', { name: 'Jumlah defect yang dipilih' }));
    fireEvent.click(pad.getByRole('button', { name: 'HAPUS' }));
    fireEvent.click(pad.getByRole('button', { name: qty }));
    fireEvent.click(dialog.getByRole('button', { name: reduce ? 'HAPUS DAN SIMPAN' : 'SIMPAN' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }

  await setQty('INSPECTION REWORK QTY', '2');
  expect(stat('INSPECTION REWORK QTY')).toBe('2');
  expect(stat('Qty Inspection')).toBe('3');
  await setQty('Qty B-Grade', '4');
  expect(stat('Qty B-Grade')).toBe('4');
  expect(stat('Qty Inspection')).toBe('5');
  await setQty('INSPECTION REWORK QTY', '0', true);
  expect(stat('INSPECTION REWORK QTY')).toBe('0');
  expect(stat('Qty Inspection')).toBe('3');
  expect(await db.photos.count()).toBe(1);
  await setQty('Qty B-Grade', '1', true);
  expect(stat('Qty B-Grade')).toBe('1');
  expect(stat('Qty Defect')).toBe('1');
  expect(stat('Qty Inspection')).toBe('1');

  const loaded = createAppStore(db);
  await loaded.getState().hydrate();
  const po = loaded.getState().pos.find(({ po }) => po === PO.po)!;
  const item = await loaded.getState().submitPo(PO.po, mapping);
  const photoBlobs = await listOutboxPhotos(db, item.submissionUuid);
  const report = sealedExport({ po, item, mapping, photoBlobs });
  expect(report.results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ label: 'INSPECTION REWORK QTY', value: 0 }),
      expect.objectContaining({ label: 'Qty B-Grade', value: 1 }),
    ]),
  );
  expect(report.defects).toMatchObject([{ qty: 1, defectId: bGrade.defectId }]);
});

it('can add the first B-GRADE finding from a zero quantity and respects the partial limit', async () => {
  await asLv1();
  const bGrade = entry('MAJOR', 'A02');
  await store.getState().addPo(PO, { number: 1, qty: 1 });
  await tap(PO.po, { type: 'SET_QTY_INSPECTION', qty: 1 });
  renderHome(LV1);

  fireEvent.click(screen.getByRole('button', { name: 'Ubah Qty B-Grade' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Ubah Qty B-Grade' }));
  fireEvent.change(dialog.getByLabelText('Area'), { target: { value: bGrade.areaId } });
  fireEvent.change(dialog.getByLabelText('Defect'), {
    target: {
      value: [bGrade.areaId, bGrade.subAreaId, bGrade.familyId, bGrade.defectId].join('|'),
    },
  });
  const save = dialog.getByRole('button', { name: 'SIMPAN' });
  fireEvent.click(dialog.getByRole('button', { name: '2' }));
  expect(save).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'HAPUS' }));
  fireEvent.click(dialog.getByRole('button', { name: '1' }));
  fireEvent.click(save);
  await screen.findByText('Qty B-Grade diperbarui.');
  expect(stat('Qty B-Grade')).toBe('1');
  expect(stat('Qty Inspection')).toBe('1');
  expect(defectNames()).toEqual([nameOf(bGrade)]);
});

describe('EXPORT PDF / EXPORT EXCEL (FR-12): files of the sealed submission', () => {
  const FILE = /^PSI_0903359388_\d{8}\.(pdf|xlsx)$/;

  beforeEach(() => {
    vi.mocked(exportFile).mockReset();
    vi.mocked(exportFile).mockImplementation((format, report) =>
      Promise.resolve({ name: `${report.fileBase}.${format}`, blob: new Blob([format]) }),
    );
    vi.mocked(saveFile).mockReset();
    vi.mocked(saveFile).mockResolvedValue('saved');
    vi.mocked(toJpeg).mockResolvedValue({ blob: new Blob(['jpeg']), sha256: 'hash' });
  });

  /** Everything the tablet stores, to show that an export leaves it as it was (AC-12.4). */
  const snapshot = async () =>
    JSON.stringify(await Promise.all(db.tables.map((table) => table.toArray())));

  async function asLv1() {
    await store.getState().logout();
    await store.getState().login(LV1);
  }

  /** SUBMIT PO through the UI, so the outbox holds the sealed submission an export reads. */
  async function submitPo() {
    fireEvent.click(screen.getByRole('button', { name: 'SUBMIT PO' }));
    fireEvent.click(screen.getByRole('button', { name: 'KIRIM' }));
    await screen.findByText('Tersimpan. Menunggu koneksi.');
  }

  it('is disabled until SUBMIT PO has sealed a submission (FR-12)', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, ...noDefects(30));
    renderHome();
    for (const name of ['EXPORT PDF', 'EXPORT EXCEL']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    fireEvent.click(screen.getByRole('button', { name: 'EXPORT PDF' }));
    await act(() => Promise.resolve());
    expect(exportFile).not.toHaveBeenCalled();
    expect(saveFile).not.toHaveBeenCalled();
  });

  it('makes each file of the sealed submission, says its name, and changes nothing (AC-12.3, AC-12.4)', async () => {
    await asLv1();
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')), END, {
      type: 'SET_QTY_INSPECTION',
      qty: 30,
    });
    renderHome(LV1);
    await submitPo();
    // The sealed session became a fresh empty one; the file still says Qty Inspection 30.
    expect(stat('Qty Inspection')).toBe('\u2014');
    const afterSubmit = await snapshot();

    for (const [button, format] of [
      ['EXPORT PDF', 'pdf'],
      ['EXPORT EXCEL', 'xlsx'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: button }));
      await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(format === 'pdf' ? 1 : 2));
      const [usedFormat, report] = vi.mocked(exportFile).mock.lastCall!;
      expect(usedFormat).toBe(format);
      expect(report.results.find((r) => r.label === 'Qty Inspection')?.value).toBe(30);
      // The date is the submission's inspection date (its sealedAt in WIB), never the export time (AC-12.3).
      expect(report.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(report.psiName).toBe('ANDI CONTOH (PSI lv.1)');
      const name = vi.mocked(saveFile).mock.lastCall![0];
      expect(name).toMatch(FILE);
      expect(name.endsWith(`.${format}`)).toBe(true);
      expect(await screen.findByText(`File dibuat: ${name}`)).toBeInTheDocument();
    }

    expect(await snapshot()).toBe(afterSubmit);
    expect(stat('Qty Inspection')).toBe('\u2014');
  });

  it('exports the sealed submission with its photos (PSI lv.2, FR-10)', async () => {
    const a = entry('MAJOR', 'A01');
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(a), END, ...noDefects(29));
    await act(() =>
      store.getState().savePhoto(PO.po, a.defectId, { blob: new Blob(['j']), sha256: 'h' }),
    );
    renderHome();
    await submitPo();

    fireEvent.click(screen.getByRole('button', { name: 'EXPORT PDF' }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledOnce());
    expect(vi.mocked(exportFile).mock.lastCall![1].photos.map((p) => p.defectId)).toEqual([
      a.defectId,
    ]);
  });

  it('says nothing when the save dialog is closed', async () => {
    vi.mocked(saveFile).mockResolvedValue('cancelled');
    await store.getState().addPo(PO, null);
    await tap(PO.po, ...noDefects(30));
    renderHome();
    await submitPo();
    fireEvent.click(screen.getByRole('button', { name: 'EXPORT PDF' }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledOnce());
    await act(() => Promise.resolve());
    expect(screen.queryByText(/^File/)).not.toBeInTheDocument();
  });

  it('says so when the file cannot be made', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(saveFile).mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
    await store.getState().addPo(PO, null);
    await tap(PO.po, ...noDefects(30));
    renderHome();
    await submitPo();
    fireEvent.click(screen.getByRole('button', { name: 'EXPORT EXCEL' }));
    expect(await screen.findByText('File gagal dibuat. Coba lagi.')).toBeInTheDocument();
  });
});

describe('HAPUS DATA DEFECT (clears the open session only, BR-07)', () => {
  it('asks first; BATAL changes nothing', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')), END, ...noDefects(5));
    renderHome();

    fireEvent.click(screen.getByRole('button', { name: 'HAPUS DATA DEFECT' }));
    const dialog = screen.getByRole('dialog', { name: 'Hapus data Defect?' });
    expect(dialog).toHaveTextContent('Semua data input inspeksi PO 0903359388 akan dihapus');
    fireEvent.click(within(dialog).getByRole('button', { name: 'BATAL' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(stat('Qty Inspection')).toBe('6');
    expect(await db.events.count()).toBeGreaterThan(0);
  });

  it('HAPUS deletes every defect and resets the results; the PO stays listed', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')), END, ...noDefects(5));
    renderHome();

    fireEvent.click(screen.getByRole('button', { name: 'HAPUS DATA DEFECT' }));
    fireEvent.click(screen.getByRole('button', { name: 'HAPUS' }));

    await waitFor(() => expect(stat('Qty Inspection')).toBe('0'));
    expect(await db.events.count()).toBe(0);
    expect(await db.photos.count()).toBe(0);
    expect(screen.getByText('Belum ada defect')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^0903359388/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'HAPUS DATA DEFECT' })).toBeDisabled();
  });

  it('leaves a sealed submission untouched (BR-07)', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, ...noDefects(30));
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'SUBMIT PO' }));
    fireEvent.click(screen.getByRole('button', { name: 'KIRIM' }));
    await screen.findByText('Tersimpan. Menunggu koneksi.');

    // Wrong input again in the fresh session, then HAPUS: the outbox keeps the sealed submission.
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')));
    const sessionId = store.getState().sessions[PO.po]!.session.id;
    fireEvent.click(screen.getByRole('button', { name: 'HAPUS DATA DEFECT' }));
    fireEvent.click(screen.getByRole('button', { name: 'HAPUS' }));

    await waitFor(async () =>
      expect(await db.events.where('sessionId').equals(sessionId).count()).toBe(0),
    );
    // The sealed session's own events are its history and stay (BR-07).
    expect(await db.events.count()).toBe(30);
    expect(await db.outbox.count()).toBe(1);
    expect(await db.outboxPhotos.count()).toBe(0);
    expect(screen.getByRole('button', { name: /^0903359388/ })).toBeInTheDocument();
  });
});

describe('SUBMIT PO (FR-11, doc 05 §13)', () => {
  const jpeg = { blob: new Blob(['j'], { type: 'image/jpeg' }), sha256: 'h' };
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'SUBMIT PO' }));
  const summary = (label: string) =>
    within(screen.getByRole('dialog', { name: 'Submit PO' }))
      .getByText(label)
      .closest('.m100-stat')
      ?.querySelector('b')?.textContent;

  /** Everything sealing touches. */
  async function stored() {
    return {
      sessions: (await db.sessions.toArray()).map((s) => [s.id, s.status]),
      events: await db.events.count(),
      photos: await db.photos.count(),
      outbox: await db.outbox.count(),
      outboxPhotos: await db.outboxPhotos.count(),
    };
  }

  it('blocks while an inspection is active; Ke INSPECTION opens the Defect screen', async () => {
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')));
    renderHome();
    const before = await stored();
    submit();
    // The active inspection is checked first, before the photo check.
    const dialog = screen.getByRole('alertdialog', { name: 'Inspeksi masih berjalan' });
    expect(dialog).toHaveTextContent('Selesaikan inspeksi dulu (END INSPECTION).');
    // Must be answered: no close button, the scrim does not close it.
    expect(within(dialog).queryByRole('button', { name: /tutup/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('scrim'));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Ke INSPECTION' }));
    await waitFor(() => expect(store.getState().view.screen).toBe('defect'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await stored()).toEqual(before);
  });

  it('PSI lv.2: blocks while no pair is tapped; Ke INSPECTION opens the Defect screen (ADR-021)', async () => {
    await store.getState().addPo(PO, null);
    renderHome();
    submit();
    const dialog = screen.getByRole('alertdialog', { name: 'Belum ada pasang diinspeksi' });
    expect(dialog).toHaveTextContent('Tekan NO DEFECT untuk pasang tanpa defect');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ke INSPECTION' }));
    await waitFor(() => expect(store.getState().view.screen).toBe('defect'));
    expect(await db.outbox.count()).toBe(0);
  });

  it('PSI lv.1: blocks when Qty Inspection is empty', async () => {
    await asLv1();
    await store.getState().addPo(PO, null);
    renderHome(LV1);
    submit();
    const dialog = screen.getByRole('alertdialog', { name: 'QTY INSPECTION belum diisi' });
    expect(dialog).toHaveTextContent('Isi jumlah pasang yang diinspeksi sebelum SUBMIT PO.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Isi QTY INSPECTION' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await db.outbox.count()).toBe(0);
  });

  it('lists every defect without a photo for PSI lv.2: 7 defects need 7 photos (BR-04, ADR-022)', async () => {
    const seen: AreaMapEntry[] = [];
    for (let i = 0; i < 7; i++) seen.push(entry('MINOR', 'A01', seen));
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, ...seen.map(defect), END, ...noDefects(27));
    for (const e of seen.slice(0, 5)) {
      await act(() => store.getState().savePhoto(PO.po, e.defectId, jpeg));
    }
    renderHome();
    expect(screen.getByText('2 foto belum ada.')).toBeInTheDocument();
    submit();
    const dialog = screen.getByRole('alertdialog', { name: 'Foto belum lengkap' });
    expect(dialog).toHaveTextContent(
      'PSI lv.2 wajib menambahkan foto pada setiap defect. Belum ada foto untuk:',
    );
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(seen.slice(5).map(nameOf));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lengkapi foto' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await db.outbox.count()).toBe(0);
  });

  it('confirms with the summary; BATAL, the close button and the scrim change nothing', async () => {
    const a = entry('MAJOR', 'A01');
    await store.getState().addPo(PO, { number: 1, qty: 1200 });
    await tap(PO.po, START_BGRADE, defect(a), END, ...noDefects(29));
    await act(() => store.getState().savePhoto(PO.po, a.defectId, jpeg));
    renderHome();
    const before = await stored();

    submit();
    expect(summary('PO')).toBe(PO.po);
    expect(summary('Partial')).toBe(formatPartial({ number: 1, qty: 1200 }, PO.orderQty));
    expect(summary('Qty Inspection')).toBe('30');
    expect(summary('Qty Defect')).toBe('1');
    expect(summary('Qty A-Grade')).toBe('29');
    expect(summary('Qty B-Grade')).toBe('1');
    expect(summary('INSPECTION REWORK QTY')).toBe('0');
    expect(summary('REWORK AND APPROVED')).toBe('0');
    expect(summary('Defect Rate')).toBe('3,3%');
    expect(summary('Pass Rate (RFT)')).toBe('96,7%');
    expect(summary('Foto')).toBe('1');

    const dialog = () => screen.queryByRole('dialog', { name: 'Submit PO' });
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'BATAL' }));
    expect(dialog()).not.toBeInTheDocument();
    submit();
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Tutup' }));
    expect(dialog()).not.toBeInTheDocument();
    submit();
    fireEvent.click(screen.getByTestId('scrim'));
    expect(dialog()).not.toBeInTheDocument();
    expect(await stored()).toEqual(before);
  });

  it('KIRIM seals the session: Home shows zeros, the toast and the waiting count (AC-04.2, AC-11.3)', async () => {
    const a = entry('MAJOR', 'A01');
    await store.getState().addPo(PO, { number: 2, qty: 300 });
    await tap(PO.po, START_REWORK, defect(a), END, ...noDefects(29));
    await act(() => store.getState().savePhoto(PO.po, a.defectId, jpeg));
    renderHome();
    expect(screen.queryByLabelText(/pengiriman menunggu/)).not.toBeInTheDocument();

    submit();
    fireEvent.click(screen.getByRole('button', { name: 'KIRIM' }));

    expect(await screen.findByText('Tersimpan. Menunggu koneksi.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('1 pengiriman menunggu')).toHaveTextContent('1');
    expect(stat('Qty Inspection')).toBe('0');
    expect(stat('Qty Defect')).toBe('0');
    expect(stat('Defect Rate')).toBe('0,0%');
    expect(screen.getByText('Belum ada defect')).toBeInTheDocument();
    // U10: the partial stays on the PO.
    expect(infoValue('PARTIAL')).toBe(formatPartial({ number: 2, qty: 300 }, PO.orderQty));
    expect(await db.outbox.count()).toBe(1);
    expect(await db.outboxPhotos.count()).toBe(1);
  });

  describe('after KIRIM (doc 05 §13.3)', () => {
    function fakeSender(answer: Partial<OutboxRow> | undefined) {
      return {
        run: vi.fn(() => Promise.resolve()),
        start: vi.fn(() => Promise.resolve()),
        send: vi.fn(async (uuid: string) => {
          const item = await db.outbox.get(uuid);
          return item && answer ? { ...item, ...answer } : item;
        }),
      } satisfies OutboxSender;
    }

    async function kirim(sender: OutboxSender) {
      await store.getState().addPo(PO, null);
      await tap(PO.po, ...noDefects(30));
      render(
        <AppStoreContext.Provider value={store}>
          <OutboxSenderContext.Provider value={sender}>
            <ToastProvider>
              <HomeScreen auth={AUTH} />
            </ToastProvider>
          </OutboxSenderContext.Provider>
        </AppStoreContext.Provider>,
      );
      submit();
      fireEvent.click(screen.getByRole('button', { name: 'KIRIM' }));
    }

    it('online: "Sedang dikirim.", then "PO terkirim HH:mm" in WIB when the API stored it', async () => {
      let answer: (value: OutboxRow | undefined) => void = () => undefined;
      const sender = fakeSender(undefined);
      sender.send.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      await kirim(sender);
      expect(await screen.findByText('Sedang dikirim.')).toBeInTheDocument();
      // Home does not wait for the answer: the next round can start (doc 05 §13.3).
      expect(stat('Qty Inspection')).toBe('0');
      const [item] = await db.outbox.toArray();
      expect(sender.send).toHaveBeenCalledWith(item!.submissionUuid);
      await act(async () => {
        answer({ ...item!, state: 'sent', sentAt: '2026-10-16T07:32:40.000Z' });
        await Promise.resolve();
      });
      expect(await screen.findByText('PO terkirim 14:32')).toBeInTheDocument();
    });

    it('online without an answer: "Tersimpan. Menunggu koneksi."', async () => {
      await kirim(fakeSender({ state: 'waiting', attempts: 1 }));
      expect(await screen.findByText('Tersimpan. Menunggu koneksi.')).toBeInTheDocument();
    });

    it('refused: no waiting toast here; the Gagal toast comes from the outbox watcher', async () => {
      await kirim(fakeSender({ state: 'failed', problem: 'x' }));
      expect(await screen.findByText('Sedang dikirim.')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByText('Tersimpan. Menunggu koneksi.')).toBeNull());
    });

    it('offline: "Tersimpan. Menunggu koneksi." at once, nothing is sent', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const sender = fakeSender(undefined);
      await kirim(sender);
      expect(await screen.findByText('Tersimpan. Menunggu koneksi.')).toBeInTheDocument();
      expect(sender.send).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });
  });

  it('PSI lv.1 confirms without a Foto row and submits no photo (AC-10.6)', async () => {
    await asLv1();
    await store.getState().addPo(PO, null);
    await tap(PO.po, START_REWORK, defect(entry('MAJOR', 'A01')), END, {
      type: 'SET_QTY_INSPECTION',
      qty: 30,
    });
    renderHome(LV1);
    submit();
    expect(screen.queryByText('Foto')).not.toBeInTheDocument();
    expect(screen.queryByText('Partial')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'KIRIM' }));
    expect(await screen.findByText('Tersimpan. Menunggu koneksi.')).toBeInTheDocument();
    expect(await db.outbox.count()).toBe(1);
    expect(await db.outboxPhotos.count()).toBe(0);
  });

  it('says so when sealing fails on the tablet, and keeps the session', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await store.getState().addPo(PO, null);
    await tap(PO.po, ...noDefects(30));
    renderHome();
    const before = await stored();
    vi.spyOn(db.outbox, 'add').mockRejectedValueOnce(new Error('QuotaExceededError'));

    submit();
    fireEvent.click(screen.getByRole('button', { name: 'KIRIM' }));

    expect(await screen.findByText('PO gagal disimpan. Coba lagi.')).toBeInTheDocument();
    expect(stat('Qty Inspection')).toBe('30');
    expect(await stored()).toEqual(before);
    expect(screen.queryByLabelText(/pengiriman menunggu/)).not.toBeInTheDocument();
  });
});

describe('ALL DEFECT per soiling area (ADR-027)', () => {
  it('edits Qty Defect for one soiling area while keeping the other area and one shared photo', async () => {
    await store.getState().addPo(PO, null);
    render(
      <MappingContext.Provider value={soilingCatalogue}>
        <AppStoreContext.Provider value={store}>
          <ToastProvider>
            <HomeScreen auth={AUTH} />
          </ToastProvider>
        </AppStoreContext.Provider>
      </MappingContext.Provider>,
    );
    const at = (defectId: string) => soilingCatalogue.map.find((e) => e.defectId === defectId)!;
    const soiled = (defectId: string, soilingAreaId: string): TapCommand => ({
      type: 'DEFECT',
      entry: at(defectId),
      soilingAreaId,
    });
    await tap(
      PO.po,
      START_REWORK,
      defect(at('320.01')),
      defect(at('320.01')),
      soiled('340.01', 'S06'),
      soiled('340.01', 'S05'),
      soiled('340.01', 'S05'),
    );
    const rows = within(screen.getByRole('region', { name: 'ALL DEFECT' })).getAllByRole(
      'listitem',
    );
    expect(rows.map((r) => r.querySelector('.m100-t5__nm')?.firstChild?.textContent)).toEqual([
      'UPPER APPEARANCE : CONTAMINATION (Stains, printing mark) — TOE CAP',
      'UPPER APPEARANCE : CONTAMINATION (Stains, printing mark) — VAMP',
      'WRONG STITCH LENGTH',
    ]);
    expect(rows.map((r) => r.querySelector('.m100-t5__q')?.textContent)).toEqual(['2', '1', '2']);
    // PSI lv.2: every row has the photo control; the missing count is per defect.
    expect(within(rows[0]!).getByRole('button', { name: 'Foto wajib' })).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('button', { name: 'Foto wajib' })).toBeInTheDocument();
    expect(screen.getByText('2 foto belum ada.')).toBeInTheDocument();

    // PSI lv.2 (ADR-029): QTY DEFECT adds whole pairs, so the inspection is ended first.
    await tap(PO.po, END);
    const editQty = async (qty: string, reducing = false) => {
      fireEvent.click(screen.getByRole('button', { name: /^Ubah atau hapus defect .*TOE CAP$/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Ubah QTY DEFECT' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Ubah QTY DEFECT' }));
      fireEvent.click(dialog.getByRole('button', { name: 'HAPUS' }));
      fireEvent.click(dialog.getByRole('button', { name: qty }));
      expect(dialog.getByText(`Total pada baris ini setelah disimpan ${qty}.`)).toBeVisible();
      fireEvent.click(
        dialog.getByRole('button', { name: reducing ? 'HAPUS DAN SIMPAN' : 'SIMPAN' }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };
    await editQty('4');
    expect(stat('Qty Defect')).toBe('7');
    // Two new REWORK pairs of one finding each.
    expect(stat('INSPECTION REWORK QTY')).toBe('3');
    await editQty('1', true);
    expect(stat('Qty Defect')).toBe('4');
    expect(stat('INSPECTION REWORK QTY')).toBe('1');

    const photo = { blob: new Blob(['photo']), sha256: 'photo-hash' };
    await act(async () => {
      await store.getState().savePhoto(PO.po, '340.01', photo);
      await store.getState().savePhoto(PO.po, '320.01', photo);
    });
    const reloaded = createAppStore(db);
    await reloaded.getState().hydrate();
    const session = reloaded.getState().sessions[PO.po]!;
    expect(findings(session.state).filter(({ defectId }) => defectId === '340.01')).toEqual([
      expect.objectContaining({ soilingAreaId: 'S06', qty: 1 }),
      expect.objectContaining({ soilingAreaId: 'S05', qty: 1 }),
    ]);

    const po = reloaded.getState().pos.find(({ po }) => po === PO.po)!;
    const item = await reloaded.getState().submitPo(PO.po, soilingCatalogue);
    const photoBlobs = await listOutboxPhotos(db, item.submissionUuid);
    const report = sealedExport({ po, item, mapping: soilingCatalogue, photoBlobs });
    expect(report.defects.filter(({ defectId }) => defectId === '340.01')).toEqual([
      expect.objectContaining({ soilingArea: 'VAMP', qty: 1 }),
      expect.objectContaining({ soilingArea: 'TOE CAP', qty: 1 }),
    ]);
    expect(report.photos.filter(({ defectId }) => defectId === '340.01')).toHaveLength(1);
  });
});
