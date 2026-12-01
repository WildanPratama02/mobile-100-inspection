/**
 * S10 SHAS viewer (doc 05 §14a, ADR-028): the PO's SHAS from IndexedDB, drawn by pdf.js, with page and zoom
 * buttons. A PO whose SHAS is not downloaded yet is asked for first (online only). Opening, paging and closing record
 * nothing in the session (AC-18.5).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Overlay } from '../app/Overlay';
import { useBackGesture } from '../app/useBackGesture';
import { useAppStoreApi } from '../state/store';
import { openPdf as defaultOpenPdf, type OpenPdf, type PdfDocument } from '../shas/pdfRenderer';
import { shasOfPo } from '../shas/shasChecker';
import { useShasContext } from '../shas/useShas';
import { Button, Dialog, Notice } from '../ui';

/** Zoom steps of the viewer (doc 05 §14a). */
const SHAS_ZOOMS = [1, 1.5, 2, 3] as const;

export interface ShasViewerDialogProps {
  po: string;
  onClose: () => void;
  /** Tests give a fake; the app uses pdf.js. */
  openPdf?: OpenPdf;
}

type Loaded =
  | { kind: 'loading' }
  | { kind: 'offline' }
  | { kind: 'broken' }
  | { kind: 'none' }
  | { kind: 'ready'; doc: PdfDocument; serviceIdentifier: string; fileName: string };

export function ShasViewerDialog({ po, onClose, openPdf = defaultOpenPdf }: ShasViewerDialogProps) {
  const db = useAppStoreApi().db;
  const { checker } = useShasContext();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLDivElement>(null);
  useBackGesture(onClose);

  useEffect(() => {
    let current = true;
    let opened: PdfDocument | null = null;
    void (async () => {
      let shas = await shasOfPo(db, po);
      if (shas.state === 'unknown' && checker) {
        try {
          await checker.checkPo(po);
        } catch {
          if (current) setLoaded({ kind: 'offline' });
          return;
        }
        shas = await shasOfPo(db, po);
      }
      if (!current) return;
      if (shas.state === 'none') return setLoaded({ kind: 'none' });
      if (shas.state === 'unknown') return setLoaded({ kind: 'offline' });
      try {
        opened = await openPdf(shas.file.blob);
      } catch (error) {
        console.error(error);
        if (current) setLoaded({ kind: 'broken' });
        return;
      }
      if (!current) return opened.destroy();
      setPage(1);
      setZoom(0);
      setLoaded({
        kind: 'ready',
        doc: opened,
        serviceIdentifier: shas.link.serviceIdentifier,
        fileName: shas.file.fileName,
      });
    })();
    return () => {
      current = false;
      opened?.destroy();
    };
  }, [db, po, checker, openPdf, attempt]);

  const draw = useCallback(() => {
    if (loaded.kind !== 'ready' || !canvas.current || !area.current) return;
    const width = area.current.clientWidth;
    loaded.doc.render(page, canvas.current, width, SHAS_ZOOMS[zoom]!).catch((error: unknown) => {
      console.error(error);
      setLoaded({ kind: 'broken' });
    });
  }, [loaded, page, zoom]);
  useLayoutEffect(draw, [draw]);

  const ready = loaded.kind === 'ready' ? loaded : null;
  return (
    <Overlay onDismiss={onClose}>
      <Dialog wide title="SHAS" onClose={onClose} className="shas-viewer">
        <p className="shas-viewer__head">
          <span className="shas-viewer__po">{po}</span>
          {ready ? (
            <>
              {' · '}
              <span>{ready.serviceIdentifier}</span>
              {' · '}
              <span className="shas-viewer__file">{ready.fileName}</span>
            </>
          ) : null}
        </p>
        <div className="shas-viewer__page" ref={area}>
          {loaded.kind === 'loading' ? <p className="dialog__text">Memuat SHAS…</p> : null}
          {loaded.kind === 'offline' ? (
            <Notice tone="danger">
              SHAS gagal dimuat. Periksa Wi-Fi, lalu coba lagi.
              <div className="dialog__actions">
                <Button
                  onClick={() => {
                    setLoaded({ kind: 'loading' });
                    setAttempt((n) => n + 1);
                  }}
                >
                  COBA LAGI
                </Button>
              </div>
            </Notice>
          ) : null}
          {loaded.kind === 'broken' ? (
            <Notice tone="danger">File SHAS tidak bisa dibuka. Hubungi admin.</Notice>
          ) : null}
          {loaded.kind === 'none' ? (
            <Notice tone="warning">SHAS belum tersedia untuk PO ini.</Notice>
          ) : null}
          {ready ? (
            <canvas ref={canvas} className="shas-viewer__canvas" aria-label={`SHAS ${po}`} />
          ) : null}
        </div>
        {ready ? (
          <div className="shas-viewer__bar">
            <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              SEBELUMNYA
            </Button>
            <span className="shas-viewer__status" aria-live="polite">
              Halaman {page} dari {ready.doc.pages}
            </span>
            <Button
              size="sm"
              disabled={page >= ready.doc.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              BERIKUTNYA
            </Button>
            <Button size="sm" disabled={zoom <= 0} onClick={() => setZoom((z) => z - 1)}>
              PERKECIL
            </Button>
            <span className="shas-viewer__status">{SHAS_ZOOMS[zoom]! * 100}%</span>
            <Button
              size="sm"
              disabled={zoom >= SHAS_ZOOMS.length - 1}
              onClick={() => setZoom((z) => z + 1)}
            >
              PERBESAR
            </Button>
          </div>
        ) : null}
      </Dialog>
    </Overlay>
  );
}
