import { useState } from 'react';
import {
  defectQty,
  defectQtyMax,
  formatCount,
  totals,
  type AreaMapEntry,
  type DefectReplacement,
  type InspectionType,
  type MappingIndex,
} from '@m100/shared';
import { Overlay } from '../app/Overlay';
import { useToast } from '../app/toastContext';
import type { PoRow } from '../db/schema';
import { useAppStore, type PoSession } from '../state/store';
import { Button, Dialog, Notice, NumberPad } from '../ui';

function entryKey(entry: AreaMapEntry) {
  return [entry.areaId, entry.subAreaId, entry.familyId, entry.defectId].join('|');
}

export function DefectQtyDialog({
  type,
  po,
  session,
  mapping,
  onClose,
}: {
  type: InspectionType;
  po: PoRow;
  session: PoSession;
  mapping: MappingIndex;
  onClose: () => void;
}) {
  const tap = useAppStore((s) => s.tap);
  const toast = useToast();
  const [version] = useState(() => ({
    sessionId: session.session.id,
    expectedLastSeq: session.events.at(-1)?.seq ?? 0,
  }));
  const existing = session.state.recorded.filter((defect) => defect.inspectionType === type);
  const [area, setArea] = useState(existing[0]?.areaId ?? '');
  const [key, setKey] = useState(existing[0] ? entryKey(existing[0]) : '');
  const [soiling, setSoiling] = useState(existing[0]?.soilingAreaId ?? '');
  const [input, setInput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const areas = new Map(mapping.areas.map(({ id, name }) => [id, name]));
  const options = new Map<string, AreaMapEntry>();
  for (const entry of existing) {
    if (!areas.has(entry.areaId)) areas.set(entry.areaId, entry.areaId);
    if (entry.areaId === area) options.set(entryKey(entry), entry);
  }
  for (const entry of mapping.map) {
    if (entry.areaId === area) options.set(entryKey(entry), entry);
  }

  const entry = options.get(key);
  const soilingAreas = new Map(
    entry
      ? mapping.soilingAreasOf(entry.subAreaId, entry.familyId).map(({ id, name }) => [id, name])
      : [],
  );
  const hasSoiling = soilingAreas.size > 0;
  let hasUnspecified = false;
  for (const defect of existing) {
    if (entryKey(defect) !== key) continue;
    if (!defect.soilingAreaId) hasUnspecified = true;
    else if (!soilingAreas.has(defect.soilingAreaId)) {
      soilingAreas.set(
        defect.soilingAreaId,
        mapping.soilingArea(defect.soilingAreaId)?.name ?? defect.soilingAreaId,
      );
    }
  }
  const selected: DefectReplacement | null =
    entry && (!hasSoiling || soiling || hasUnspecified)
      ? {
          inspectionType: type,
          areaId: entry.areaId,
          subAreaId: entry.subAreaId,
          familyId: entry.familyId,
          defectId: entry.defectId,
          ...(soiling ? { soilingAreaId: soiling } : {}),
        }
      : null;
  const rework = type === 'REWORK';
  const title = rework ? 'INSPECTION REWORK QTY' : 'Qty B-Grade';
  const figures = totals(session.state, po);
  const total = rework ? figures.inspectionReworkQty : figures.qtyBGrade;
  const current = selected ? defectQty(session.state, selected) : 0;
  const mapped = entry && mapping.map.some((candidate) => entryKey(candidate) === key);
  const validSoiling =
    !hasSoiling ||
    (entry &&
      mapping.soilingAreasOf(entry.subAreaId, entry.familyId).some(({ id }) => id === soiling));
  const max = mapped && validSoiling ? defectQtyMax(session.state, po, current) : current;
  const digits = input ?? String(current);
  const qty = Number(digits);
  const reducing = qty < current;
  const valid = selected && qty <= max && qty !== current && !session.state.active;
  const close = () => {
    if (!busy) onClose();
  };

  async function save() {
    if (!valid || !selected || busy) return;
    setBusy(true);
    setError('');
    try {
      if (await tap(po.po, { ...version, type: 'SET_DEFECT_QTY', entry: selected, qty })) {
        toast(`${title} diperbarui.`);
        onClose();
        return;
      }
      setError('Data inspeksi sudah berubah. Buka kembali untuk mengubah jumlah.');
    } catch {
      setError('Jumlah gagal disimpan. Buka kembali dan coba lagi.');
    }
    setBusy(false);
  }

  return (
    <Overlay onDismiss={close}>
      <Dialog title={`Ubah ${title}`} onClose={close} wide>
        <p className="dialog__text">
          Total saat ini {formatCount(total)} {rework ? 'pasang' : 'temuan'}. Pilih defect dan isi
          jumlah barunya.
        </p>
        <div className="defect-correction__fields">
          <label>
            Area
            <select
              value={area}
              disabled={busy}
              onChange={(event) => {
                setArea(event.target.value);
                setKey('');
                setSoiling('');
                setInput(null);
              }}
            >
              <option value="" disabled>
                Pilih area
              </option>
              {[...areas].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {area ? (
            <label>
              Defect
              <select
                value={key}
                disabled={busy}
                onChange={(event) => {
                  const next = event.target.value;
                  setKey(next);
                  setSoiling(
                    existing.find((defect) => entryKey(defect) === next)?.soilingAreaId ?? '',
                  );
                  setInput(null);
                }}
              >
                <option value="" disabled>
                  Pilih defect
                </option>
                {[...options].map(([id, candidate]) => (
                  <option key={id} value={id}>
                    {mapping.subArea(candidate.subAreaId)?.name ?? candidate.subAreaId} ·{' '}
                    {candidate.defectId} {mapping.defect(candidate.defectId)?.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {soilingAreas.size > 0 ? (
            <label>
              Area soiling
              <select
                value={soiling}
                disabled={busy}
                onChange={(event) => {
                  setSoiling(event.target.value);
                  setInput(null);
                }}
              >
                <option value="" disabled={!hasUnspecified}>
                  {hasUnspecified ? 'Tanpa area soiling' : 'Pilih area soiling'}
                </option>
                {[...soilingAreas].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {selected ? (
          <>
            <NumberPad
              label="Jumlah defect yang dipilih"
              min={0}
              max={max}
              value={digits}
              unit={rework ? 'PASANG' : 'TEMUAN'}
              overMessage={`Maksimum ${formatCount(max)} ${rework ? 'pasang' : 'temuan'}`}
              onChange={busy ? undefined : setInput}
            />
            {valid ? (
              <p className="dialog__text">
                Total setelah disimpan {formatCount(total + qty - current)}.
              </p>
            ) : null}
            {reducing && rework ? (
              <Notice tone="warning">
                Pengurangan menghapus pasangan REWORK terbaru yang cocok beserta semua temuannya.
              </Notice>
            ) : null}
            {reducing && !rework ? (
              <Notice tone="warning">
                Pengurangan menghapus temuan B-GRADE terbaru yang cocok. Pasangan ikut terhapus jika
                temuan terakhirnya dihapus.
              </Notice>
            ) : null}
          </>
        ) : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <div className="dialog__actions">
          <Button disabled={busy} onClick={close}>
            BATAL
          </Button>
          <Button
            variant={reducing ? 'danger' : 'primary'}
            disabled={busy || !valid}
            onClick={() => void save()}
          >
            {reducing ? 'HAPUS DAN SIMPAN' : 'SIMPAN'}
          </Button>
        </div>
      </Dialog>
    </Overlay>
  );
}
