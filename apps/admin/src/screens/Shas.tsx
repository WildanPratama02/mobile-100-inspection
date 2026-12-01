import { useId, useRef, useState, type FormEvent } from 'react';
import { Button, Chip, Dialog, Notice, Pane } from '@m100/ui';
import { ApiError } from '../api/client';
import * as api from '../api/endpoints';
import type { AdminShasDocument, ShasImportReport, ShasUploadResult } from '../api/types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { DataTable, type Column } from '../common/DataTable';
import { CheckField, TextField } from '../common/fields';
import { Overlay } from '../common/Overlay';
import { Empty, LoadError, Loading, ProblemNotice } from '../common/StateView';
import { useToast } from '../common/toast';
import { asApiError, useResource } from '../common/useResource';
import { formatCount, moment } from '../format';
import { MAX_IMPORT_BYTES } from './ImportFlow';

/** Doc 04 §7: a SHAS PDF, and the files per upload request. */
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const FILES_PER_REQUEST = 10;
const MIN_PO_QUERY = 3;
const STEPS = ['1. Pilih file', '2. Laporan', '3. Terapkan'];
const MAPPING_HINT =
  'CSV atau XLSX, kolom PO, Service Identifier, File SHAS; paling besar 20 MB. TIDAK ADA DI SHAS: PO tanpa SHAS.';

/** `1,2 MB` (id-ID). */
function formatSize(bytes: number | null): string {
  if (bytes === null) return '—';
  const mb = bytes / (1024 * 1024);
  return mb >= 0.1
    ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(mb)} MB`
    : `${new Intl.NumberFormat('id-ID').format(Math.ceil(bytes / 1024))} KB`;
}

/**
 * A8 SHAS (doc 05 §20.7, ADR-028): the summary, the mapping import, PDF upload, the documents with view, replace and
 * delete, and a PO lookup. For Admin and Super Admin.
 */
export function Shas() {
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [missing, setMissing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [uploading, setUploading] = useState<{ serviceIdentifier?: string } | null>(null);
  const [removing, setRemoving] = useState<AdminShasDocument | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<ApiError | null>(null);
  const list = useResource(() => api.listShas({ q, missing }), `${q}:${missing}`);

  const search = (event: FormEvent) => {
    event.preventDefault();
    setQ(draft.trim());
  };

  const remove = async () => {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await api.deleteShas(removing.serviceIdentifier);
      toast('Dihapus.');
      setRemoving(null);
      list.reload();
    } catch (e) {
      setRemoveError(asApiError(e));
    } finally {
      setRemoveBusy(false);
    }
  };

  const columns: Column<AdminShasDocument>[] = [
    { key: 'id', header: 'Service Identifier', mono: true, cell: (d) => d.serviceIdentifier },
    {
      key: 'file',
      header: 'Nama file',
      cell: (d) => <span className="adm-wrap">{d.fileName}</span>,
    },
    { key: 'pos', header: 'Jumlah PO', numeric: true, cell: (d) => formatCount(d.poCount) },
    {
      key: 'pdf',
      header: 'PDF',
      cell: (d) =>
        d.hasPdf ? (
          <span>
            Ada · {formatSize(d.sizeBytes)} · {moment(d.uploadedAt)}
          </span>
        ) : (
          <Chip tone="neutral">Belum ada</Chip>
        ),
    },
    {
      key: 'actions',
      header: '',
      cell: (d) => (
        <div className="adm-actions">
          {d.hasPdf ? (
            <a
              className="m100-btn m100-btn--secondary m100-btn--sm"
              href={api.shasFileUrl(d.serviceIdentifier)}
              target="_blank"
              rel="noopener"
              aria-label={`Lihat PDF SHAS ${d.serviceIdentifier}`}
            >
              LIHAT
            </a>
          ) : null}
          <Button
            size="sm"
            onClick={() => setUploading({ serviceIdentifier: d.serviceIdentifier })}
            aria-label={`${d.hasPdf ? 'Ganti' : 'Upload'} PDF SHAS ${d.serviceIdentifier}`}
          >
            {d.hasPdf ? 'GANTI PDF' : 'UPLOAD PDF'}
          </Button>
          {d.poCount === 0 ? (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setRemoveError(null);
                setRemoving(d);
              }}
              aria-label={`Hapus SHAS ${d.serviceIdentifier}`}
            >
              HAPUS
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const totals = list.state === 'ok' ? list.data.totals : null;
  return (
    <Pane label="SHAS">
      <div className="adm-toolbar">
        <h1 className="adm-title">SHAS</h1>
        <div className="adm-toolbar__end">
          <Button size="sm" onClick={() => setImporting(true)}>
            IMPOR MAPPING
          </Button>
          <Button variant="primary" size="sm" onClick={() => setUploading({})}>
            UPLOAD PDF
          </Button>
        </div>
      </div>
      {totals ? (
        <p className="adm-meta" aria-label="Ringkasan SHAS">
          {formatCount(totals.pos)} PO · {formatCount(totals.documents)} Service Identifier ·{' '}
          {formatCount(totals.withPdf)} PDF tersedia ·{' '}
          {formatCount(totals.documents - totals.withPdf)} PDF belum ada
        </p>
      ) : null}
      <p className="adm-meta">Tablet menerima perubahan SHAS dalam 30 menit.</p>
      <form className="adm-toolbar" onSubmit={search} role="search" aria-label="Cari SHAS">
        <TextField
          label="Cari Service Identifier / nama file"
          type="search"
          value={draft}
          onChange={setDraft}
          autoComplete="off"
          maxLength={100}
        />
        <Button type="submit" size="sm" variant="primary">
          CARI
        </Button>
        <CheckField label="Hanya yang belum ada PDF" checked={missing} onChange={setMissing} />
      </form>
      {list.state === 'loading' ? <Loading /> : null}
      {list.state === 'error' ? <LoadError error={list.error} onRetry={list.reload} /> : null}
      {list.state === 'ok' && list.data.items.length === 0 ? (
        <Empty
          action={
            <Button size="sm" onClick={() => setImporting(true)}>
              IMPOR MAPPING
            </Button>
          }
        >
          {q || missing ? 'Tidak ada SHAS untuk filter ini.' : 'Belum ada mapping SHAS.'}
        </Empty>
      ) : null}
      {list.state === 'ok' && list.data.items.length > 0 ? (
        <DataTable
          label="Dokumen SHAS"
          columns={columns}
          rows={list.data.items}
          rowKey={(d) => d.serviceIdentifier}
        />
      ) : null}
      <PoLookup />
      {importing ? (
        <ShasImportDialog onClose={() => setImporting(false)} onApplied={list.reload} />
      ) : null}
      {uploading ? (
        <ShasUploadDialog
          serviceIdentifier={uploading.serviceIdentifier}
          onClose={() => setUploading(null)}
          onUploaded={list.reload}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title="Hapus SHAS"
          confirmLabel="HAPUS"
          danger
          busy={removeBusy}
          error={removeError}
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        >
          Hapus SHAS {removing.serviceIdentifier}? File PDF ikut dihapus.
        </ConfirmDialog>
      ) : null}
    </Pane>
  );
}

/** Cari PO (doc 05 §20.7): mapped POs with their Service Identifier, file name and PDF state. */
function PoLookup() {
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const hits = useResource(
    () => (q.length >= MIN_PO_QUERY ? api.findShasPos(q) : Promise.resolve(null)),
    q,
  );
  return (
    <section aria-label="Cari PO" className="adm-form">
      <h2 className="adm-subtitle">Cari PO</h2>
      <form
        className="adm-toolbar"
        role="search"
        aria-label="Cari PO SHAS"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(draft.trim());
        }}
      >
        <TextField
          label="Nomor PO"
          type="search"
          value={draft}
          onChange={setDraft}
          autoComplete="off"
          maxLength={40}
          hint={`Minimal ${MIN_PO_QUERY} karakter; paling banyak 50 hasil.`}
        />
        <Button
          type="submit"
          size="sm"
          variant="primary"
          disabled={draft.trim().length < MIN_PO_QUERY}
        >
          CARI PO
        </Button>
      </form>
      {hits.state === 'loading' ? <Loading /> : null}
      {hits.state === 'error' ? <LoadError error={hits.error} onRetry={hits.reload} /> : null}
      {hits.state === 'ok' && hits.data?.items.length === 0 ? (
        <Empty>Tidak ada PO dengan SHAS untuk “{q}”.</Empty>
      ) : null}
      {hits.state === 'ok' && hits.data && hits.data.items.length > 0 ? (
        <DataTable
          label="PO dengan SHAS"
          columns={[
            { key: 'po', header: 'PO', mono: true, cell: (m) => m.po },
            {
              key: 'id',
              header: 'Service Identifier',
              mono: true,
              cell: (m) => m.serviceIdentifier,
            },
            {
              key: 'file',
              header: 'Nama file',
              cell: (m) => <span className="adm-wrap">{m.fileName}</span>,
            },
            {
              key: 'pdf',
              header: 'PDF',
              cell: (m) => (m.hasPdf ? 'Ada' : <Chip tone="neutral">Belum ada</Chip>),
            },
          ]}
          rows={hits.data.items}
          rowKey={(m) => m.po}
        />
      ) : null}
    </section>
  );
}

/** The 3-step mapping import (doc 05 §20.5, §20.7): the dry run, its report, then the real run. */
function ShasImportDialog({ onClose, onApplied }: { onClose: () => void; onApplied: () => void }) {
  const toast = useToast();
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ShasImportReport | null>(null);
  const [busy, setBusy] = useState<'check' | 'apply' | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [confirming, setConfirming] = useState(false);

  const choose = async (chosen: File | null) => {
    setReport(null);
    setError(null);
    setFile(chosen);
    if (!chosen) return;
    if (chosen.size > MAX_IMPORT_BYTES) {
      setError(
        new ApiError({ status: 413, code: 'PAYLOAD_TOO_LARGE', detail: 'File lebih dari 20 MB.' }),
      );
      return;
    }
    setBusy('check');
    try {
      setReport(await api.importShas(chosen, true));
    } catch (e) {
      setError(asApiError(e));
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    if (!file) return;
    setBusy('apply');
    setError(null);
    try {
      await api.importShas(file, false);
      toast('Mapping SHAS diterapkan.');
      onApplied();
      onClose();
    } catch (e) {
      setConfirming(false);
      setError(asApiError(e));
      setBusy(null);
    }
  };

  const close = () => {
    if (!busy) onClose();
  };

  if (confirming && report) {
    return (
      <ConfirmDialog
        title="Terapkan mapping SHAS?"
        confirmLabel="Terapkan"
        busy={busy === 'apply'}
        error={error}
        onConfirm={() => void apply()}
        onCancel={() => setConfirming(false)}
      >
        Mapping SHAS akan diganti seluruhnya dengan isi file ini.{' '}
        {formatCount(report.counts.removed)} PO dihapus dari mapping.
      </ConfirmDialog>
    );
  }

  const step = report ? 2 : 1;
  return (
    <Overlay onDismiss={close}>
      <Dialog title="Impor mapping SHAS" onClose={close} wide>
        <div className="adm-form">
          <ol className="adm-steps" aria-label="Langkah impor">
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i + 1 === step ? 'step' : undefined}>
                {s}
              </li>
            ))}
          </ol>
          <div className="adm-field">
            <label htmlFor={inputId}>File</label>
            <input
              id={inputId}
              className="adm-input"
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy !== null}
              onChange={(e) => void choose(e.target.files?.[0] ?? null)}
            />
            <span className="adm-field__hint">{MAPPING_HINT}</span>
          </div>
          {busy === 'check' ? (
            <p className="adm-state" role="status">
              Memeriksa file…
            </p>
          ) : null}
          {report ? <ImportReportView report={report} /> : null}
          {error ? <ProblemNotice error={error} /> : null}
          <div className="adm-actions">
            <Button onClick={close} disabled={busy !== null}>
              BATAL
            </Button>
            <Button
              variant="primary"
              disabled={!report || report.errors.length > 0 || busy !== null}
              onClick={() => setConfirming(true)}
            >
              Terapkan
            </Button>
          </div>
        </div>
      </Dialog>
    </Overlay>
  );
}

function ImportReportView({ report }: { report: ShasImportReport }) {
  const c = report.counts;
  const counts: [string, number][] = [
    ['Dibaca', c.read],
    ['Dilewati (baris ganda)', c.skipped],
    ['Tanpa SHAS', c.noShas],
    ['PO baru', c.added],
    ['PO berubah', c.changed],
    ['PO dihapus dari mapping', c.removed],
    ['Tidak berubah', c.unchanged],
    ['Service Identifier baru', c.documentsAdded],
    ['Nama file berubah', c.documentsRenamed],
  ];
  return (
    <section aria-label="Laporan impor" className="adm-form">
      <dl className="adm-counts">
        {counts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{formatCount(v)}</dd>
          </div>
        ))}
      </dl>
      {report.errors.length > 0 ? (
        <>
          <Notice tone="danger">
            {formatCount(report.errors.length)} masalah. Perbaiki file lalu pilih lagi; tidak ada
            yang diterapkan selama masih ada masalah.
          </Notice>
          <DataTable
            label="Masalah per baris"
            columns={[
              { key: 'row', header: 'Baris', numeric: true, cell: (e) => e.row },
              {
                key: 'message',
                header: 'Masalah',
                cell: (e) => <span className="adm-wrap">{e.message}</span>,
              },
            ]}
            rows={report.errors}
            rowKey={(e) => `${e.row}:${e.message}`}
          />
        </>
      ) : (
        <p className="adm-meta">Tidak ada masalah. Tekan Terapkan untuk menyimpan.</p>
      )}
    </section>
  );
}

type Chosen = { file: File; serviceIdentifier: string | null };
type Outcome = ShasUploadResult;

const FILE_PATTERN = /^SHAS - (\S+) - .*\.pdf$/i;
const OUTCOME_TEXT: Record<Outcome['status'], string> = {
  uploaded: 'Terunggah',
  unchanged: 'Sama (tidak berubah)',
  error: 'Gagal',
};

/**
 * UPLOAD PDF (doc 05 §20.7): the chosen files with the Service Identifier each matches (as the API matches, doc 02
 * §5.2), then KIRIM sends them 10 at a time and shows the result per file. With `serviceIdentifier` one file is
 * stored for that document whatever its name (GANTI PDF / UPLOAD PDF of a row).
 */
function ShasUploadDialog({
  serviceIdentifier,
  onClose,
  onUploaded,
}: {
  serviceIdentifier?: string;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const toast = useToast();
  const inputId = useId();
  const documents = useResource(() => api.listShas(), 'all');
  const [chosen, setChosen] = useState<File[]>([]);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const sent = useRef(false);

  const matchOf = (file: File): string | null => {
    if (serviceIdentifier !== undefined) return serviceIdentifier;
    if (documents.state !== 'ok') return null;
    const name = file.name.normalize('NFC').toLowerCase();
    const byName = documents.data.items.find((d) => d.fileName.toLowerCase() === name);
    if (byName) return byName.serviceIdentifier;
    const id = FILE_PATTERN.exec(file.name)?.[1];
    return documents.data.items.find((d) => d.serviceIdentifier === id)?.serviceIdentifier ?? null;
  };
  const rows: Chosen[] = chosen.map((file) => ({ file, serviceIdentifier: matchOf(file) }));
  const sendable = rows.filter((r) => r.serviceIdentifier !== null && r.file.size <= MAX_PDF_BYTES);

  const send = async () => {
    setBusy(true);
    setError(null);
    const results: Outcome[] = [];
    try {
      for (let i = 0; i < sendable.length; i += FILES_PER_REQUEST) {
        const batch = sendable.slice(i, i + FILES_PER_REQUEST).map((r) => r.file);
        const answer = await api.uploadShas(batch, serviceIdentifier);
        results.push(...answer.results);
        setOutcomes([...results]);
      }
      sent.current = true;
      const stored = results.filter((r) => r.status === 'uploaded').length;
      toast(`${formatCount(stored)} PDF terunggah.`);
    } catch (e) {
      setError(asApiError(e));
    } finally {
      setOutcomes([...results]);
      setBusy(false);
      if (results.length > 0) onUploaded();
    }
  };

  const close = () => {
    if (!busy) onClose();
  };

  const outcomeOf = (file: File) =>
    outcomes?.find((o) => o.fileName === file.name.normalize('NFC'));
  return (
    <Overlay onDismiss={close}>
      <Dialog
        title={serviceIdentifier ? `PDF SHAS ${serviceIdentifier}` : 'Upload PDF SHAS'}
        onClose={close}
        wide
      >
        <div className="adm-form">
          <div className="adm-field">
            <label htmlFor={inputId}>
              {serviceIdentifier ? 'File PDF' : 'File PDF (boleh banyak)'}
            </label>
            <input
              id={inputId}
              className="adm-input"
              type="file"
              accept=".pdf,application/pdf"
              multiple={serviceIdentifier === undefined}
              disabled={busy}
              onChange={(e) => {
                setOutcomes(null);
                setError(null);
                setChosen([...(e.target.files ?? [])]);
              }}
            />
            <span className="adm-field__hint">
              PDF paling besar 20 MB.{' '}
              {serviceIdentifier
                ? 'Disimpan untuk Service Identifier ini, apa pun nama filenya.'
                : 'Dicocokkan dengan nama File SHAS di mapping, atau dengan pola SHAS - <Service Identifier> - ….pdf.'}
            </span>
          </div>
          {documents.state === 'error' ? <LoadError error={documents.error} /> : null}
          {rows.length > 0 ? (
            <DataTable
              label="File dipilih"
              columns={[
                {
                  key: 'name',
                  header: 'File',
                  cell: (r) => <span className="adm-wrap">{r.file.name}</span>,
                },
                {
                  key: 'size',
                  header: 'Ukuran',
                  numeric: true,
                  cell: (r) => formatSize(r.file.size),
                },
                {
                  key: 'match',
                  header: 'Service Identifier',
                  mono: true,
                  cell: (r) =>
                    r.file.size > MAX_PDF_BYTES ? (
                      <Chip tone="neutral">Lebih dari 20 MB</Chip>
                    ) : r.serviceIdentifier ? (
                      r.serviceIdentifier
                    ) : (
                      <Chip tone="neutral">Tidak cocok</Chip>
                    ),
                },
                {
                  key: 'result',
                  header: 'Hasil',
                  cell: (r) => {
                    const o = outcomeOf(r.file);
                    if (!o) return '—';
                    return o.status === 'error'
                      ? `${OUTCOME_TEXT.error}: ${o.detail ?? o.code ?? ''}`
                      : OUTCOME_TEXT[o.status];
                  },
                },
              ]}
              rows={rows}
              rowKey={(r) => `${r.file.name}:${r.file.size}:${r.file.lastModified}`}
            />
          ) : null}
          {error ? <ProblemNotice error={error} /> : null}
          <div className="adm-actions">
            <Button onClick={close} disabled={busy}>
              {outcomes ? 'SELESAI' : 'BATAL'}
            </Button>
            <Button
              variant="primary"
              disabled={busy || sendable.length === 0 || outcomes !== null}
              onClick={() => void send()}
            >
              {busy ? 'Mengirim…' : `KIRIM (${formatCount(sendable.length)})`}
            </Button>
          </div>
        </div>
      </Dialog>
    </Overlay>
  );
}
