import { useState } from 'react';
import {
  formatTime,
  type AreaMapEntry,
  type DefectReplacement,
  type DefectRow,
  type InspectionType,
  type MappingIndex,
  type RecordedDefect,
} from '@m100/shared';
import { Overlay } from '../app/Overlay';
import { Button, Dialog, Notice } from '../ui';

type EditableDefect = RecordedDefect & { seq: number };

interface Props {
  row: DefectRow;
  recorded: readonly RecordedDefect[];
  activeSeq?: number;
  mapping: MappingIndex;
  onClose: () => void;
  onApply: (seq: number, replacement: DefectReplacement | null) => Promise<boolean>;
}

function entryKey(entry: AreaMapEntry): string {
  return [entry.areaId, entry.subAreaId, entry.familyId, entry.defectId].join('|');
}

export function DefectCorrectionDialog(props: Props) {
  const { row, recorded } = props;
  const matching = recorded.filter(
    (defect): defect is EditableDefect =>
      defect.seq !== undefined &&
      defect.defectId === row.defectId &&
      defect.soilingAreaId === row.soilingAreaId,
  );
  const [seq, setSeq] = useState(matching[0]?.seq);
  const selected = matching.find((defect) => defect.seq === seq);
  if (!selected) return null;

  return (
    <CorrectionForm
      key={selected.seq}
      {...props}
      matching={matching}
      selected={selected}
      onSelect={setSeq}
    />
  );
}

function CorrectionForm({
  matching,
  selected,
  recorded,
  activeSeq,
  mapping,
  onSelect,
  onClose,
  onApply,
}: Props & {
  matching: EditableDefect[];
  selected: EditableDefect;
  onSelect: (seq: number) => void;
}) {
  const currentEntry = entryKey(selected);
  const [area, setArea] = useState(selected.areaId);
  const [choice, setChoice] = useState(currentEntry);
  const [type, setType] = useState(selected.inspectionType);
  const [soiling, setSoiling] = useState(selected.soilingAreaId ?? '');
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const entries = mapping.map.filter((entry) => entry.areaId === area);
  if (area === selected.areaId && !entries.some((entry) => entryKey(entry) === currentEntry)) {
    entries.unshift(selected);
  }
  const entry = entries.find((candidate) => entryKey(candidate) === choice);
  const soilingAreas = entry ? mapping.soilingAreasOf(entry.subAreaId, entry.familyId) : [];
  const originalSoiling = choice === currentEntry ? selected.soilingAreaId : undefined;
  const changed =
    choice !== currentEntry ||
    type !== selected.inspectionType ||
    soiling !== (selected.soilingAreaId ?? '');
  const allowed = entry && (soilingAreas.length === 0 || soiling !== '' || choice === currentEntry);
  const siblings = recorded.some(
    (defect) => defect.seq !== selected.seq && defect.inspectionSeq === selected.inspectionSeq,
  );
  const closesPair = !siblings && selected.inspectionSeq !== activeSeq;
  const nameOf = (defectId: string) => mapping.defect(defectId)?.name ?? defectId;
  const close = () => {
    if (!busy) onClose();
  };

  const save = async (replacement: DefectReplacement | null) => {
    setBusy(true);
    setError('');
    try {
      if (await onApply(selected.seq, replacement)) return;
      setError('Data inspeksi sudah berubah. Buka kembali temuan ini.');
    } catch {
      setError('Perubahan gagal disimpan. Buka kembali temuan dan coba lagi.');
    }
    setBusy(false);
  };

  return (
    <Overlay onDismiss={close}>
      <Dialog
        title={deleting ? 'Hapus temuan defect?' : 'Ubah atau hapus defect'}
        onClose={close}
        wide
        role={deleting ? 'alertdialog' : 'dialog'}
      >
        {deleting ? (
          <>
            <p className="dialog__text">
              {nameOf(selected.defectId)} · {selected.inspectionType}
            </p>
            {closesPair ? (
              <p className="dialog__text">
                Ini temuan terakhir pada pasangan ini. Menghapusnya juga menghapus satu pasangan{' '}
                {selected.inspectionType}.
              </p>
            ) : null}
          </>
        ) : (
          <div className="defect-correction__fields">
            {matching.length > 1 ? (
              <label>
                Temuan
                <select
                  value={selected.seq}
                  disabled={busy}
                  onChange={(event) => onSelect(Number(event.target.value))}
                >
                  {matching.map((defect, i) => (
                    <option key={defect.seq} value={defect.seq}>
                      {i + 1}. {defect.inspectionType} ·{' '}
                      {mapping.subArea(defect.subAreaId)?.name ?? defect.subAreaId} ·{' '}
                      {formatTime(defect.at)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              Jenis inspeksi
              <select
                value={type}
                disabled={busy}
                onChange={(event) => setType(event.target.value as InspectionType)}
              >
                <option value="REWORK">REWORK</option>
                <option value="B-GRADE">B-GRADE</option>
              </select>
            </label>
            {siblings && type !== selected.inspectionType ? (
              <p className="dialog__text">
                Jenis baru berlaku untuk semua temuan pada pasangan ini.
              </p>
            ) : null}
            <label>
              Area
              <select
                value={area}
                disabled={busy}
                onChange={(event) => {
                  setArea(event.target.value);
                  setChoice('');
                  setSoiling('');
                }}
              >
                {!mapping.areas.some(({ id }) => id === selected.areaId) ? (
                  <option value={selected.areaId}>{selected.areaId}</option>
                ) : null}
                {mapping.areas.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Defect
              <select
                value={choice}
                disabled={busy}
                onChange={(event) => {
                  const key = event.target.value;
                  setChoice(key);
                  setSoiling(key === currentEntry ? (selected.soilingAreaId ?? '') : '');
                }}
              >
                <option value="" disabled>
                  Pilih defect
                </option>
                {entries.map((candidate) => (
                  <option key={entryKey(candidate)} value={entryKey(candidate)}>
                    {mapping.subArea(candidate.subAreaId)?.name ?? candidate.subAreaId} ·{' '}
                    {candidate.defectId} {nameOf(candidate.defectId)}
                  </option>
                ))}
              </select>
            </label>
            {soilingAreas.length > 0 || originalSoiling ? (
              <label>
                Area soiling
                <select
                  value={soiling}
                  disabled={busy}
                  onChange={(event) => setSoiling(event.target.value)}
                >
                  <option value="" disabled>
                    Pilih area soiling
                  </option>
                  {originalSoiling && !soilingAreas.some(({ id }) => id === originalSoiling) ? (
                    <option value={originalSoiling}>
                      {mapping.soilingArea(originalSoiling)?.name ?? originalSoiling}
                    </option>
                  ) : null}
                  {soilingAreas.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        )}
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <div className="dialog__actions defect-correction__actions">
          <Button disabled={busy} onClick={deleting ? () => setDeleting(false) : close}>
            BATAL
          </Button>
          {deleting ? (
            <Button variant="danger" disabled={busy} onClick={() => void save(null)}>
              HAPUS
            </Button>
          ) : (
            <>
              <Button variant="danger" disabled={busy} onClick={() => setDeleting(true)}>
                HAPUS DEFECT
              </Button>
              <Button
                variant="primary"
                disabled={busy || !changed || !allowed}
                onClick={() =>
                  entry &&
                  void save({
                    areaId: entry.areaId,
                    subAreaId: entry.subAreaId,
                    familyId: entry.familyId,
                    defectId: entry.defectId,
                    inspectionType: type,
                    ...(soiling ? { soilingAreaId: soiling } : {}),
                  })
                }
              >
                SIMPAN
              </Button>
            </>
          )}
        </div>
      </Dialog>
    </Overlay>
  );
}
