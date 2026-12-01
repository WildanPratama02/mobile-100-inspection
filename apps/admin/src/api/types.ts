/** The admin schemas of `docs/04-openapi.yaml` (doc 04 §8), as the admin app reads them. */
import type {
  AreaId,
  Classification,
  CountingRule,
  DefectId,
  InspectionType,
  PhotoRule,
  Po,
  PsiLevel,
  RevisionChanges,
} from '@m100/shared';

export type { Classification, DefectId, PhotoRule, PsiLevel };

/** One entry of a problem's `errors` list (409, 422). */
export interface ProblemError {
  path?: string;
  sheet?: string;
  row?: number;
  code: string;
  message: string;
}

/** `application/problem+json` (RFC 9457) of doc 04 §6. */
export interface Problem {
  type?: string;
  title?: string;
  status: number;
  code: string;
  retryable?: boolean;
  detail?: string;
  errors?: ProblemError[];
}

export type AdminRole = 'admin' | 'super_admin';
export interface Archived {
  archivedAt?: string | null;
  archivedBy?: string | null;
}
export interface MasterUsage {
  submissions: number;
  revisions: number;
  masterRows: number;
  inUse: boolean;
  action: 'delete' | 'archive';
}
export type MasterEntity =
  | 'psi-users'
  | 'factories'
  | 'cells'
  | 'pos'
  | 'areas'
  | 'sub-areas'
  | 'ctq'
  | 'defects'
  | 'area-map'
  | 'legacy-map'
  | 'soiling-areas'
  | 'soiling-map';
/** A soiling area (ADR-027, doc 02 §3.7). */
export interface AdminSoilingArea extends Archived {
  id: string;
  name: string;
  sort: number;
  active: boolean;
}
/** A soiling area offered for a sub-area and CTQ classification (ADR-027). */
export interface AdminSoilingMapRow extends Archived {
  id: number;
  subAreaId: string;
  familyId: string;
  soilingAreaId: string;
  sort: number;
  active: boolean;
}
export interface AdminLegacyRow {
  legacyDefectId: string;
  defectId: string;
  updatedBy: string;
}

export interface AdminMe {
  role: AdminRole;
  username: string;
  lastLoginAt?: string;
}

export interface AdminPsiUser extends Archived {
  id: number;
  username: string;
  level: PsiLevel;
  active: boolean;
}

export interface AdminFactory extends Archived {
  id: number;
  name: string;
  active: boolean;
}

export interface AdminCell extends Archived {
  id: number;
  factoryId: number;
  factory: string;
  code: string;
  active: boolean;
}

export interface AdminPo extends Po, Archived {
  /** Not imported or editable until PRD OQ-06 is decided. */
  finished: boolean | null;
  active: boolean;
  source: string;
}

export type AdminPoInput = Partial<Po> & { active?: boolean };

export interface AdminDefect extends Archived {
  id: DefectId;
  name: string;
  /** `null`: no category (ADR-026). */
  classification: Classification | null;
  /** The catalogue's threshold text (ADR-026); `null` for the old catalogue. */
  description?: string | null;
  ctqCategory: string | null;
  ctqCode: string | null;
  active: boolean;
}

export interface AdminMapRow extends Archived {
  id: string;
  areaId: AreaId;
  subAreaId: string;
  familyId: string;
  defectId: DefectId;
  active: boolean;
}

export interface AdminAreaMap {
  areas: (Archived & { id: AreaId; name: string; sort: number; active: boolean })[];
  subAreas: (Archived & {
    id: string;
    areaId: AreaId;
    name: string;
    sort: number;
    active: boolean;
  })[];
  families: (Archived & { id: string; name: string; active: boolean })[];
  rows: AdminMapRow[];
  /** ADR-027: with the area map, so A5 and the correction form need no extra request. */
  soilingAreas?: AdminSoilingArea[];
  soilingMap?: AdminSoilingMapRow[];
}

export interface ImportReport {
  archived?: Record<string, string[]>;
  dryRun: boolean;
  read: number;
  inserted: number;
  updated: number;
  skipped: number;
  errors: { sheet: string; row?: number; code: string; message: string }[];
  warnings: string[];
  tables?: Record<string, { inserted: number; updated: number; unchanged: number }>;
}

export interface Page<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export interface AdminSubmissionSummary {
  countingRule: CountingRule;
  id: string;
  displayNo: string;
  sealedAt: string;
  inspectionDate: string;
  username: string;
  level: PsiLevel;
  factory: string;
  cell: string;
  po: string;
  partialText: string | null;
  qtyInspection: number;
  qtyDefect: number;
  qtyAGrade: number;
  qtyBGrade: number;
  rft: number;
  defectRate: number;
  photoCount: number;
  /** The revision shown (ADR-024): 0 for the PSI's submission. */
  revisionNo: number;
}

export interface AdminFinding {
  inspectionType: InspectionType;
  areaId: AreaId;
  areaName: string;
  subAreaId: string;
  subAreaName: string;
  familyId: string;
  familyName: string;
  defectId: DefectId;
  defectName: string;
  /** Snapshot of the defect's description (ADR-026); `null` before migration 0009 or without one. */
  defectDescription?: string | null;
  classification: Classification | null;
  qty: number;
  firstRecordedAt: string;
  /** ADR-027: the soiling area of a contamination or over-cement finding; `null` (or absent before 2.6) without. */
  soilingAreaId?: string | null;
  soilingAreaName?: string | null;
}

export interface AdminSubmissionDetail extends AdminSubmissionSummary {
  receivedAt: string;
  appVersion: string | null;
  article: string;
  model: string;
  destination: string;
  orderQty: number;
  podd: string | null;
  crd: string | null;
  partial: { number: number; qty: number } | null;
  counts: {
    rework: number;
    bGrade: number;
    noDefect: number | null;
    qtyInspection: number;
    /** `null` for rows sealed before ADR-022 (doc 04 A19); the detail shows "-". */
    reworkApproved: number | null;
  };
  /**
   * Stored `photo_rule`: `ALL` / `TOP5`, `null` for PSI lv.1 and PSI lv.2 rows sealed before
   * ADR-022 (the legacy Top 5 rule); the detail shows "-".
   */
  photoRule: PhotoRule | null;
  findings: AdminFinding[];
  top5: {
    rank: number;
    defectId: DefectId;
    defectName: string;
    classification: Classification | null;
    qty: number;
    photoId: number | null;
    /** Where to load the photo (original or correction, ADR-024); `null` without a photo. */
    photoUrl: string | null;
  }[];
  /** `url` is absent from an API before ADR-024. */
  photos: { id: number; defectId: DefectId; url?: string }[];
  audit: { id: string; at: string; actor: string; action: string; details: unknown }[];
  /** The newest revision; a correction is made from it (`baseRevisionNo`, ADR-024). */
  latestRevisionNo: number;
  correctedAt: string | null;
  correctedBy: string | null;
  correctionReason: string | null;
}

/** One entry of `GET /admin/submissions/{id}/revisions` (doc 04 §8.1). */
export interface RevisionHistoryEntry {
  revisionNo: number;
  at: string;
  /** The PSI for revision 0, else the admin. */
  by: string;
  reason: string | null;
  changes: RevisionChanges | null;
}

export interface AdminAccount {
  role: AdminRole;
  id: number;
  username: string;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

export interface AuditLogEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string | null;
  details: unknown;
}

/** The filters of `GET /admin/submissions` (doc 04 §10 A12); an empty value is no filter. */
export interface SubmissionFilter {
  from: string;
  to: string;
  factory: string;
  cell: string;
  username: string;
  po: string;
}

export interface AuditFilter {
  from: string;
  to: string;
  actor: string;
}

/** `AdminShasDocument` of `04-openapi.yaml` (ADR-028). */
export interface AdminShasDocument {
  serviceIdentifier: string;
  fileName: string;
  poCount: number;
  hasPdf: boolean;
  sizeBytes: number | null;
  sha256: string | null;
  uploadedAt: string | null;
  uploadedBy: string | null;
}

export interface AdminShasList {
  items: AdminShasDocument[];
  totals: { pos: number; documents: number; withPdf: number };
}

export interface ShasPoMatch {
  po: string;
  serviceIdentifier: string;
  fileName: string;
  hasPdf: boolean;
}

/** `ShasImportReport` of `04-openapi.yaml`. */
export interface ShasImportReport {
  dryRun: boolean;
  counts: {
    read: number;
    skipped: number;
    noShas: number;
    added: number;
    changed: number;
    removed: number;
    unchanged: number;
    documentsAdded: number;
    documentsRenamed: number;
  };
  errors: { row: number; message: string }[];
}

/** `ShasUploadResult` of `04-openapi.yaml`. */
export interface ShasUploadResult {
  fileName: string;
  serviceIdentifier?: string;
  status: 'uploaded' | 'unchanged' | 'error';
  code?: 'NOT_PDF' | 'TOO_LARGE' | 'NO_MATCH';
  detail?: string;
}
