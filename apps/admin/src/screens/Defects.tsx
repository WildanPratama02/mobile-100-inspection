import { useRef, useState, type KeyboardEvent } from 'react';
import { Button, Chip, Pane } from '@m100/ui';
import * as api from '../api/endpoints';
import type { AdminAreaMap, MasterEntity } from '../api/types';
import { useSuperAdmin } from '../app/session';
import { DataTable, type Column } from '../common/DataTable';
import { TextField } from '../common/fields';
import { ArchiveFilter, MasterActions, MasterState } from '../common/MasterActions';
import { Empty, LoadError, Loading } from '../common/StateView';
import { useResource } from '../common/useResource';
import { CatalogueEditor, CATEGORY_OPTIONS, type CatalogueRow } from './CatalogueEditor';
import { ToggleDialog, type Toggle } from './ToggleCatalogueDialog';
import { ImportFlow } from './ImportFlow';

const TABS = [
  { id: 'defects', label: 'Defects' },
  { id: 'areas', label: 'Area & Sub-Area' },
  { id: 'ctq', label: 'CTQ' },
  { id: 'map', label: 'Map' },
  { id: 'legacy', label: 'Legacy Map' },
  { id: 'soiling', label: 'Area Soiling' },
  { id: 'import', label: 'Import' },
] as const;
type Tab = (typeof TABS)[number]['id'];
const EMPTY_MAP: AdminAreaMap = { areas: [], subAreas: [], families: [], rows: [] };
type Editing = { entity: MasterEntity; title: string; row: CatalogueRow | null };

/** A5 catalogue editor. Codes are locked from the server's usage answer, never inferred from the displayed rows. */
export function Defects() {
  const allowed = useSuperAdmin();
  const [tab, setTab] = useState<Tab>('defects');
  const [archived, setArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [toggle, setToggle] = useState<Toggle | null>(null);
  const [importing, setImporting] = useState(false);
  const defects = useResource(() => api.listDefects(archived), `defects:${archived}`);
  const map = useResource(() => api.getAreaMap(archived), `area-map:${archived}`);
  const legacy = useResource(
    async () => {
      if (tab !== 'legacy') return { rows: [], defects: [] };
      const [rows, names] = await Promise.all([api.listLegacyMap(), api.listDefects(true)]);
      return { rows, defects: names };
    },
    `legacy-map:${tab === 'legacy'}`,
  );
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const reload = () => {
    defects.reload();
    map.reload();
    legacy.reload();
  };
  const onTabKey = (e: KeyboardEvent, index: number) => {
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? TABS.length - 1
          : e.key === 'ArrowRight'
            ? (index + 1) % TABS.length
            : e.key === 'ArrowLeft'
              ? (index + TABS.length - 1) % TABS.length
              : -1;
    if (next < 0) return;
    e.preventDefault();
    setTab(TABS[next]!.id);
    setSearch('');
    refs.current[next]?.focus();
  };
  const currentMap = map.data ?? EMPTY_MAP;
  const allDefects = defects.data ?? [];
  const q = search.trim().toLowerCase();
  const table = (
    entity: MasterEntity,
    title: string,
    source: CatalogueRow[],
    extra: Column<CatalogueRow>[],
  ) => {
    const rows = source.filter(
      (r) =>
        !q || Object.values(r).some((v) => typeof v === 'string' && v.toLowerCase().includes(q)),
    );
    const columns: Column<CatalogueRow>[] = [
      {
        key: 'code',
        header: entity === 'defects' ? 'Kode FTW' : entity === 'soiling-map' ? 'No' : 'Kode',
        mono: true,
        cell: (r) => r.id,
      },
      ...extra,
      ...(entity === 'legacy-map'
        ? []
        : [
            {
              key: 'active',
              header: 'Aktif',
              cell: (r: CatalogueRow) => <MasterState row={{ ...r, active: r.active ?? true }} />,
            },
          ]),
      {
        key: 'actions',
        header: '',
        cell: (r) => (
          <div className="adm-actions">
            {allowed && !r.archivedAt ? (
              <Button
                size="sm"
                aria-label={`Ubah ${r.id}`}
                onClick={() => setEditing({ entity, title, row: r })}
              >
                UBAH
              </Button>
            ) : null}
            {!r.archivedAt && (entity === 'defects' || entity === 'area-map') ? (
              <Button
                size="sm"
                aria-label={`${r.active ? 'Nonaktifkan' : 'Aktifkan'} ${r.id}`}
                onClick={() => {
                  if (entity === 'defects') {
                    const row = allDefects.find((d) => d.id === r.id);
                    if (row) setToggle({ kind: 'defect', row });
                  } else {
                    const row = currentMap.rows.find((m) => m.id === r.id);
                    if (row) setToggle({ kind: 'map', row, label: `${row.id}: ${row.defectId}` });
                  }
                }}
              >
                {r.active ? 'NONAKTIFKAN' : 'AKTIFKAN'}
              </Button>
            ) : null}
            <MasterActions
              entity={entity}
              id={r.id}
              name={`${title} ${r.id}`}
              row={r}
              onChanged={reload}
            />
          </div>
        ),
      },
    ];
    return (
      <section className="adm-form">
        <div className="adm-toolbar">
          <h2 className="adm-subtitle">{title}</h2>
          {allowed ? (
            <Button
              size="sm"
              variant="primary"
              aria-label={`Tambah ${title}`}
              onClick={() => setEditing({ entity, title, row: null })}
            >
              TAMBAH
            </Button>
          ) : null}
        </div>
        {rows.length ? (
          <DataTable
            label={entity === 'defects' ? 'Daftar defect' : title}
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            muted={(r) => r.active === false}
          />
        ) : (
          <Empty>Tidak ada data untuk pilihan ini.</Empty>
        )}
      </section>
    );
  };
  const text = (key: string, header: string): Column<CatalogueRow> => ({
    key,
    header,
    cell: (r) => <span className="adm-wrap">{String(r[key] ?? '-')}</span>,
  });
  const byId = (
    rows: { id: string; name: string }[],
    id: string | number | boolean | null | undefined,
  ) => rows.find((r) => r.id === id)?.name ?? String(id ?? '-');
  const dataState = tab === 'legacy' ? legacy : tab === 'defects' ? defects : map;
  // ADR-027: the soiling areas and which of them a sub-area and CTQ offer come with the area map.
  const soilingAreas = currentMap.soilingAreas ?? [];

  return (
    <Pane label="Defect & area map">
      <div className="adm-toolbar">
        <h1 className="adm-title">Defect &amp; area map</h1>
        <Button size="sm" onClick={() => setImporting(true)}>
          IMPOR MAPPING
        </Button>
      </div>
      <div className="adm-tabs" role="tablist" aria-label="Bagian">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            className="adm-tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => {
              setTab(t.id);
              setSearch('');
            }}
            onKeyDown={(e) => onTabKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="adm-form">
        {tab !== 'import' ? (
          <div className="adm-filters">
            <TextField
              label="Cari defect"
              type="search"
              value={search}
              onChange={setSearch}
              autoComplete="off"
            />
            <ArchiveFilter value={archived} onChange={setArchived} />
          </div>
        ) : null}
        {tab === 'import' ? (
          <div className="adm-form">
            <a className="adm-link" href={api.catalogueTemplateUrl} download>
              UNDUH TEMPLATE
            </a>
            <Button onClick={() => setImporting(true)}>IMPOR MAPPING</Button>
          </div>
        ) : dataState.state === 'loading' ? (
          <Loading />
        ) : dataState.state === 'error' ? (
          <LoadError error={dataState.error} onRetry={reload} />
        ) : (
          <>
            {tab === 'defects'
              ? table(
                  'defects',
                  'Defect',
                  allDefects.map((r) => ({ ...r })),
                  [
                    text('name', 'Nama'),
                    text('description', 'Description'),
                    {
                      key: 'classification',
                      header: 'Kategori / AQL',
                      cell: (r) =>
                        r.classification ? (
                          <Chip
                            tone={
                              String(r.classification).toLowerCase() as
                                'minor' | 'major' | 'critical'
                            }
                          >
                            {CATEGORY_OPTIONS.find((c) => c.value === r.classification)?.label}
                          </Chip>
                        ) : (
                          'Tanpa kategori'
                        ),
                    },
                    {
                      key: 'ctq',
                      header: 'CTQ',
                      cell: (r) => `${String(r.ctqCode ?? '-')} ${String(r.ctqCategory ?? '')}`,
                    },
                    {
                      key: 'area',
                      header: 'Area / Sub-area',
                      cell: (r) =>
                        currentMap.rows
                          .filter((m) => m.defectId === r.id)
                          .map((m) => `${m.areaId} / ${m.subAreaId}`)
                          .join(', '),
                    },
                  ],
                )
              : null}
            {tab === 'areas' ? (
              <>
                {table(
                  'areas',
                  'Area',
                  currentMap.areas.map((r) => ({ ...r })),
                  [text('name', 'Nama'), text('sort', 'Urutan')],
                )}
                {table(
                  'sub-areas',
                  'Sub-area',
                  currentMap.subAreas.map((r) => ({ ...r })),
                  [text('name', 'Nama'), text('areaId', 'Area'), text('sort', 'Urutan')],
                )}
              </>
            ) : null}
            {tab === 'ctq'
              ? table(
                  'ctq',
                  'CTQ',
                  currentMap.families.map((r) => ({ ...r })),
                  [
                    text('name', 'Klasifikasi CTQ'),
                    {
                      key: 'count',
                      header: 'Jumlah defect',
                      cell: (r) =>
                        allDefects.filter(
                          (d) =>
                            d.ctqCode === r.id ||
                            currentMap.rows.some((m) => m.defectId === d.id && m.familyId === r.id),
                        ).length,
                    },
                  ],
                )
              : null}
            {tab === 'map'
              ? table(
                  'area-map',
                  'Map',
                  currentMap.rows.map((r) => ({ ...r })),
                  [
                    { key: 'area', header: 'Area', cell: (r) => byId(currentMap.areas, r.areaId) },
                    {
                      key: 'sub',
                      header: 'Sub-area',
                      cell: (r) => byId(currentMap.subAreas, r.subAreaId),
                    },
                    text('familyId', 'CTQ'),
                    text('defectId', 'Defect FTW'),
                  ],
                )
              : null}
            {tab === 'legacy'
              ? table(
                  'legacy-map',
                  'Legacy Map',
                  (legacy.data?.rows ?? []).map((r) => ({ ...r, id: r.legacyDefectId })),
                  [
                    {
                      key: 'old',
                      header: 'Nama lama',
                      cell: (r) => byId(legacy.data?.defects ?? [], r.id),
                    },
                    text('defectId', 'Kode FTW'),
                    {
                      key: 'new',
                      header: 'Nama FTW',
                      cell: (r) => byId(legacy.data?.defects ?? [], r.defectId),
                    },
                  ],
                )
              : null}
            {tab === 'soiling' ? (
              <>
                {table(
                  'soiling-areas',
                  'Area soiling',
                  soilingAreas.map((r) => ({ ...r })),
                  [text('name', 'Nama'), text('sort', 'Urutan')],
                )}
                {table(
                  'soiling-map',
                  'Peta soiling',
                  (currentMap.soilingMap ?? []).map((r) => ({ ...r, id: String(r.id) })),
                  [
                    {
                      key: 'sub',
                      header: 'Sub-area',
                      cell: (r) =>
                        `${String(r.subAreaId)} ${byId(currentMap.subAreas, r.subAreaId)}`,
                    },
                    {
                      key: 'ctq',
                      header: 'CTQ',
                      cell: (r) => `${String(r.familyId)} ${byId(currentMap.families, r.familyId)}`,
                    },
                    {
                      key: 'soiling',
                      header: 'Area soiling',
                      cell: (r) => byId(soilingAreas, r.soilingAreaId),
                    },
                    text('sort', 'Urutan'),
                  ],
                )}
              </>
            ) : null}
          </>
        )}
      </div>
      {editing && allowed ? (
        <CatalogueEditor
          {...editing}
          map={currentMap}
          defects={allDefects}
          soilingAreas={soilingAreas}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}
      {toggle ? (
        <ToggleDialog
          toggle={toggle}
          onClose={() => setToggle(null)}
          onSaved={() => {
            setToggle(null);
            reload();
          }}
        />
      ) : null}
      {importing ? (
        <ImportFlow
          kind="area-map"
          title="Impor mapping area"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hint="Katalog CTQ / FTW atau workbook mapping, paling besar 20 MB."
          onClose={() => setImporting(false)}
          onApplied={reload}
        />
      ) : null}
    </Pane>
  );
}
