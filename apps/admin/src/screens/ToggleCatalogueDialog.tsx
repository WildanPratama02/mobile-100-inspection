import { useState } from 'react';
import type { ApiError } from '../api/client';
import * as api from '../api/endpoints';
import type { AdminDefect, AdminMapRow } from '../api/types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { SAVED_MASTER, useToast } from '../common/toast';
import { asApiError } from '../common/useResource';
export type Toggle =
  { kind: 'defect'; row: AdminDefect } | { kind: 'map'; row: AdminMapRow; label: string };
export function ToggleDialog({
  toggle,
  onClose,
  onSaved,
}: {
  toggle: Toggle;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const active = !toggle.row.active;
  const target = toggle.kind === 'defect' ? `${toggle.row.id} ${toggle.row.name}` : toggle.label;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      if (toggle.kind === 'defect') await api.updateDefect(toggle.row.id, active);
      else await api.updateMapRow(toggle.row.id, active);
      toast(SAVED_MASTER);
      onSaved();
    } catch (e) {
      setError(asApiError(e));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={active ? 'Aktifkan' : 'Nonaktifkan'}
      confirmLabel={active ? 'AKTIFKAN' : 'NONAKTIFKAN'}
      danger={!active}
      busy={busy}
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      <p>
        {active ? 'Aktifkan' : 'Nonaktifkan'} <b>{target}</b>?{' '}
        {active
          ? 'Tablet akan menampilkannya lagi.'
          : 'Tablet tidak menampilkannya lagi; submission lama tidak berubah.'}
      </p>
    </ConfirmDialog>
  );
}
