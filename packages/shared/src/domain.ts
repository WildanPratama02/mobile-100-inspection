/**
 * Domain types shared by the PWA and the API.
 *
 * Shapes follow the schemas of docs/04-openapi.yaml; the session event log follows
 * doc 03 §4.2. Types only: the rules that act on them live in their own modules.
 */

/** PSI level as stored in USER_LIST and sent at login. */
export type PsiLevel = 'PSI lv.1' | 'PSI lv.2';

export interface User {
  username: string;
  level: PsiLevel;
}

/** A factory of the form `F <number>` with its cells (doc 02 §3.2). */
export interface Factory {
  factory: string;
  cells: string[];
}

/** The factory and cell a PSI logs in to. */
export interface Cell {
  factory: string;
  cell: string;
}

/** `POST /auth/login` body (doc 04 §3.1). */
export interface LoginRequest {
  username: string;
  level: PsiLevel;
  factory: string;
  cell: string;
}

/** `POST /auth/login` and `POST /auth/refresh` answer (doc 04 §2, §3.1). */
export interface LoginResponse {
  /** 30-day JWT, `aud` = `tablet`. */
  token: string;
  expiresAt: string;
  user: User;
  factory: string;
  cell: string;
}

/** One PO from ALL_PO_MASTER. Dates are `YYYY-MM-DD`, or `null` when the cell is empty. */
export interface Po {
  po: string;
  article: string;
  /** Byte for byte from ALL_PO_MASTER (may contain U+00A0). */
  model: string;
  destination: string;
  orderQty: number;
  podd: string | null;
  crd: string | null;
}

/** A sealed submission's contribution to the remaining quantity of a PO. */
export interface PoInspection {
  submissionUuid: string;
  sealedAt: string;
  qtyInspection: number;
}

/** PO PARTIAL (ADR-013): partial number (1 = P1) and its quantity. */
export interface PoPartial {
  number: number;
  qty: number;
}

/** An area code: A01–A12 of the archived catalogue, or 100 … 1400 of the adidas catalogue (ADR-026). */
export type AreaId = string;

/**
 * The only key for a defect: names are not unique. An FTW code (`320.04`, `1400`) of the adidas catalogue, or
 * D001–D098 of the archived one (ADR-009, ADR-026).
 */
export type DefectId = string;

/** Defect category (doc 02 §3.4): MINOR, MAJOR, CRITICAL; an FTW defect may have none (`null`, ADR-026). */
export type Classification = 'MINOR' | 'MAJOR' | 'CRITICAL';

export interface SubArea {
  id: string;
  name: string;
  /** Display order across all sub-areas. */
  order: number;
}

export interface Area {
  id: AreaId;
  name: string;
  /** Display order, 1–12. */
  order: number;
  subAreas: SubArea[];
}

export interface Family {
  id: string;
  name: string;
}

export interface Defect {
  id: DefectId;
  /** Exactly as in the mapping (case and brackets kept). */
  name: string;
  /** `null` for a defect without category (the Other Defects of the adidas catalogue, ADR-026). */
  classification: Classification | null;
  /**
   * The catalogue's threshold text (`<2 dots, <2mm`), shown with the name: defects may share a name (ADR-026).
   * Absent in a master document cached before ADR-026 and for the old catalogue.
   */
  description?: string | null;
  familyId: string;
}

/** One area + sub-area + family + defect combination of M100_AREA_MAP. */
export interface AreaMapEntry {
  areaId: AreaId;
  subAreaId: string;
  familyId: string;
  defectId: DefectId;
}

/** A soiling area (doc 02 §3.7, ADR-027): where a contamination or over-cement defect was found. */
export interface SoilingArea {
  id: string;
  /** Upper case, as listed by the QIP team. */
  name: string;
  order: number;
}

/** A soiling area offered for the defects of a sub-area and CTQ classification (ADR-027 decision 2). */
export interface SoilingMapEntry {
  subAreaId: string;
  familyId: string;
  soilingAreaId: string;
  order: number;
}

/** An active row of M100_AREA_MAP as served by `GET /master-data`. */
export interface AreaMapRow extends AreaMapEntry {
  mapId: string;
}

/** The `GET /master-data` document (doc 04 §3.2): every active row the tablet needs offline. */
export interface MasterData {
  /** `master_version`; same value as the ETag. */
  version: string;
  fetchedAt: string;
  /** PSI lv.1 and PSI lv.2 only, A–Z (AC-01.1). */
  users: User[];
  /** `F <number>` factories only (doc 02 §3.2). */
  factories: Factory[];
  areas: Area[];
  families: Family[];
  defects: Defect[];
  map: AreaMapRow[];
  /** ADR-027; absent in a document cached before it. */
  soilingAreas?: SoilingArea[];
  soilingMap?: SoilingMapEntry[];
}

export type InspectionType = 'REWORK' | 'B-GRADE';

/** A PSI's working session on one PO, on one tablet (doc 03 §4.2, §4.6). */
export interface Session {
  id: string;
  username: string;
  po: string;
  status: 'open' | 'closed';
  createdAt: string;
}

/** Fields every stored event carries. Key in IndexedDB: `[sessionId, seq]`. */
interface SessionEventBase {
  sessionId: string;
  seq: number;
  /** ISO 8601 timestamp of the tap. */
  at: string;
}

/** One tap, persisted before the UI shows its effect (NFR-05). A session is the reduction of its events. */
export type SessionEvent = SessionEventBase &
  (
    | { type: 'START_REWORK' }
    | { type: 'START_BGRADE' }
    /**
     * NO DEFECT of PSI lv.2: one A-Grade pair (ADR-021). In a PSI lv.1 session it can only be one left from
     * before ADR-019, and is ignored (ADR-019 decision 9).
     */
    | { type: 'NO_DEFECT' }
    /**
     * SIMPAN in the NO DEFECT dialog of PSI lv.2 (ADR-023): the new total of NO DEFECT pairs, replacing the count
     * so far. Ignored in a PSI lv.1 session, as NO_DEFECT is.
     */
    | { type: 'SET_NO_DEFECT'; qty: number }
    /**
     * ADR-027: `soilingAreaId` is the soiling area chosen in the modal; absent for a defect that offers none.
     * ADR-029: `end` (PSI lv.2) ends the inspection with this defect, in the same tap.
     */
    | ({ type: 'DEFECT'; soilingAreaId?: string; end?: true } & AreaMapEntry)
    | {
        type: 'CORRECT_DEFECT';
        defectSeq: number;
        replacement: DefectReplacement | null;
        qty?: number;
      }
    | { type: 'END' }
    | { type: 'UNDO' }
    /** SIMPAN in the QTY INSPECTION dialog (FR-15); the last one is the session's Qty Inspection. */
    | { type: 'SET_QTY_INSPECTION'; qty: number }
    /** SIMPAN in REWORK AND APPROVED (FR-16); null saves an empty input. */
    | { type: 'SET_REWORK_APPROVED'; qty: number | null }
  );

export type SessionEventType = SessionEvent['type'];

export type DefectReplacement = AreaMapEntry & {
  inspectionType: InspectionType;
  soilingAreaId?: string;
};

/** A REWORK or B-GRADE inspection, derived from the events; `endedAt` is `null` while active. */
export interface Inspection {
  type: InspectionType;
  startedAt: string;
  endedAt: string | null;
}

/** One area + sub-area + defect + inspection type with its total quantity (AC-09.2, doc 04 §4.1). */
export interface Finding extends AreaMapEntry {
  inspectionType: InspectionType;
  /** The soiling area chosen for a contamination or over-cement defect (ADR-027); absent for any other. */
  soilingAreaId?: string;
  qty: number;
  /** Breaks ties in the defect ranking (AC-05.1). */
  firstRecordedAt: string;
}

/** REWORK and B-GRADE inspections started (pairs). Recorded and submitted, but in no formula (ADR-019). */
export interface InspectionCounts {
  rework: number;
  bGrade: number;
}

/**
 * `counts` of `POST /submissions` (doc 04 §4.1): exactly one of `qtyInspection` (ADR-019, entered by PSI lv.1)
 * and `noDefect` (tapped, ADR-008 calculation: PSI lv.2 under ADR-021, or a session sealed before ADR-019).
 */
export type SubmissionCounts = InspectionCounts & { reworkApproved?: number } & (
    { qtyInspection: number; noDefect?: never } | { noDefect: number; qtyInspection?: never }
  );

/** Which rules a submission's totals follow (`submissions.counting_rule`, doc 02 §4.1). */
export type CountingRule = 'ADR-008' | 'ADR-019';

/** Required defect photos: legacy Top 5 or every finding defect (ADR-022). */
export type PhotoRule = 'TOP5' | 'ALL';

/** One photo part of a submission (doc 04 §4.1): PSI lv.2 only, at most one per defect (ADR-011). */
export interface SubmissionPhoto {
  defectId: DefectId;
  /** `photo_<DEFECT_ID>`, the name of its multipart part. */
  part: string;
  sha256: string;
}

/**
 * The `submission` part of `POST /submissions` (doc 04 §4.1, `SubmissionRequest` in docs/04-openapi.yaml).
 * It says what happened, not totals: the API computes every total itself (ADR-019).
 */
export interface SubmissionRequest {
  submissionUuid: string;
  /** ISO 8601 in WIB (`+07:00`). */
  sealedAt: string;
  appVersion: string;
  user: User;
  factory: string;
  cell: string;
  po: string;
  partial: PoPartial | null;
  counts: SubmissionCounts;
  /** New PSI lv.2 payloads only; absent in older sealed payloads and PSI lv.1. */
  photoRule?: 'ALL';
  findings: Finding[];
  photos: SubmissionPhoto[];
}

/**
 * Counts of one version of a submission (doc 02 §4.1, §4.4): exactly one of `qtyInspection` (`ADR-019`) and
 * `noDefect` (`ADR-008`). `reworkApproved` is `null` for an original sealed before ADR-022.
 */
export type VersionCounts = InspectionCounts & { reworkApproved: number | null } & (
    { qtyInspection: number; noDefect?: never } | { noDefect: number; qtyInspection?: never }
  );

/**
 * One complete version of a submission (ADR-024): the original (revision 0) or an admin correction. Fields that
 * no version can change (id, display number, level, counting and photo rule) are not part of it.
 */
export interface SubmissionVersion {
  /** ISO 8601 in WIB (`+07:00`). */
  sealedAt: string;
  username: string;
  factory: string;
  cell: string;
  po: string;
  article: string;
  model: string;
  destination: string;
  orderQty: number;
  podd: string | null;
  crd: string | null;
  partial: PoPartial | null;
  counts: VersionCounts;
  findings: Finding[];
  /** One per photographed defect, with the SHA-256 of its JPEG. */
  photos: { defectId: DefectId; sha256: string }[];
}

/** What a correction cannot change: the original's level and, with it, its counting and photo rule. */
export interface RevisionOriginal {
  level: PsiLevel;
  countingRule: CountingRule;
  /** `null` for PSI lv.1 and for PSI lv.2 rows sealed before ADR-022 (read as Top 5). */
  photoRule: PhotoRule | null;
}

/** A finding of a correction. `firstRecordedAt` is set by the API (doc 02 §4.4), so the form need not send it. */
export type RevisionFinding = Omit<Finding, 'firstRecordedAt'> & { firstRecordedAt?: string };

/** A photo of a correction: keep the base version's photo of the defect, or bring a new JPEG part. */
export type RevisionPhoto =
  { defectId: DefectId; keep: true } | { defectId: DefectId; part: string; sha256: string };

/** The `revision` part of `POST /admin/submissions/{id}/revisions` (doc 04 §8.1, `RevisionRequest`). */
export interface RevisionRequest {
  revisionId: string;
  baseRevisionNo: number;
  reason: string;
  sealedAt: string;
  username: string;
  factory: string;
  cell: string;
  po: string;
  partial: PoPartial | null;
  counts: InspectionCounts & { reworkApproved: number; qtyInspection?: number; noDefect?: number };
  findings: RevisionFinding[];
  photos: RevisionPhoto[];
}
