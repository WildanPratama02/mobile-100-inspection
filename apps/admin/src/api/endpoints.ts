/** One function per admin endpoint of doc 04 §8. */
import { API_BASE, queryString, request } from './client';
import type {
  AdminRole,
  MasterEntity,
  MasterUsage,
  AdminLegacyRow,
  AdminAccount,
  AdminAreaMap,
  AdminCell,
  AdminDefect,
  AdminFactory,
  AdminMapRow,
  AdminMe,
  AdminPo,
  AdminPoInput,
  AdminPsiUser,
  AdminSubmissionDetail,
  AdminSubmissionSummary,
  AuditFilter,
  AuditLogEntry,
  ImportReport,
  AdminShasList,
  ShasImportReport,
  ShasPoMatch,
  ShasUploadResult,
  Page,
  RevisionHistoryEntry,
  PsiLevel,
  SubmissionFilter,
} from './types';
import type { Po, RevisionRequest } from '@m100/shared';

// Session and own password.
export const login = (username: string, password: string) =>
  request<void>('/auth/login', { method: 'POST', body: { username, password } });
export const logout = () => request<void>('/auth/logout', { method: 'POST' });
export const me = () => request<AdminMe>('/me');
export const changeOwnPassword = (currentPassword: string, newPassword: string) =>
  request<void>('/me/password', { method: 'POST', body: { currentPassword, newPassword } });

// A2 PSI users.
export const listPsiUsers = (archived = false) =>
  request<AdminPsiUser[]>('/psi-users', { query: { archived: archived || undefined } });
export const createPsiUser = (body: { username: string; level: PsiLevel }) =>
  request<AdminPsiUser>('/psi-users', { method: 'POST', body });
export const updatePsiUser = (
  id: number,
  body: Partial<{ username: string; level: PsiLevel; active: boolean }>,
) => request<AdminPsiUser>(`/psi-users/${id}`, { method: 'PATCH', body });

// A3 Factories and cells.
export const listFactories = (archived = false) =>
  request<AdminFactory[]>('/factories', { query: { archived: archived || undefined } });
export const createFactory = (name: string) =>
  request<AdminFactory>('/factories', { method: 'POST', body: { name } });
export const updateFactory = (id: number, body: Partial<{ name: string; active: boolean }>) =>
  request<AdminFactory>(`/factories/${id}`, { method: 'PATCH', body });
export const listCells = (factoryId?: number, archived = false) =>
  request<AdminCell[]>('/cells', { query: { factoryId, archived: archived || undefined } });
export const createCell = (factoryId: number, code: string) =>
  request<AdminCell>('/cells', { method: 'POST', body: { factoryId, code } });
export const updateCell = (
  id: number,
  body: Partial<{ factoryId: number; code: string; active: boolean }>,
) => request<AdminCell>(`/cells/${id}`, { method: 'PATCH', body });

// A4 POs.
export const searchPos = (q: string, archived = false) =>
  request<AdminPo[]>('/pos', { query: { q, archived: archived || undefined } });
export const createPo = (body: Po) => request<AdminPo>('/pos', { method: 'POST', body });
export const updatePo = (po: string, body: AdminPoInput) =>
  request<AdminPo>(`/pos/${encodeURIComponent(po)}`, { method: 'PATCH', body });

// A5 Defects and area map.
export const listDefects = (archived = false) =>
  request<AdminDefect[]>('/defects', { query: { archived: archived || undefined } });
export const updateDefect = (id: string, active: boolean) =>
  request<AdminDefect>(`/defects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { active },
  });
export const getAreaMap = (archived = false) =>
  request<AdminAreaMap>('/area-map', { query: { archived: archived || undefined } });
export const updateMapRow = (id: string, active: boolean) =>
  request<AdminMapRow>(`/area-map/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { active },
  });

/** The two imports of the 3-step flow (doc 05 §20.5): a dry run first, then the real run. */
export type ImportKind = 'pos' | 'area-map';
export function runImport(
  kind: ImportKind,
  file: File,
  dryRun: boolean,
  archiveMissing = false,
): Promise<ImportReport> {
  const form = new FormData();
  form.append('file', file);
  return request<ImportReport>(`/${kind}/import`, {
    method: 'POST',
    body: form,
    query: { dryRun, ...(kind === 'area-map' ? { archiveMissing } : {}) },
  });
}

// A1 Submissions; a correction adds a revision (ADR-024), nothing is deleted (AC-14.4).
export const listSubmissions = (filter: SubmissionFilter, page: number) =>
  request<Page<AdminSubmissionSummary>>('/submissions', { query: { ...filter, page } });
/** The effective version, or version `revision` (0 = the PSI's submission). */
export const getSubmission = (id: string, revision?: number) =>
  request<AdminSubmissionDetail>(`/submissions/${encodeURIComponent(id)}`, {
    query: { revision },
  });
export const removeSubmission = (id: string, reason: string) =>
  request<void>(`/submissions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: { reason },
  });
export const getRevisions = (id: string) =>
  request<{ items: RevisionHistoryEntry[] }>(`/submissions/${encodeURIComponent(id)}/revisions`);
/**
 * `POST /admin/submissions/{id}/revisions` (doc 04 §8.1): the JSON part `revision` and one `photo_<DEFECT_ID>` part
 * per new photo.
 */
export function createRevision(
  id: string,
  revision: RevisionRequest,
  photos: ReadonlyMap<string, Blob>,
): Promise<AdminSubmissionDetail> {
  const form = new FormData();
  form.append('revision', new Blob([JSON.stringify(revision)], { type: 'application/json' }));
  for (const [defectId, blob] of photos) form.append(`photo_${defectId}`, blob, `${defectId}.jpg`);
  return request<AdminSubmissionDetail>(`/submissions/${encodeURIComponent(id)}/revisions`, {
    method: 'POST',
    body: form,
  });
}
/** A plain link: the browser downloads the file with the session cookie. */
export const exportCsvUrl = (filter: SubmissionFilter) =>
  `${API_BASE}/submissions/export.csv${queryString({ ...filter })}`;

// A6 Admins.
export const listAdmins = () => request<AdminAccount[]>('/admins');
export const createAdmin = (username: string, password: string, role?: AdminRole) =>
  request<AdminAccount>('/admins', {
    method: 'POST',
    body: { username, password, ...(role ? { role } : {}) },
  });
export const setAdminActive = (id: number, active: boolean) =>
  request<AdminAccount>(`/admins/${id}`, { method: 'PATCH', body: { active } });
export const resetAdminPassword = (id: number, password: string) =>
  request<AdminAccount>(`/admins/${id}`, { method: 'PATCH', body: { password } });

// A7 Audit log.
export const readAuditLog = (filter: AuditFilter, page: number) =>
  request<Page<AuditLogEntry>>('/audit-log', { query: { ...filter, page } });

export const listLegacyMap = () => request<AdminLegacyRow[]>('/legacy-map');
export const setAdminRole = (id: number, role: AdminRole) =>
  request<AdminAccount>(`/admins/${id}`, { method: 'PATCH', body: { role } });
export const masterUsage = (entity: MasterEntity, id: string | number) =>
  request<MasterUsage>(`/${entity}/${encodeURIComponent(id)}/usage`);
export const removeMaster = (entity: MasterEntity, id: string | number) =>
  request<{ action: 'deleted' | 'archived'; usage: MasterUsage }>(
    `/${entity}/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
export const restoreMaster = (entity: MasterEntity, id: string | number) =>
  request<{ restored: true }>(`/${entity}/${encodeURIComponent(id)}/restore`, { method: 'POST' });
export const saveCatalogue = (
  entity: MasterEntity,
  id: string | null,
  body: Record<string, unknown>,
) =>
  request<unknown>(`/${entity}${id === null ? '' : '/' + encodeURIComponent(id)}`, {
    method: id === null ? 'POST' : 'PATCH',
    body,
  });
export const catalogueTemplateUrl = API_BASE + '/area-map/template';

// A8 SHAS (ADR-028, doc 04 §8.3): any admin.
export const listShas = (filter: { q?: string; missing?: boolean } = {}) =>
  request<AdminShasList>('/shas', { query: { q: filter.q, missing: filter.missing || undefined } });
export const findShasPos = (q: string) =>
  request<{ items: ShasPoMatch[] }>('/shas/pos', { query: { q } });
export function importShas(file: File, dryRun: boolean): Promise<ShasImportReport> {
  const form = new FormData();
  form.append('file', file);
  return request<ShasImportReport>('/shas/import', {
    method: 'POST',
    body: form,
    query: { dryRun },
  });
}
/** 1–10 PDFs; `serviceIdentifier` only with one file (doc 04 §8.3). */
export function uploadShas(
  files: readonly File[],
  serviceIdentifier?: string,
): Promise<{ results: ShasUploadResult[] }> {
  const form = new FormData();
  if (serviceIdentifier !== undefined) form.append('serviceIdentifier', serviceIdentifier);
  for (const file of files) form.append('file', file);
  return request<{ results: ShasUploadResult[] }>('/shas/files', { method: 'POST', body: form });
}
export const deleteShas = (serviceIdentifier: string) =>
  request<{ deleted: true }>(`/shas/${encodeURIComponent(serviceIdentifier)}`, {
    method: 'DELETE',
  });
export const shasFileUrl = (serviceIdentifier: string) =>
  `${API_BASE}/shas/${encodeURIComponent(serviceIdentifier)}/file`;
