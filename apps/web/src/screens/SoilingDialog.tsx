/**
 * S6b — the soiling area modal (doc 05 §11.3a, ADR-027): opens on a tap of a defect whose sub-area and CTQ have
 * soiling areas. A soiling area records one finding with it; BATAL, the back gesture or a tap outside record nothing.
 */
import {
  sumDefectQty,
  type AreaMapEntry,
  type Defect,
  type RecordedDefect,
  type SoilingArea,
} from '@m100/shared';
import { Overlay } from '../app/Overlay';
import { Button, CountBadge, Dialog } from '../ui';
import './screens.css';

export interface SoilingDialogProps {
  entry: AreaMapEntry;
  defect: Defect | undefined;
  areas: readonly SoilingArea[];
  /** The active inspection's defects, for the count of this defect on each soiling area. */
  defects: readonly RecordedDefect[];
  onChoose: (soilingAreaId: string) => void;
  onClose: () => void;
}

export function SoilingDialog({
  entry,
  defect,
  areas,
  defects,
  onChoose,
  onClose,
}: SoilingDialogProps) {
  const name = defect?.name ?? entry.defectId;
  const sub = [defect?.description, /^\d/.test(entry.defectId) ? entry.defectId : null]
    .filter(Boolean)
    .join(' · ');
  const countOf = (soilingAreaId: string) =>
    sumDefectQty(
      defects.filter(
        (d) =>
          d.areaId === entry.areaId &&
          d.subAreaId === entry.subAreaId &&
          d.defectId === entry.defectId &&
          d.soilingAreaId === soilingAreaId,
      ),
    );
  return (
    <Overlay onDismiss={onClose}>
      <Dialog title={name} onClose={onClose} wide className="soiling">
        {sub ? <p className="soiling__sub">{sub}</p> : null}
        <p className="soiling__ask">Pilih area soiling</p>
        <div className="soiling__grid" role="group" aria-label="Area soiling">
          {areas.map((area) => {
            const count = countOf(area.id);
            return (
              <button
                key={area.id}
                type="button"
                className="soiling__area"
                onClick={() => onChoose(area.id)}
                aria-label={count > 0 ? `${area.name}, ${count} tercatat` : area.name}
              >
                <span>{area.name}</span>
                <CountBadge value={count} />
              </button>
            );
          })}
        </div>
        <Button onClick={onClose}>BATAL</Button>
      </Dialog>
    </Overlay>
  );
}
