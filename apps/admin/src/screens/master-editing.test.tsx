import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as api from '../api/endpoints';
import { ApiError } from '../api/client';
import { ToastProvider } from '../common/toast';
import { Defects } from './Defects';
import { PsiUsers } from './PsiUsers';
import { Admins } from './Admins';
import { ImportFlow } from './ImportFlow';

const session = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('../app/session', () => ({
  useSuperAdmin: () => session.role === 'super_admin',
  useSession: () => ({
    state: { status: 'signed-in', me: { username: 'self', role: session.role } },
  }),
}));
vi.mock('../api/endpoints');
const defect = {
  id: '320.04',
  name: 'Test defect',
  description: 'Old threshold',
  classification: 'MINOR' as const,
  ctqCode: '51.6',
  ctqCategory: 'Stitching',
  active: true,
  archivedAt: null,
};
const map = {
  areas: [{ id: '300', name: 'UPPER', sort: 1, active: true }],
  subAreas: [{ id: '320', areaId: '300', name: 'UPPER PART', sort: 1, active: true }],
  families: [{ id: '51.6', name: 'Stitching', active: true }],
  rows: [],
};
const unused = {
  submissions: 0,
  revisions: 0,
  masterRows: 0,
  inUse: false,
  action: 'delete' as const,
};
const used = {
  submissions: 2,
  revisions: 1,
  masterRows: 1,
  inUse: true,
  action: 'archive' as const,
};
const mount = (element: React.ReactNode) => render(<ToastProvider>{element}</ToastProvider>);

beforeEach(() => {
  vi.resetAllMocks();
  session.role = 'super_admin';
  vi.mocked(api.listDefects).mockResolvedValue([defect]);
  vi.mocked(api.getAreaMap).mockResolvedValue(map);
  vi.mocked(api.listLegacyMap).mockResolvedValue([]);
  vi.mocked(api.masterUsage).mockResolvedValue(used);
  vi.mocked(api.saveCatalogue).mockResolvedValue({});
  vi.mocked(api.listPsiUsers).mockResolvedValue([
    { id: 1, username: 'PSI TEST', level: 'PSI lv.1', active: true },
  ]);
});

describe('catalogue role and editing controls', () => {
  it('ordinary admins see the catalogue and toggle, but no edit, delete or add actions', async () => {
    session.role = 'admin';
    mount(<Defects />);
    await screen.findByText('Test defect');
    expect(screen.getByRole('button', { name: 'Nonaktifkan 320.04' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^(Hapus|Ubah|Tambah) / })).not.toBeInTheDocument();
  });

  it('locks a used code and saves only the edited description, preserving its text', async () => {
    mount(<Defects />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah 320.04' }));
    const dialog = screen.getByRole('dialog');
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Kode FTW')).toHaveAttribute('readonly'),
    );
    fireEvent.change(within(dialog).getByLabelText('Description'), {
      target: { value: ' < 2 mm ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'SIMPAN' }));
    await waitFor(() =>
      expect(api.saveCatalogue).toHaveBeenCalledWith('defects', '320.04', {
        description: ' < 2 mm ',
      }),
    );
    expect(
      await screen.findByText('Disimpan. Tablet menerima perubahan dalam 30 menit.'),
    ).toBeVisible();
  });

  it('gets usage before permanent deletion and keeps the dialog open on server refusal', async () => {
    vi.mocked(api.masterUsage).mockResolvedValue(unused);
    vi.mocked(api.removeMaster).mockRejectedValueOnce(
      new ApiError({ status: 409, code: 'IN_USE', detail: 'Data sedang dipakai; coba lagi.' }),
    );
    mount(<Defects />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus Defect 320.04' }));
    const dialog = screen.getByRole('alertdialog');
    await within(dialog).findByText(/dihapus permanen/);
    expect(api.removeMaster).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'HAPUS' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Data sedang dipakai');
  });

  it('shows the archive notice for used rows, then offers restore through the archive filter', async () => {
    vi.mocked(api.removeMaster).mockResolvedValue({ action: 'archived', usage: used });
    vi.mocked(api.restoreMaster).mockResolvedValue({ restored: true });
    vi.mocked(api.listDefects).mockImplementation((archived) =>
      Promise.resolve(
        archived ? [{ ...defect, active: false, archivedAt: '2026-11-28T00:00:00Z' }] : [defect],
      ),
    );
    mount(<Defects />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus Defect 320.04' }));
    const dialog = screen.getByRole('alertdialog');
    await within(dialog).findByText(/2 submission/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'ARSIPKAN' }));
    expect(await screen.findByText('Diarsipkan.')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Arsip'));
    fireEvent.click(await screen.findByRole('button', { name: 'Pulihkan Defect 320.04' }));
    const restore = screen.getByRole('alertdialog');
    await waitFor(() =>
      expect(within(restore).getByRole('button', { name: 'PULIHKAN' })).toBeEnabled(),
    );
    fireEvent.click(within(restore).getByRole('button', { name: 'PULIHKAN' }));
    expect(await screen.findByText('Dipulihkan (nonaktif).')).toBeVisible();
    expect(api.restoreMaster).toHaveBeenCalledWith('defects', '320.04');
  });

  it('uses the same lifecycle controls for PSI users and hides them from ordinary admins', async () => {
    session.role = 'admin';
    mount(<PsiUsers />);
    await screen.findByText('PSI TEST');
    expect(screen.queryByRole('button', { name: /Hapus/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Arsip'));
    await waitFor(() => expect(api.listPsiUsers).toHaveBeenCalledWith(true));
  });
});

it('role controls are limited to Super Admin and exclude the current account', async () => {
  vi.mocked(api.listAdmins).mockResolvedValue([
    {
      id: 1,
      username: 'self',
      role: 'super_admin',
      active: true,
      createdAt: '',
      lastLoginAt: null,
      lockedUntil: null,
    },
    {
      id: 2,
      username: 'other',
      role: 'admin',
      active: true,
      createdAt: '',
      lastLoginAt: null,
      lockedUntil: null,
    },
  ]);
  mount(<Admins />);
  expect(await screen.findByRole('button', { name: 'Ubah peran other' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Ubah peran self' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'TAMBAH' }));
  expect(within(screen.getByRole('dialog')).getByLabelText('Peran')).toHaveValue('admin');
});

it('changing archiveMissing invalidates the import preview and carries the option through preview and apply', async () => {
  vi.mocked(api.runImport).mockResolvedValue({
    dryRun: true,
    read: 1,
    inserted: 1,
    updated: 0,
    skipped: 0,
    errors: [],
    warnings: [],
    archived: { defects: ['D001'] },
  });
  mount(
    <ImportFlow
      kind="area-map"
      title="Impor"
      accept=".xlsx"
      hint="Katalog"
      onClose={vi.fn()}
      onApplied={vi.fn()}
    />,
  );
  const file = new File(['data'], 'catalogue.xlsx');
  fireEvent.change(screen.getByLabelText('File'), { target: { files: [file] } });
  await screen.findByText('Tidak ada masalah. Tekan Terapkan untuk menyimpan.');
  fireEvent.click(screen.getByLabelText('Arsipkan yang tidak ada di file'));
  expect(screen.getByRole('button', { name: 'Terapkan' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('File'), { target: { files: [file] } });
  await waitFor(() => expect(api.runImport).toHaveBeenLastCalledWith('area-map', file, true, true));
  await screen.findByText('Tidak ada masalah. Tekan Terapkan untuk menyimpan.');
  fireEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
  await waitFor(() =>
    expect(api.runImport).toHaveBeenLastCalledWith('area-map', file, false, true),
  );
});

describe('A5 tab Area Soiling (ADR-027)', () => {
  const soilingArea = { id: 'S05', name: 'TOE CAP', sort: 1, active: true, archivedAt: null };
  const soilingRow = {
    id: 7,
    subAreaId: '320',
    familyId: '51.6',
    soilingAreaId: 'S05',
    sort: 1,
    active: true,
    archivedAt: null,
  };
  beforeEach(() => {
    vi.mocked(api.getAreaMap).mockResolvedValue({
      ...map,
      soilingAreas: [soilingArea],
      soilingMap: [soilingRow],
    });
  });
  const openTab = async () => {
    mount(<Defects />);
    await screen.findByText('Test defect');
    fireEvent.click(screen.getByRole('tab', { name: 'Area Soiling' }));
    return screen.findByRole('region', { name: 'Peta soiling' });
  };

  it('lists the soiling areas and the soiling map with names', async () => {
    const mapTable = await openTab();
    expect(within(mapTable).getByText('320 UPPER PART')).toBeVisible();
    expect(within(mapTable).getByText('51.6 Stitching')).toBeVisible();
    expect(within(mapTable).getByText('TOE CAP')).toBeVisible();
    const areas = screen.getByRole('region', { name: 'Area soiling' });
    expect(within(areas).getByText('S05')).toBeVisible();
  });

  it('lets a Super Admin add a soiling area and a map row', async () => {
    vi.mocked(api.masterUsage).mockResolvedValue(unused);
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Area soiling' }));
    let dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Kode'), { target: { value: 'S20' } });
    fireEvent.change(within(dialog).getByLabelText('Nama (huruf kapital)'), {
      target: { value: 'OUTSOLE EDGE' },
    });
    fireEvent.change(within(dialog).getByLabelText('Urutan'), { target: { value: '3' } });
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'SIMPAN' })).toBeEnabled(),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'SIMPAN' }));
    await waitFor(() =>
      expect(api.saveCatalogue).toHaveBeenCalledWith('soiling-areas', null, {
        id: 'S20',
        name: 'OUTSOLE EDGE',
        sort: 3,
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Peta soiling' }));
    dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Sub-area'), { target: { value: '320' } });
    fireEvent.change(within(dialog).getByLabelText('CTQ'), { target: { value: '51.6' } });
    fireEvent.change(within(dialog).getByLabelText('Area soiling'), { target: { value: 'S05' } });
    fireEvent.change(within(dialog).getByLabelText('Urutan'), { target: { value: '2' } });
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'SIMPAN' })).toBeEnabled(),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'SIMPAN' }));
    await waitFor(() =>
      expect(api.saveCatalogue).toHaveBeenCalledWith('soiling-map', null, {
        subAreaId: '320',
        familyId: '51.6',
        soilingAreaId: 'S05',
        sort: 2,
      }),
    );
  });

  it('edits a map row by its number', async () => {
    vi.mocked(api.masterUsage).mockResolvedValue(unused);
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah 7' }));
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('Aktif')).toBeChecked());
    fireEvent.click(within(dialog).getByLabelText('Aktif'));
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'SIMPAN' })).toBeEnabled(),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'SIMPAN' }));
    await waitFor(() =>
      expect(api.saveCatalogue).toHaveBeenCalledWith('soiling-map', '7', { active: false }),
    );
  });

  it('shows ordinary admins the tables without add, edit or delete', async () => {
    session.role = 'admin';
    await openTab();
    expect(screen.queryByRole('button', { name: /^(Hapus|Ubah|Tambah) / })).not.toBeInTheDocument();
  });
});
