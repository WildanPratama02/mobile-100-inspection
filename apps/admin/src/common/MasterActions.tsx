import { useState } from 'react';
import { Button, Chip } from '@m100/ui';
import * as api from '../api/endpoints';
import type { Archived, MasterEntity } from '../api/types';
import { useSuperAdmin } from '../app/session';
import { ConfirmDialog } from './ConfirmDialog';
import { CheckField } from './fields';
import { LoadError, Loading } from './StateView';
import { useToast } from './toast';
import { asApiError, useResource } from './useResource';
import type { ApiError } from '../api/client';

export function ArchiveFilter({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return <CheckField label="Arsip" checked={value} onChange={onChange} />;
}

export function MasterState({ row }: { row: Archived & { active: boolean } }) {
  return row.archivedAt ? <Chip tone="neutral">Arsip</Chip> : <>{row.active ? 'Ya' : 'Tidak'}</>;
}

/** Shared A2-A5 lifecycle actions; usage is fetched afresh each time the delete dialog opens. */
export function MasterActions({
  entity,
  id,
  name,
  row,
  onChanged,
}: {
  entity: MasterEntity;
  id: string | number;
  name: string;
  row: Archived;
  onChanged: () => void;
}) {
  const allowed = useSuperAdmin();
  const [action, setAction] = useState<'delete' | 'restore' | null>(null);
  if (!allowed) return null;
  return (
    <>
      <Button
        size="sm"
        variant={row.archivedAt ? 'secondary' : 'danger'}
        aria-label={`${row.archivedAt ? 'Pulihkan' : 'Hapus'} ${name}`}
        onClick={() => setAction(row.archivedAt ? 'restore' : 'delete')}
      >
        {row.archivedAt ? 'PULIHKAN' : 'HAPUS'}
      </Button>
      {action ? (
        <LifecycleDialog
          entity={entity}
          id={id}
          name={name}
          action={action}
          onClose={() => setAction(null)}
          onChanged={() => {
            setAction(null);
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}

function LifecycleDialog({
  entity,
  id,
  name,
  action,
  onClose,
  onChanged,
}: {
  entity: MasterEntity;
  id: string | number;
  name: string;
  action: 'delete' | 'restore';
  onClose: () => void;
  onChanged: () => void;
}) {
  const usage = useResource(
    () => (action === 'delete' ? api.masterUsage(entity, id) : Promise.resolve(null)),
    `${entity}:${id}:${action}`,
  );
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const archive = usage.data?.inUse;
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      if (action === 'restore') {
        await api.restoreMaster(entity, id);
        toast('Dipulihkan (nonaktif).');
      } else {
        const result = await api.removeMaster(entity, id);
        toast(result.action === 'deleted' ? 'Dihapus.' : 'Diarsipkan.');
      }
      onChanged();
    } catch (e) {
      setError(asApiError(e));
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog
      title={`${action === 'restore' ? 'Pulihkan' : archive ? 'Arsipkan' : 'Hapus'} ${name}`}
      confirmLabel={action === 'restore' ? 'PULIHKAN' : archive ? 'ARSIPKAN' : 'HAPUS'}
      danger={action === 'delete'}
      busy={busy}
      error={error}
      confirmDisabled={usage.state !== 'ok'}
      onCancel={onClose}
      onConfirm={() => void confirm()}
    >
      {usage.state === 'loading' ? (
        <Loading />
      ) : usage.state === 'error' ? (
        <LoadError error={usage.error} onRetry={usage.reload} />
      ) : action === 'restore' ? (
        <p>Pulihkan {name}? Data kembali ke daftar dalam keadaan nonaktif.</p>
      ) : archive ? (
        <p>
          {name} dipakai oleh {usage.data?.submissions ?? 0} submission. Data tidak dihapus, tetapi
          diarsipkan: tidak muncul di tablet dan daftar, tetap tampil di submission lama. Bisa
          dipulihkan.
          {usage.data?.revisions ? ` Juga dipakai oleh ${usage.data.revisions} revisi.` : ''}
          {usage.data?.masterRows ? ` Juga dipakai oleh ${usage.data.masterRows} data master.` : ''}
        </p>
      ) : (
        <p>Hapus {name}? Data ini belum pernah dipakai dan akan dihapus permanen.</p>
      )}
    </ConfirmDialog>
  );
}
