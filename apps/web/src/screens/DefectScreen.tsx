/**
 * S6 Defect screen (doc 05 §11): REWORK / B-GRADE (and NO DEFECT for PSI lv.2, ADR-021) above the area grid and
 * END INSPECTION below it; on
 * the right the context line, breadcrumb, drill-down list, the current inspection's history and BACK / HOME /
 * UNDO. END INSPECTION is disabled until the current inspection has at least one defect (AC-06.3).
 *
 * Every tap goes through `store.tap`, which writes to IndexedDB before the state changes (NFR-05); counting comes
 * from `@m100/shared` (BR-01). A defect row flashes in the frame of the tap (AC-07.2, NFR-03); counts, history and
 * the toast follow once the tap is stored.
 */
import { useEffect, useId, useRef, useState } from 'react';
import {
  canAddPair,
  countingMode,
  emptySession,
  findingsOf,
  formatCount,
  sumDefectQty,
  type AreaMapEntry,
  type Classification,
  type InspectionType,
  type RecordedDefect,
} from '@m100/shared';
import { useBackGesture } from '../app/useBackGesture';
import { areaLabels, useMapping } from '../app/mapping';
import { Overlay } from '../app/Overlay';
import { useToast } from '../app/toastContext';
import type { DefectPath, PoRow } from '../db/schema';
import { useAppStore, type TapCommand, type TapResult } from '../state/store';
import {
  AreaGrid,
  Button,
  Dialog,
  BottomBar,
  Breadcrumb,
  Chip,
  CommandButton,
  HistoryRow,
  List,
  Notice,
  OptionRow,
  Pane,
  type Classification as ChipClassification,
  type CommandButtonProps,
} from '../ui';
import {
  NO_PATH,
  areaCounts,
  countWhere,
  crumbs,
  defectCountOf,
  historyKey,
  historyPath,
  levelOf,
  selectFamily,
  selectSubArea,
  selectArea,
  up,
  ftwChoices,
} from './drilldown';
import { NoDefectDialog } from './NoDefectDialog';
import { SoilingDialog } from './SoilingDialog';
import './screens.css';

const CHIP_TONE = {
  MINOR: 'minor',
  MAJOR: 'major',
  CRITICAL: 'critical',
} as const satisfies Record<Classification, ChipClassification>;

/** The chip tone of a category; `null` (no category, ADR-026) has none. */
const toneOf = (c: Classification | null): ChipClassification | null =>
  c === null ? null : CHIP_TONE[c];

/** The history row key of the NO DEFECT pairs; no finding key can look like it. */
const NO_DEFECT_KEY = 'NO_DEFECT';

const TYPE_TONE = { REWORK: 'rework', 'B-GRADE': 'bgrade' } as const satisfies Record<
  InspectionType,
  ChipClassification | 'rework' | 'bgrade'
>;

/** Doc 05 G9. */
function vibrate(): void {
  try {
    if ('vibrate' in navigator) navigator.vibrate(18);
  } catch {
    // Not supported: silent.
  }
}

/** A flash to play once; `n` makes React mount the row again so the animation restarts on every tap. */
interface Flash {
  key: string;
  n: number;
}

export interface DefectScreenProps {
  po: PoRow;
  balance?: number;
}

export function DefectScreen({ po, balance }: DefectScreenProps) {
  const mapping = useMapping();
  const toast = useToast();
  const session = useAppStore((s) => s.sessions[po.po]);
  const savedPath = useAppStore((s) => s.view.defectPath);
  // Sessions opened with the old FTW flow can still have a CTQ in their saved path.
  const path =
    savedPath.areaId && /^\d/.test(savedPath.areaId) ? { ...savedPath, familyId: null } : savedPath;
  const tap = useAppStore((s) => s.tap);
  const setView = useAppStore((s) => s.setView);
  const level = useAppStore((s) => s.auth?.level ?? 'PSI lv.1');
  const [optionFlash, setOptionFlash] = useState<Flash | null>(null);
  const [historyFlash, setHistoryFlash] = useState<Flash | null>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const endHintId = useId();

  const state = session?.state ?? emptySession(countingMode(level));
  const active = state.active;
  const defects = active?.defects ?? [];
  /** AC-06.3: only the current inspection is listed; ended ones stay on Home and in the export. */
  const history = active ? findingsOf(active.defects) : [];
  /**
   * PSI lv.2 (FR-09, ADR-023): while no inspection runs, the session's NO DEFECT pairs (Qty A-Grade) are one
   * history row, always shown (also at 0) so a tap or UNDO is visible; tapping it opens S6a, also at the maximum.
   */
  const noDefectRow = state.mode === 'TAPPED' && !active;
  const [noDefectOpen, setNoDefectOpen] = useState(false);
  /** S6b (ADR-027): the defect tapped whose soiling area is being chosen. */
  const [soilingFor, setSoilingFor] = useState<AreaMapEntry | null>(null);
  /** Why END INSPECTION is disabled, while the inspection has no finding yet (doc 05 §15). */
  const endHint = active !== null && defects.length === 0;

  const go = (defectPath: DefectPath) => {
    // A flash belongs to the list it was tapped in; it must not replay when that list is opened again.
    setOptionFlash(null);
    setView({ defectPath }).catch(console.error);
  };
  const home = () => {
    setView({ screen: 'home', defectPath: NO_PATH }).catch(console.error);
  };
  const back = () => {
    // The back gesture closes S6b first and records nothing (doc 05 §11.3a).
    if (soilingFor) {
      setSoilingFor(null);
      return;
    }
    const next = up(mapping, path);
    if (next) go(next);
    else home();
  };
  useBackGesture(back);

  /** Runs a tap; `then` gets what it did. A refused tap does nothing (the button state already says why). */
  const run = (command: TapCommand, then: (result: TapResult) => void) => {
    tap(po.po, command)
      .then((result) => {
        if (result) then(result);
      })
      .catch(console.error);
  };

  const flashHistory = (key: string) => setHistoryFlash((f) => ({ key, n: (f?.n ?? 0) + 1 }));

  // AC-09.1: the row just changed is scrolled into view.
  useEffect(() => {
    if (!historyFlash) return;
    const row = Array.from(historyRef.current?.children ?? []).find(
      (el) => el instanceof HTMLElement && el.dataset.key === historyFlash.key,
    );
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [historyFlash]);

  const start = (inspection: InspectionType) =>
    run({ type: 'START', inspection }, () => {
      go(NO_PATH);
      toast(`Inspeksi ${inspection} dimulai`);
    });

  // PSI lv.2 only (ADR-021): one A-Grade pair at once, no END INSPECTION.
  const noDefect = () =>
    run({ type: 'NO_DEFECT' }, () => {
      go(NO_PATH);
      flashHistory(NO_DEFECT_KEY);
      toast('No Defect tercatat. A-Grade +1');
    });

  // `endInspection()` refuses an inspection without a finding (AC-06.3), so N is at least 1.
  const end = () =>
    run({ type: 'END' }, ({ before }) => {
      go(NO_PATH);
      toast(`Inspeksi selesai. ${sumDefectQty(before.active?.defects ?? [])} defect tercatat`);
    });

  const undo = () =>
    run({ type: 'UNDO' }, ({ before, after }) => {
      vibrate();
      if (before.undo === 'DEFECT_END') {
        // ADR-029: the PSI lv.2 inspection its defect tap ended is open again, without that defect.
        toast('Defect terakhir dibatalkan');
      } else if (before.undo === 'DEFECT') {
        const last = before.active?.defects.at(-1);
        if (
          last &&
          findingsOf(after.active?.defects ?? []).some((f) => historyKey(f) === historyKey(last))
        ) {
          flashHistory(historyKey(last));
        }
        toast('Defect terakhir dibatalkan');
      } else if (before.undo === 'INSPECTION') {
        go(NO_PATH);
        toast('Inspeksi dibatalkan');
      } else {
        // NO_DEFECT: one tapped pair back; SET_NO_DEFECT: the total before the save (ADR-023).
        if (after.mode === 'TAPPED' && !after.active) flashHistory(NO_DEFECT_KEY);
        toast(
          before.undo === 'SET_NO_DEFECT'
            ? 'Perubahan No Defect dibatalkan'
            : 'No Defect dibatalkan',
        );
      }
    });

  const save = (entry: AreaMapEntry, soilingAreaId?: string) => {
    setOptionFlash((f) => ({ key: entry.defectId, n: (f?.n ?? 0) + 1 }));
    run(
      { type: 'DEFECT', entry, ...(soilingAreaId ? { soilingAreaId } : {}) },
      ({ before, after }) => {
        vibrate();
        const type = before.active?.type ?? 'REWORK';
        if (!after.active) {
          // ADR-029: PSI lv.2 records one defect per inspection; that tap ended it. The area path stays, so
          // after UNDO the PSI picks the right defect at once; the next REWORK / B-GRADE starts at the areas.
          toast('Inspeksi selesai. 1 defect tercatat');
          return;
        }
        flashHistory(historyKey({ ...entry, inspectionType: type, soilingAreaId }));
        toast(type === 'B-GRADE' ? '+1 Defect dan B-Grade' : '+1 Defect');
      },
    );
  };
  /** A defect with soiling areas opens S6b first; any other is recorded at once (doc 05 §11.3a). */
  const record = (entry: AreaMapEntry) => {
    if (mapping.soilingAreasOf(entry.subAreaId, entry.familyId).length > 0) setSoilingFor(entry);
    else save(entry);
  };

  // PSI lv.2 counts pairs with taps, up to the partial quantity or Qty Order (ADR-021).
  const tapped = state.mode === 'TAPPED';
  const room = canAddPair(state, po);
  const commandState = (type: InspectionType): CommandButtonProps['state'] =>
    !active ? (room ? 'idle' : 'disabled') : active.type === type ? 'active' : 'disabled';

  const counts = areaCounts(defects);
  const subAreaModal =
    !!active &&
    !!path.areaId &&
    /^\d/.test(path.areaId) &&
    !path.subAreaId &&
    mapping.subAreasOf(path.areaId).length > 0;

  return (
    <main className="app-screen defect">
      <Pane label="Area inspeksi" className="defect__shoe">
        <div className={tapped ? 'defect__cmds defect__cmds--three' : 'defect__cmds'}>
          <CommandButton
            mode="rework"
            state={commandState('REWORK')}
            onClick={() => start('REWORK')}
          />
          <CommandButton
            mode="bgrade"
            state={commandState('B-GRADE')}
            onClick={() => start('B-GRADE')}
          />
          {tapped ? (
            <CommandButton
              mode="nodefect"
              state={active || !room ? 'disabled' : 'idle'}
              onClick={noDefect}
            />
          ) : null}
        </div>
        {tapped && !active && !room ? (
          <Notice tone="warning">
            Qty Inspection sudah {formatCount(po.partial?.qty ?? po.orderQty)} pasang, maksimum PO
            ini. Tidak bisa menambah pasang lagi.
          </Notice>
        ) : null}
        <div className="defect__areas">
          <AreaGrid
            areas={mapping.areas}
            selectedId={active ? path.areaId : null}
            counts={counts}
            disabled={!active}
            labelOf={(area) =>
              /^\d/.test(area.id)
                ? `${area.id} ${area.name}`
                : areaLabels([area.id], mapping).toUpperCase()
            }
            onSelect={(id) => go(selectArea(mapping, id))}
          />
        </div>
        <CommandButton
          mode="end"
          // AC-06.3: disabled until the inspection has a finding; `endInspection()` refuses it too.
          state={active && defects.length > 0 ? 'idle' : 'disabled'}
          className="defect__end"
          aria-describedby={endHint ? endHintId : undefined}
          onClick={end}
        />
        {endHint ? (
          <p id={endHintId} className="defect__end-hint">
            {tapped
              ? // ADR-029: the defect tap of PSI lv.2 ends the inspection.
                'Pilih 1 defect; inspeksi selesai otomatis.'
              : 'Catat minimal 1 defect sebelum END INSPECTION.'}
          </p>
        ) : null}
      </Pane>

      <section className="defect__side" aria-label="Input defect">
        <div className="defect__ctx">
          <p className="defect__po">
            {active ? <Chip tone={TYPE_TONE[active.type]} /> : null}
            <span>
              <span className="defect__mono">PO {po.po}</span> · {po.article} · {po.model}
              {balance !== undefined ? <> · BALANCE CHECKING {formatCount(balance)}</> : null}
            </span>
          </p>
          {active && path.areaId ? (
            <Breadcrumb
              items={crumbs(mapping, path).map((c) => ({
                label: c.label,
                onClick: () => go(c.path),
              }))}
            />
          ) : null}
        </div>

        <DrillDown
          // A new level starts at the top; the same level keeps its scroll position (FR-07.3).
          key={`${path.areaId}|${path.subAreaId}|${path.familyId}|${!!active}`}
          active={!!active}
          tapped={tapped}
          path={path}
          defects={defects}
          flash={optionFlash}
          onPath={go}
          onDefect={record}
        />

        <section className="defect__hist" aria-label="Riwayat defect">
          <HistoryRow head />
          <div className="defect__hist-body" role="list" ref={historyRef}>
            {noDefectRow ? (
              <div
                key={
                  historyFlash?.key === NO_DEFECT_KEY
                    ? `${NO_DEFECT_KEY}#${historyFlash.n}`
                    : NO_DEFECT_KEY
                }
                role="listitem"
                data-key={NO_DEFECT_KEY}
              >
                <HistoryRow
                  no={1}
                  name="NO DEFECT"
                  path="A-Grade"
                  qty={state.noDefect}
                  flash={historyFlash?.key === NO_DEFECT_KEY}
                  onClick={() => setNoDefectOpen(true)}
                />
              </div>
            ) : history.length === 0 ? (
              <p className="defect__hist-empty">Belum ada defect tercatat untuk inspeksi ini.</p>
            ) : (
              history.map((f, i) => {
                const key = historyKey(f);
                const flashing = historyFlash?.key === key;
                const defect = mapping.defect(f.defectId);
                return (
                  <div
                    key={flashing ? `${key}#${historyFlash.n}` : key}
                    role="listitem"
                    data-key={key}
                  >
                    <HistoryRow
                      no={i + 1}
                      name={defect?.name ?? f.defectId}
                      code={/^\d/.test(f.defectId) ? f.defectId : undefined}
                      description={defect?.description}
                      path={historyPath(mapping, f)}
                      classification={(defect && toneOf(defect.classification)) ?? undefined}
                      qty={f.qty}
                      flash={flashing}
                    />
                  </div>
                );
              })
            )}
          </div>
        </section>

        <BottomBar
          label="Navigasi input defect"
          className="defect__bar"
          items={[
            { label: 'BACK', icon: 'back', onClick: back },
            { label: 'HOME', icon: 'home', onClick: home },
            { label: 'UNDO', icon: 'undo', onClick: undo, disabled: !state.undo },
          ]}
        />
      </section>
      {subAreaModal && path.areaId ? (
        <Overlay onDismiss={() => go(NO_PATH)}>
          <Dialog
            title={mapping.area(path.areaId)?.name ?? path.areaId}
            onClose={() => go(NO_PATH)}
          >
            <List>
              {mapping.subAreasOf(path.areaId).map((sub) => (
                <OptionRow
                  key={sub.id}
                  kind="nav"
                  title={sub.name}
                  code={sub.id}
                  sub={`${defectCountOf(mapping, sub.id)} defect`}
                  count={countWhere(defects, { subAreaId: sub.id }) || undefined}
                  onClick={() => go(selectSubArea(mapping, path.areaId!, sub.id))}
                />
              ))}
            </List>
            <Button onClick={() => go(NO_PATH)}>BATAL</Button>
          </Dialog>
        </Overlay>
      ) : null}
      {soilingFor && active ? (
        <SoilingDialog
          entry={soilingFor}
          defect={mapping.defect(soilingFor.defectId)}
          areas={mapping.soilingAreasOf(soilingFor.subAreaId, soilingFor.familyId)}
          defects={defects}
          onChoose={(soilingAreaId) => {
            const entry = soilingFor;
            setSoilingFor(null);
            save(entry, soilingAreaId);
          }}
          onClose={() => setSoilingFor(null)}
        />
      ) : null}
      {noDefectOpen && noDefectRow ? (
        <NoDefectDialog
          po={po}
          state={state}
          onClose={() => setNoDefectOpen(false)}
          onSaved={() => flashHistory(NO_DEFECT_KEY)}
        />
      ) : null}
    </main>
  );
}

interface DrillDownProps {
  active: boolean;
  /** PSI lv.2 counts pairs with NO DEFECT (ADR-021); PSI lv.1 enters Qty Inspection on Home. */
  tapped: boolean;
  path: DefectPath;
  defects: readonly RecordedDefect[];
  flash: Flash | null;
  onPath: (path: DefectPath) => void;
  onDefect: (entry: AreaMapEntry) => void;
}

/** The drill-down list (doc 05 §11.3), or the hint of the level it can't show yet. */
function DrillDown({ active, tapped, path, defects, flash, onPath, onDefect }: DrillDownProps) {
  const mapping = useMapping();
  const { areaId, subAreaId, familyId } = path;
  const level = active ? levelOf(path) : 0;

  let content;
  if (!active) {
    content = (
      <Hint
        title="Mulai inspeksi"
        text={
          tapped
            ? 'Pilih REWORK atau B-GRADE untuk mengaktifkan area dan defect, atau NO DEFECT untuk pasang tanpa defect.'
            : 'Pilih REWORK atau B-GRADE untuk mengaktifkan area dan defect. Pasang tanpa defect tidak perlu ditekan; isi QTY INSPECTION di Home.'
        }
      />
    );
  } else if (level === 0 || !areaId) {
    content = (
      <Hint
        title="Pilih area"
        text="Sentuh salah satu area di sebelah kiri. Defect yang tercatat ditandai angka biru."
      />
    );
  } else if (level === 1 || !subAreaId) {
    content = /^\d/.test(areaId) ? (
      <Hint title="Pilih sub-area" text="Pilih sub-area pada dialog." />
    ) : (
      <List>
        {mapping.subAreasOf(areaId).map((s) => (
          <OptionRow
            key={s.id}
            kind="nav"
            title={s.name}
            sub={`${defectCountOf(mapping, s.id)} defect`}
            count={countWhere(defects, { subAreaId: s.id }) || undefined}
            onClick={() => onPath(selectSubArea(mapping, areaId, s.id))}
          />
        ))}
      </List>
    );
  } else if (!/^\d/.test(areaId) && !familyId) {
    content = (
      <List>
        {mapping.familiesOf(subAreaId).map((f) => (
          <OptionRow
            key={f.id}
            kind="nav"
            title={f.name}
            code={/^\d/.test(f.id) ? f.id : undefined}
            sub={`${mapping.defectsOf(subAreaId, f.id).length} defect`}
            count={countWhere(defects, { subAreaId, familyId: f.id }) || undefined}
            onClick={() => onPath(selectFamily(path, f.id))}
          />
        ))}
      </List>
    );
  } else {
    const choices = /^\d/.test(areaId)
      ? ftwChoices(mapping, areaId, subAreaId)
      : familyId
        ? mapping.defectsOf(subAreaId, familyId).map((defect) => ({
            defect,
            entry: { areaId, subAreaId, familyId, defectId: defect.id },
          }))
        : [];
    content = (
      <List>
        {choices.map(({ defect, entry }) => {
          const flashing = flash?.key === defect.id;
          return (
            <OptionRow
              key={flashing ? `${defect.id}#${flash.n}` : defect.id}
              kind="defect"
              title={defect.name}
              code={/^\d/.test(defect.id) ? defect.id : undefined}
              sub={defect.description ?? undefined}
              classification={toneOf(defect.classification) ?? undefined}
              qty={countWhere(defects, entry)}
              flash={flashing}
              onClick={() => onDefect(entry)}
            />
          );
        })}
      </List>
    );
  }

  return (
    <div className="defect__pick" aria-label="Pilihan" role="region">
      {content}
    </div>
  );
}

function Hint({ title, text }: { title: string; text: string }) {
  return (
    <div className="defect__hint">
      <b>{title}</b>
      <span>{text}</span>
    </div>
  );
}
