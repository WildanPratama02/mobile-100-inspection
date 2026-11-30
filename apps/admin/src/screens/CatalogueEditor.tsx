import { useState } from 'react';
import * as api from '../api/endpoints';
import type { ApiError } from '../api/client';
import type { AdminAreaMap, AdminDefect, MasterEntity } from '../api/types';
import { CheckField, SelectInput, TextField } from '../common/fields';
import { FormDialog } from '../common/FormDialog';
import { LoadError, Loading } from '../common/StateView';
import { SAVED_MASTER, useToast } from '../common/toast';
import { asApiError, useResource } from '../common/useResource';

export type CatalogueRow = {
  id: string;
  active?: boolean;
  archivedAt?: string | null;
  [key: string]: string | number | boolean | null | undefined;
};
interface Field {
  key: string;
  label: string;
  number?: boolean;
  nullable?: boolean;
  options?: { value: string; label: string }[];
}
// eslint-disable-next-line react-refresh/only-export-components
export const CATEGORY_OPTIONS = [
  { value: 'MINOR', label: 'MINOR - AQL 2.5' },
  { value: 'MAJOR', label: 'MAJOR - AQL 1.5' },
  { value: 'CRITICAL', label: 'CRITICAL - AQL 0' },
];

function fieldsFor(
  entity: MasterEntity,
  map: AdminAreaMap,
  defects: AdminDefect[],
  soilingAreas: { id: string; name: string }[],
): Field[] {
  const options = (rows: { id: string; name: string }[]) =>
    rows.map((r) => ({ value: r.id, label: `${r.id} ${r.name}` }));
  const code = { key: 'id', label: entity === 'defects' ? 'Kode FTW' : 'Kode' };
  const name = { key: 'name', label: 'Nama' };
  const sort = { key: 'sort', label: 'Urutan', number: true };
  const area = { key: 'areaId', label: 'Area', options: options(map.areas) };
  const ctq = { key: 'ctqCode', label: 'CTQ', options: options(map.families) };
  const defect = { key: 'defectId', label: 'Defect FTW', options: options(defects) };
  switch (entity) {
    case 'areas':
      return [code, name, sort];
    case 'sub-areas':
      return [code, area, name, sort];
    case 'ctq':
      return [code, { key: 'name', label: 'Klasifikasi CTQ' }];
    case 'defects':
      return [
        code,
        name,
        { key: 'description', label: 'Description', nullable: true },
        { key: 'classification', label: 'Kategori', nullable: true, options: CATEGORY_OPTIONS },
        ctq,
      ];
    case 'area-map':
      return [
        code,
        area,
        { key: 'subAreaId', label: 'Sub-area', options: options(map.subAreas) },
        { ...ctq, key: 'familyId' },
        defect,
      ];
    case 'legacy-map':
      return [{ key: 'legacyDefectId', label: 'Kode lama D###' }, defect];
    // ADR-027: names in upper case, as the owner's list.
    case 'soiling-areas':
      return [code, { key: 'name', label: 'Nama (huruf kapital)' }, sort];
    case 'soiling-map':
      return [
        { key: 'subAreaId', label: 'Sub-area', options: options(map.subAreas) },
        { key: 'familyId', label: 'CTQ', options: options(map.families) },
        { key: 'soilingAreaId', label: 'Area soiling', options: options(soilingAreas) },
        sort,
      ];
    default:
      return [];
  }
}

export function CatalogueEditor({
  entity,
  title,
  row,
  map,
  defects,
  soilingAreas = [],
  onClose,
  onSaved,
}: {
  entity: MasterEntity;
  title: string;
  row: CatalogueRow | null;
  map: AdminAreaMap;
  defects: AdminDefect[];
  soilingAreas?: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const fields = fieldsFor(entity, map, defects, soilingAreas);
  const initial = Object.fromEntries(
    fields.map((f) => [f.key, String(row?.[f.key] ?? (f.number ? 0 : ''))]),
  );
  const [values, setValues] = useState(initial);
  const [active, setActive] = useState(row?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const toast = useToast();
  const usage = useResource(
    () => (row ? api.masterUsage(entity, row.id) : Promise.resolve(null)),
    `${entity}:${row?.id ?? 'new'}`,
  );
  const changed = fields.filter((f) => values[f.key] !== initial[f.key]);
  const dirty = changed.length > 0 || active !== (row?.active ?? true);
  const invalid = fields.some(
    (f) =>
      (!f.nullable && !values[f.key]?.trim()) ||
      (f.number && (!/^\d+$/.test(values[f.key] ?? '') || Number(values[f.key]) > 1000000)),
  );
  const submit = async () => {
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = Object.fromEntries(
      (row ? changed : fields).map((f) => [
        f.key,
        f.number ? Number(values[f.key]) : f.nullable && !values[f.key] ? null : values[f.key],
      ]),
    );
    if (row && entity !== 'legacy-map' && active !== row.active) body.active = active;
    try {
      await api.saveCatalogue(entity, row?.id ?? null, body);
      toast(SAVED_MASTER);
      onSaved();
    } catch (e) {
      setError(asApiError(e));
      setBusy(false);
    }
  };
  return (
    <FormDialog
      title={`${row ? 'Ubah' : 'Tambah'} ${title}${row ? `: ${row.id}` : ''}`}
      dirty={dirty}
      busy={busy}
      error={error}
      submitDisabled={invalid || !dirty || usage.state !== 'ok'}
      onSubmit={() => void submit()}
      onClose={onClose}
      wide
    >
      {usage.state === 'loading' ? (
        <Loading />
      ) : usage.state === 'error' ? (
        <LoadError error={usage.error} onRetry={usage.reload} />
      ) : null}
      {fields.map((f) => {
        const locked =
          !!row &&
          (f.key === 'id' || f.key === 'legacyDefectId') &&
          (usage.state !== 'ok' || !!usage.data?.inUse);
        return f.options ? (
          <SelectInput
            key={f.key}
            label={f.label}
            value={values[f.key] ?? ''}
            onChange={(v) => setValues((old) => ({ ...old, [f.key]: v }))}
            emptyLabel={f.nullable ? 'Tanpa kategori' : 'Pilih'}
            options={f.options}
          />
        ) : (
          <TextField
            key={f.key}
            label={f.label}
            value={values[f.key] ?? ''}
            readOnly={locked}
            hint={locked ? 'Kode tidak bisa diubah karena sudah dipakai submission.' : undefined}
            inputMode={f.number ? 'numeric' : undefined}
            onChange={(v) => setValues((old) => ({ ...old, [f.key]: v }))}
          />
        );
      })}
      {row && entity !== 'legacy-map' ? (
        <CheckField label="Aktif" checked={active} onChange={setActive} />
      ) : null}
    </FormDialog>
  );
}
