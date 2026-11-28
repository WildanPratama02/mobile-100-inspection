# PSI Inspection Report — Data Design (PostgreSQL and object storage)

| | |
|---|---|
| Version | 2.5 — 28 Nov 2026 (ADR-026): adidas CTQ / FTW catalogue in the master tables (§3.4–§3.6), legacy map, archive and layered delete, `admins.role` (§5), catalogue import format (§5.1), catalogue columns of the views (§8), migration 0009. 2.4 — 19 Nov 2026 (ADR-024): submission revisions (§4.4), the correction write (§6.5), revision photo keys and tablet read-back (§7), views on the effective version (§8), migration 0008. 2.3 — 30 Oct 2026 (ADR-022): `qty_rework_approved`, `photo_rule`, migration 0007, photo per defect and report fields. v2.2 — 29 Oct 2026: PSI lv.2 rows are `counting_rule = 'ADR-008'` again (ADR-021, §4.1); no schema change. 2.1 — 27–28 Oct 2026: Qty Inspection entered by the PSI, Qty A-Grade = Qty Inspection − Qty Defect (ADR-019 as revised 28 Oct 2026): `counting_rule` column, `qty_no_defect` nullable, checks per rule (§4.1, §6.3, §9). v2.0 rewritten 20 Oct 2026 for ADR-018 (v1.0, the Google Sheets design, is superseded) |
| Date | 28 Nov 2026 |
| Database | PostgreSQL 16, database `m100`, schema `public`, time zone `Asia/Jakarta` for sessions, all timestamps stored as `timestamptz` |
| Photos | An object store behind the `PhotoStore` interface (S3 API; MinIO or another S3-compatible store, or a plain folder), bucket `m100-photos` |
| Based on | A full read of the old spreadsheet on 16 Oct 2026 (its findings are kept in §2 where they still matter) and ADR-018 |
| Related | ADR-003, 006, 008, 009, 013, 018, 019, 021, 022, 023, 024, 026 in [07 Decision Log](07-decision-log.md); FR-01…FR-17 in [01 PRD](01-prd.md); [03 TDD](03-tdd.md) §5 |

This document says what is stored, where, and how a submission is written. PSI Inspection Report no longer reads or writes the "100%INLINE IMPACTIVA" spreadsheet or any Google service (ADR-018). Historical AppSheet data stays in that spreadsheet and is not migrated.

## 1. Overview

```mermaid
erDiagram
  psi_users ||--o{ submissions : "username, level (copied)"
  pos ||--o{ submissions : "po (copied)"
  devices ||--o{ submissions : "device_id"
  submissions ||--o{ submission_findings : has
  submissions ||--o{ submission_photos : has
  defects ||--o{ area_map : "maps"
  sub_areas ||--o{ area_map : "in"
  families ||--o{ area_map : "of"
  areas ||--o{ sub_areas : has
  factories ||--o{ cells : has
```

| Group | Tables | Written by |
|---|---|---|
| Master data | `psi_users`, `factories`, `cells`, `pos`, `defects`, `areas`, `sub_areas`, `families`, `area_map` | One-time import, then the admin app (§5) |
| Submissions | `submissions`, `submission_findings`, `submission_photos` | The API, once per Submit PO (§6) |
| Operations | `devices`, `admins`, `audit_log`, `settings` | The admin app and scripts |
| Reporting | views `v_submissions`, `v_findings`, `v_defect_totals`, `v_top5` | Read-only (§8) |
| Photos | objects in the photo store | The API |

Rules that hold for every table: primary keys are explicit; text copied from a master table into a submission is a **snapshot** (so later edits to master data never change history); no table has `ON DELETE CASCADE` from master data to submissions; submissions are never updated or deleted.

## 2. What the old data taught us (kept)

These findings from the old spreadsheet still shape the rules below.

| # | Finding | Rule here |
|---|---|---|
| D1 | A PSI session has 0–24 distinct defects (median 10); one pair can carry several defects. | No slot limit any more: findings are rows (§4). |
| D2 | `QTY INSPECTION` ≠ `A-GRADE` + `TOTAL DEFECT` under ADR-008, so RFT + Defect Rate ≠ 100%. | Stored as computed by the row's `counting_rule` (ADR-008 or ADR-019; §6.3, §9). |
| D3 | PO fields (`MODEL`, `DESTINATION`) carried non-breaking spaces copied from the PO master. | Master text is stored **as imported**, never trimmed or normalised by the import; the search ignores them (§3.3). |
| D4 | 132 historical slots held hand-typed defect names outside `DEFECT_LIST`. | PSI Inspection Report writes only defects that exist in `defects`. |
| D5 | `PARTIAL OF QTY PO` was free text (`1`, `1200`, `P1 1200`). | Two structured numbers (§4.1); the text form `P1 1.200 OF 10.002` is a derived display value (§4.1). |
| D6 | 99% of old slots had photos, at both levels. | ADR-022: one photo per defect with a finding, PSI lv.2 only; older payloads retain Top 5 (§4.3). |

## 3. Master data

All master tables have `id` or a natural key, `active boolean` (inactive rows are hidden but kept, because submissions refer to them), `created_at`, `updated_at`. A single row in `settings` (`key = 'master_version'`) is a counter incremented **in the same transaction** as any master change; the tablet's `/master-data` ETag is derived from it.

### 3.1 `psi_users`

| Column | Type | Rule |
|---|---|---|
| `id` | `integer` identity PK | |
| `username` | `text` not null | Exactly as shown on screen; no NIK (ADR-006) |
| `level` | `text` not null | `PSI lv.1` or `PSI lv.2` (check constraint) |
| `active` | `boolean` | default true |

Unique on (`username`, `level`). The login list (FR-01) is the active rows sorted by `username`, each shown with its level. A name present at both levels appears twice, once per level.

Import rule from the old `USER_LIST`: keep only `TYPE INSPECTION` in (`PSI lv.1`, `PSI lv.2`), de-duplicate on (`USERNAME`, `TYPE INSPECTION`). On 16 Oct 2026 this gives 14 people (6 lv.1, 8 lv.2); `ROIS FATHUR ROHIM` (listed twice) and `EVA JULIYANI` (also a CFA) each appear once.

### 3.2 `factories` and `cells`

| Table | Columns |
|---|---|
| `factories` | `id` PK, `name` unique (`F 1` … `F 5`), `active` |
| `cells` | `id` PK, `factory_id` FK, `code` unique (`F3-10`), `active` |

Only factories of the form `F <number>` are offered at login (decided 16 Oct 2026); `PWA` and `BOTTOM` from the old `DB_CELL` are not imported. A factory with a single active cell has it selected automatically (FR-01.3).

### 3.3 `pos`

| Column | Type | Rule |
|---|---|---|
| `po` | `text` PK | Keeps leading zeros and prefixes (`0902028839`, `CX-0902368685`); never converted to a number (AC-03.5) |
| `article`, `model`, `destination` | `text` | As imported |
| `order_qty` | `integer` not null | ≥ 1 |
| `podd`, `crd` | `date` null | Old ISO text `2026-01-12`; null if empty or unreadable |
| `finished` | `boolean` | From old `FINISH PRODUCTION` / `Balance Prod` if imported (PRD OQ-06 decides whether it filters) |
| `active` | `boolean` | |
| `source` | `text` | `import:<file>` or `admin` |

33,996 rows from the export of 21 Oct 2026: 34,230 non-empty `ALL_PO_MASTER` rows, 3 identical duplicates merged, 231 rows of 91 conflicting PO numbers skipped (§5.1). The sheet's used range is about 71,500 rows, but the rest are blank. **Search (FR-03.2):** case-insensitive substring match on `po`, `article`, `model`, after 3 characters, at most 20 rows. Implemented with the `pg_trgm` extension and one GIN index on `lower(po || ' ' || article || ' ' || model)`; non-breaking spaces are replaced by spaces **in the index expression only**, never in the stored data.

### 3.4 `defects`

| Column | Type | Rule |
|---|---|---|
| `id` | `text` PK | **FTW Defect Code** (`100.01`, `320.04`, `360`, `1400`; check `^[0-9]{3,4}(\.[0-9]{2})?$`) for the adidas catalogue (ADR-026); `D001` … `D098` for the archived old catalogue (ADR-009, check `^D[0-9]{3}$`) |
| `name` | `text` not null | **FTW Defect Classification**, exactly as in the source, mixed case, brackets and typos included; never shortened (doc 06) |
| `description` | `text` null | Since 0009. The catalogue's **Description** (threshold): `<2 dots, <2mm`, `>3mm`, …; null when empty. Shown with the name wherever the name is shown, because many defects share a name |
| `severity` | `text` null | **Defect Category**: `MINOR`, `MAJOR`, `CRITICAL` (check). Null = no category, allowed only for FTW codes (the three Other Defects 200.18, 360, 1400); a `D###` row must have one |
| `ctq_code` | `text` null | **CTQ Defect Code** (`52.1`); equals the defect's `area_map.family_id` for the FTW catalogue. Old rows: the old `CTQ DEFECT CODE`, reference only |
| `ctq_category` | `text` null | **CTQ Defect Classification** ("Outer carton"); old rows: the old `DEFECT CLASSIFICATION`, reference only |
| `active`, `archived_at`, `archived_by` | | `archived_*` since 0009 (§5.2). An archived row has `active = false` |

The adidas catalogue (`reference/mapping/defect-ctq.md`, ADR-026) has 109 defects. Many share a name and differ by `description` (200.01 / 200.02); they stay separate defects. Category reference: MINOR = AQL 2.5, MAJOR = AQL 1.5, CRITICAL = AQL 0 (shown in the admin app; the app does not sample).

The 98 old rows (`D001` … `D098`, row *r* 2–99 of the old `DEFECT_LIST` is `D(r−1)`; D049 and D071 share a name) are archived by the first CTQ import and stay for the submissions that use them; §3.6 links each to its FTW defect.

### 3.5 Areas, sub-areas, CTQ classifications and the map

| Table | Columns |
|---|---|
| `areas` | `id` PK = **Code Area** (`100` … `1400`; old: `A01`…`A12`), `name`, `sort`, `active`, `archived_*` |
| `sub_areas` | `id` PK = **Code Sub-Area** (`310` … `360`; the implicit sub-area of an area without sub-areas has the area's code; old: `SA03L`), `area_id` FK, `name`, `sort`, `active`, `archived_*` |
| `families` | The **CTQ classifications** since ADR-026: `id` PK = CTQ Defect Code (`52.1`, check `^[0-9]{2}\.[0-9]{1,2}$`; old QIP families `F01`…`F15`), `name` = CTQ Defect Classification, `active`, `archived_*` |
| `area_map` | `id` PK (`M-320.04`; old `MAP-035-03`), `area_id`, `sub_area_id`, `family_id`, `defect_id` FKs, `active`, `archived_*`; unique (`sub_area_id`, `family_id`, `defect_id`) |

**The adidas catalogue** (ADR-026): 10 areas (100 PACKING AND LABELING, 200 INSIDE THE SHOE, 300 UPPER, 400 BOTTOM AND STOCKFITTING, 500 ASSEMBLING, 600 CLEATS AND SPIKES, 1100 SLIDES/SANDALS, 1200 KNITTING UPPER, 1300 NO SEW, 1400 OTHER DEFECTS); 15 sub-areas: 310 UPPER MATERIALS, 320 UPPER STITCHING, 330 UPPER TREATMENTS, 340 UPPER APPEARANCE, 350 LACES / VELCROS / SPEED LACE, 360 OTHER DEFECTS under 300, plus one implicit sub-area per other area; 34 CTQ classifications; one map row per defect (109). The tablet shows the area as a button, the sub-areas of UPPER in a modal, never an implicit sub-area (doc 05 §11).

**The old map** (`Footwear_Defect_Mapping_Database_v2.xlsx`: 12 areas A01–A12 bound to the shoe pills, 437 rows, Medial Quarter mirrors Lateral Quarter) is archived by the first CTQ import and stays for old submissions.

**Integrity rules** (constraints and the import / admin validation, §5): every `sub_areas.area_id` exists; every `area_map` row refers to existing rows; a sub-area belongs to exactly one area; an FTW defect has exactly one map row and its code starts with its sub-area code (or its area code when the sub-area is implicit), except that defect `360` and `1400` equal their container's code; `defects.ctq_code` equals its map row's `family_id`; a CTQ code has one name; every active defect has at least one active map row (warning, not an error). The fixed set A01–A12 no longer applies.

### 3.6 `legacy_defect_map` (since 0009, ADR-026)

| Column | Type | Rule |
|---|---|---|
| `legacy_defect_id` | `text` PK, FK `defects` | A `D###` defect |
| `defect_id` | `text` not null, FK `defects` | The FTW defect it is reported as |
| `updated_at`, `updated_by` | | Last change (admin or import) |

98 rows from `reference/mapping/legacy-defect-map.csv` (owner, 28 Nov 2026; D026 → 1400, D098 and D055 → 340.11). Several old defects may point to one FTW defect; no FTW defect needs an old one. Used only by the reporting views (§8); a submission is never changed by it.

**Migration 0009 (ADR-026).** Widens the ID checks of `defects`, `areas`, `sub_areas`, `families` (both forms); adds `defects.description`; makes `defects.severity` nullable with a check that `D###` rows keep one; adds `archived_at` / `archived_by` to `psi_users`, `factories`, `cells`, `pos`, `areas`, `sub_areas`, `families`, `defects`, `area_map`; adds `legacy_defect_map`; adds `admins.role` (default `admin`); adds nullable `defect_description` and drops `NOT NULL` on `severity` in `submission_findings` and `submission_revision_findings` (no row is updated; the immutability triggers stay); rebuilds the reporting views with the catalogue columns (§8). Grants: `m100_app` SELECT, INSERT, UPDATE, DELETE on the master tables and `legacy_defect_map`; nothing new on submission tables.

## 4. Submissions

One row of `submissions` is one Submit PO (ADR-003).

### 4.1 `submissions`

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | The **submission UUID** created by the tablet when the PSI taps KIRIM. Idempotency key (BR-06) |
| `display_no` | `bigint` identity, unique | Human number for the admin app and reports (`M100-000123`) |
| `payload_sha256` | `bytea` not null | SHA-256 of the JSON part exactly as received (doc 04 §4.3) |
| `sealed_at` | `timestamptz` not null | When the PSI tapped KIRIM |
| `received_at` | `timestamptz` not null default now() | When the API wrote it |
| `inspection_date` | `date` not null | Date of `sealed_at` in WIB (stored, so reports need no time-zone math) |
| `app_version` | `text` | |
| `device_id` | `uuid` FK `devices` | The tablet that sent it |
| `username`, `level` | `text` not null | Snapshot of the PSI (checked against the token) |
| `factory`, `cell` | `text` not null | Snapshot (`F 3`, `F3-10`) |
| `po`, `article`, `model`, `destination` | `text` not null | Snapshot copied from `pos` at write time |
| `order_qty` | `integer` not null | Snapshot |
| `podd`, `crd` | `date` null | Snapshot |
| `partial_no` | `smallint` null | 1–99; null when the PO is not partial (ADR-013) |
| `partial_qty` | `integer` null | 1 … `order_qty`; null when not partial. Check: both null or both set |
| `counting_rule` | `text` not null | `'ADR-019'` for entered counts (PSI lv.1); `'ADR-008'` for tapped counts (PSI lv.2 since ADR-021 and older payloads); CHECK: one of the two |
| `qty_rework`, `qty_bgrade_inspections` | `integer` not null | REWORK and B-GRADE inspections started (the tablet's `counts`); in ADR-019 rows informational only, in no formula |
| `qty_rework_approved` | `integer` null | `counts.reworkApproved`: pairs repaired, re-inspected and passed; 0 for an empty new input, NULL when absent from a payload sealed before ADR-022; CHECK 0 ≤ value ≤ `qty_rework` (BR-11) |
| `photo_rule` | `text` null | PSI lv.2: `'ALL'` when the payload has `photoRule: 'ALL'`, otherwise `'TOP5'`; PSI lv.1: NULL; existing PSI lv.2 rows also keep NULL (read as Top 5). Set at insert, immutable |
| `qty_no_defect` | `integer` null | ADR-008 rows: NO DEFECT taps (not null). ADR-019 rows: null (NO DEFECT no longer exists) |
| `qty_inspection` | `integer` not null | ≥ 1 (check). ADR-019: entered by the PSI (`counts.qtyInspection`). ADR-008: `rework + bgrade_inspections + no_defect` |
| `qty_a_grade` | `integer` not null | ADR-019: `qty_inspection − qty_defect` (BR-01, findings-based). ADR-008: = `qty_no_defect` |
| `qty_b_grade` | `integer` not null | Sum of `qty` of B-GRADE findings |
| `qty_defect` | `integer` not null | Sum of `qty` of all findings |
| `rft` | `numeric(8,5)` not null | `qty_a_grade / qty_inspection` (a fraction, 0.60000 = 60,0%) |
| `defect_rate` | `numeric(8,5)` not null | `qty_defect / qty_inspection`; can exceed 1 |
| `photo_count` | `smallint` not null | Number of `submission_photos` rows |

**Partial text.** The sheet's `P1 1.200 OF 10.002` is a display value, computed when needed (admin app, exports) as `P<partial_no> <partial_qty> OF <order_qty>` with Indonesian number format. It is not stored. The Home info strip shows `P1 · 1.200 dari 10.002`.

**Immutability.** A trigger rejects every `UPDATE` and `DELETE` on `submissions`, `submission_findings` and `submission_photos`; role `m100_app` also has no DELETE grant. There is no void. An admin correction adds a revision (§4.4, ADR-024) and leaves these rows exactly as written.

Constraints (database level, so a bug in the API cannot store inconsistent numbers):
- `CHECK (qty_rework_approved IS NULL OR (qty_rework_approved >= 0 AND qty_rework_approved <= qty_rework))`; NULL preserves unknown older values, never converted to 0;
- `CHECK (photo_rule IS NULL OR (level = 'PSI lv.2' AND photo_rule IN ('TOP5', 'ALL')))`; NULL means PSI lv.1 or an existing PSI lv.2 row sealed before ADR-022 (Top 5 rule);
- every row: `qty_inspection >= 1`; `qty_b_grade <= qty_defect`; the check on `partial_*` above; `counting_rule IN ('ADR-008', 'ADR-019')`;
- `counting_rule = 'ADR-019'`: `qty_no_defect IS NULL`; `qty_inspection >= qty_defect`; `qty_a_grade = qty_inspection - qty_defect`; `qty_inspection <= COALESCE(partial_qty, order_qty)` (BR-10);
- `counting_rule = 'ADR-008'`: `qty_no_defect IS NOT NULL`; `qty_inspection = qty_rework + qty_bgrade_inspections + qty_no_defect`; `qty_a_grade = qty_no_defect`.

**ADR-021 (29 Oct 2026).** PSI lv.2 submissions count their pairs with taps again and are stored as `counting_rule = 'ADR-008'` (`level = 'PSI lv.2'`), with the ADR-008 calculation; no migration. The upper limit (pairs ≤ `COALESCE(partial_qty, order_qty)`) is checked by the tablet and the API (doc 04 §4.2 rule 3), not by a database check: older `ADR-008` rows were written without it.

**Migration 0006 (ADR-019).** Adds `counting_rule` with default `'ADR-008'` (so every existing row is marked by the add itself, without an `UPDATE`, which the immutability trigger would refuse), then drops the default so the API must name the rule; drops `NOT NULL` on `qty_no_defect`; replaces `submissions_qty_inspection_sum_check` and `submissions_qty_a_grade_check` by the per-rule checks above; makes the views read `s.counting_rule` instead of the constant `'ADR-008'`. Existing rows are not changed. The API computes all totals itself from the tablet's counts and findings (doc 04 §4.1); the database re-checks `qty_defect` and `qty_b_grade` against the findings in the same transaction (§6.3).

**Migration 0007 (ADR-022).** Adds nullable `qty_rework_approved` and `photo_rule` and the CHECKs above. Existing rows keep both columns NULL: no backfill and no UPDATE (ADR-022 decision 4, amended 30 Oct 2026). The immutability trigger and grants stay unchanged. No existing counts, rates or payload hashes are recalculated. New inserts explicitly store the rule and approval value. Reporting views expose both columns (§8).

### 4.2 `submission_findings`

One row per inspection type + area + sub-area + defect.

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK, not null | `ON DELETE RESTRICT` |
| `inspection_type` | `text` | `REWORK` or `B-GRADE` |
| `area_id`, `sub_area_id`, `family_id`, `defect_id` | `text` | FKs to the master tables. For the adidas catalogue `family_id` is the CTQ code and `sub_area_id` may be an implicit sub-area (§3.5, ADR-026) |
| `defect_name`, `severity` | `text` | Snapshot of `defects` at write time. `severity` is null for a defect without category (since 0009; ADR-026) |
| `defect_description` | `text` null | Since 0009: snapshot of `defects.description`; null for rows written before 0009 and for defects without one. Added as a nullable column, so no existing row is updated |
| `qty` | `integer` | ≥ 1 |
| `first_recorded_at` | `timestamptz` | When the PSI first tapped it; used for ranking ties |

Unique on (`submission_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). Index on `defect_id` and on (`area_id`). `submission_revision_findings` (§4.4) gets the same two changes in 0009.

### 4.3 `submission_photos`

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK | |
| `defect_id` | `text` | The defect the photo belongs to |
| `object_key` | `text` not null | Key in the photo store, §7 |
| `sha256` | `bytea` | Of the JPEG, matched against the tablet's value |
| `size_bytes` | `integer` | ≤ 1 MB |

Unique on (`submission_id`, `defect_id`): at most one photo per defect (AC-10.5). **Photo rule** (ADR-022, FR-10, BR-04): a PSI lv.2 submission with `photo_rule = 'ALL'` has exactly one photo for each distinct defect with a finding. With `'TOP5'` or legacy NULL on PSI lv.2, the older Top 5 rule applies (extra photos of defects previously in the Top 5 remain allowed). A PSI lv.1 submission has none and `photo_rule IS NULL`. The API checks the selected rule before writing; at most 98 distinct defects/photos.

### 4.4 Revisions (ADR-024, migration 0008)

A correction by an admin (PRD FR-17) is a **revision**: a complete new version of the correctable fields, findings and photos of one submission. The original (revision 0) stays in §4.1–§4.3. The **effective version** of a submission is its highest `revision_no`, or the original when it has none.

`submission_revisions`, one row per correction:

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | Created by the admin app per save; idempotency key of the correction (doc 04 §8.1) |
| `submission_id` | `uuid` FK `submissions`, not null | `ON DELETE RESTRICT` |
| `revision_no` | `integer` not null | 1, 2, …; unique with `submission_id`; the previous highest + 1 (checked in the write, §6.5) |
| `request_sha256` | `bytea` not null | SHA-256 of the JSON part as received; a repeat with the same `id` and another hash is `409` |
| `created_at` | `timestamptz` not null default now() | |
| `admin_id` | `integer` FK `admins`, not null | Who corrected |
| `admin_username` | `text` not null | Snapshot |
| `reason` | `text` not null | CHECK `char_length(btrim(reason)) BETWEEN 10 AND 500` |
| `sealed_at`, `inspection_date` | as `submissions` | Corrected inspection time; `inspection_date` is its WIB date |
| `username`, `factory`, `cell` | `text` not null | Snapshot; `username` of a `psi_users` row with the original's level |
| `po`, `article`, `model`, `destination`, `order_qty`, `podd`, `crd` | as `submissions` | Copied from `pos` when `po` changed, else from the previous version (ADR-024 decision 6) |
| `partial_no`, `partial_qty` | as `submissions` | Same CHECK |
| `qty_rework`, `qty_bgrade_inspections`, `qty_rework_approved`, `qty_no_defect`, `qty_inspection`, `qty_a_grade`, `qty_b_grade`, `qty_defect`, `rft`, `defect_rate`, `photo_count` | as `submissions` | `qty_rework_approved` not null (a revision always states it, 0 when empty) |
| `changes` | `jsonb` not null | The changed fields with old and new values, the findings added, removed or changed, the photos replaced or added; shown by the history and the audit log |

Not in a revision, read from `submissions` for every version: `id`, `display_no`, `payload_sha256`, `received_at`, `app_version`, `device_id`, `level`, `counting_rule`, `photo_rule`. The CHECKs of §4.1 apply to a revision too. Those that depend on `counting_rule` need the parent row, which a CHECK cannot read, so a constraint trigger `submission_revisions_rule_check` enforces them.

`submission_revision_findings`: the columns of `submission_findings` with `revision_id` (FK `submission_revisions`) instead of `submission_id`; unique on (`revision_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). `first_recorded_at` is kept from the finding it replaces; a finding the admin adds gets the revision's `created_at`.

`submission_revision_photos`: the columns of `submission_photos` with `revision_id` instead of `submission_id`; unique on (`revision_id`, `defect_id`). `object_key` is **not** unique, because a kept photo points to the object of an earlier version.

**Immutability.** The three tables have the trigger of §4.1 (no UPDATE, DELETE or TRUNCATE); `m100_app` has SELECT and INSERT only.

**Effective version.** The unique index on (`submission_id`, `revision_no`) also serves "newest revision of a submission". The internal view `v_effective_submissions` (§8) joins each submission with its newest revision.

## 5. Master data: import and administration

### 5.1 One-time import (`scripts/import-master`)

Run by QIP Digital from CSV/XLSX exports of the old sheets and the mapping workbook; no Google access is needed.

| Input | Target | Notes |
|---|---|---|
| `USER_LIST` (csv) | `psi_users` | §3.1 rules |
| `DB_CELL` (csv) | `factories`, `cells` | §3.2 rules |
| `ALL_PO_MASTER` (csv) | `pos` | All text kept as is; dates parsed from ISO text (or a workbook date); rows with empty `PO` or an `ORDER QTY` that is not a whole number ≥ 1 are reported and skipped; repeated PO numbers as below |
| `DEFECT_LIST` (csv) | `defects` | Row order gives `D001…`; the file must have exactly 98 rows or the import stops |
| `Footwear_Defect_Mapping_Database_v2.xlsx` | `areas`, `sub_areas`, `families`, `area_map` | 12 areas, 437 rows; every `DEFECT_ID` must exist in `defects` and its name must equal the workbook's name. The old catalogue: since ADR-026 the catalogue is loaded in the format of §5.1a |

The four old sheets come either as one exported workbook (`.xlsx`) or as four CSV files (`USER_LIST.csv`, or `… - USER_LIST.csv` as Google Sheets names a downloaded tab), never mixed. `FINISH PRODUCTION` / `Balance Prod` are not imported until PRD OQ-06 is decided (`pos.finished` stays null).

**Repeated PO numbers** (decided 21 Oct 2026). The old sheet lists some PO numbers more than once. Rows of one PO that agree in every imported column (`ARTICLE`, `MODEL`, `DESTINATION`, `ORDER QTY`, `PODD`, `CRD`, compared after parsing) are one PO. If any of them differ, **every** row of that PO number is skipped and reported as a conflict: no row is chosen, and quantities are never added up without an approved business rule. Conflicts are found over the whole sheet before anything is written, so no copy of a conflicting PO is ever imported. The admin adds such a PO by hand once the right values are known (§5.2).

**Skipped versus invalid.** Skipped PO rows (empty `PO`, unusable `ORDER QTY`, conflicting PO numbers) are counted and listed in the report, and the rest is imported. Invalid data stops the whole import before anything is written: a missing sheet or column, `DEFECT_LIST` without exactly 98 rows, an unknown `CLASSIFICATION`, a PSI row without a name, a cell listed under two factories, areas other than A01–A12, a mapping row that points to an unknown area, sub-area, family or defect, or a workbook defect name that differs from `DEFECT_LIST`.

The import runs in one transaction, prints a report (non-empty rows, identical duplicates merged, conflicting PO numbers and their rows, other skipped rows with reasons, unique POs, then inserted / updated / unchanged per table), supports `--dry-run` (the same writes, rolled back), and can be repeated: it upserts by natural key and never deletes. It writes one `audit_log` row per real run (counts and PO numbers, no names) and increments `master_version` only when a row was inserted or changed, so a second identical run changes no data. A defect's family is not stored on `defects`; every map row of a defect carries the family given by `Defect_Master`, and `/master-data` takes it from there.

### 5.1a Catalogue import format (since 0009, ADR-026 decision 7)

The adidas catalogue is loaded and maintained with one workbook (`.xlsx`) or CSV, through `import-master --mapping <file> [--archive-missing] [--dry-run]` and the admin import (A5). Template: `reference/mapping/defect-mapping-template.xlsx`; the first load: `reference/mapping/defect-mapping-ctq.xlsx` (both generated by `pnpm catalogue:workbook` from `defect-ctq.md` and `legacy-defect-map.csv`). Codes with a decimal point must be **text cells**: a number cell loses trailing zeros (51.10 would read as 51.1, another CTQ code), so the import refuses such a cell; the generated workbooks format every code column as text.

**Sheet `Defects`** (the CSV form: this sheet alone), one row per FTW defect, header row exactly:

| Column | Example | Rule |
|---|---|---|
| `Code Area` | `300` | Required; `^[0-9]{3,4}# PSI Inspection Report — Data Design (PostgreSQL and object storage)

| | |
|---|---|
| Version | 2.5 — 28 Nov 2026 (ADR-026): adidas CTQ / FTW catalogue in the master tables (§3.4–§3.6), legacy map, archive and layered delete, `admins.role` (§5), catalogue import format (§5.1), catalogue columns of the views (§8), migration 0009. 2.4 — 19 Nov 2026 (ADR-024): submission revisions (§4.4), the correction write (§6.5), revision photo keys and tablet read-back (§7), views on the effective version (§8), migration 0008. 2.3 — 30 Oct 2026 (ADR-022): `qty_rework_approved`, `photo_rule`, migration 0007, photo per defect and report fields. v2.2 — 29 Oct 2026: PSI lv.2 rows are `counting_rule = 'ADR-008'` again (ADR-021, §4.1); no schema change. 2.1 — 27–28 Oct 2026: Qty Inspection entered by the PSI, Qty A-Grade = Qty Inspection − Qty Defect (ADR-019 as revised 28 Oct 2026): `counting_rule` column, `qty_no_defect` nullable, checks per rule (§4.1, §6.3, §9). v2.0 rewritten 20 Oct 2026 for ADR-018 (v1.0, the Google Sheets design, is superseded) |
| Date | 28 Nov 2026 |
| Database | PostgreSQL 16, database `m100`, schema `public`, time zone `Asia/Jakarta` for sessions, all timestamps stored as `timestamptz` |
| Photos | An object store behind the `PhotoStore` interface (S3 API; MinIO or another S3-compatible store, or a plain folder), bucket `m100-photos` |
| Based on | A full read of the old spreadsheet on 16 Oct 2026 (its findings are kept in §2 where they still matter) and ADR-018 |
| Related | ADR-003, 006, 008, 009, 013, 018, 019, 021, 022, 023, 024, 026 in [07 Decision Log](07-decision-log.md); FR-01…FR-17 in [01 PRD](01-prd.md); [03 TDD](03-tdd.md) §5 |

This document says what is stored, where, and how a submission is written. PSI Inspection Report no longer reads or writes the "100%INLINE IMPACTIVA" spreadsheet or any Google service (ADR-018). Historical AppSheet data stays in that spreadsheet and is not migrated.

## 1. Overview

```mermaid
erDiagram
  psi_users ||--o{ submissions : "username, level (copied)"
  pos ||--o{ submissions : "po (copied)"
  devices ||--o{ submissions : "device_id"
  submissions ||--o{ submission_findings : has
  submissions ||--o{ submission_photos : has
  defects ||--o{ area_map : "maps"
  sub_areas ||--o{ area_map : "in"
  families ||--o{ area_map : "of"
  areas ||--o{ sub_areas : has
  factories ||--o{ cells : has
```

| Group | Tables | Written by |
|---|---|---|
| Master data | `psi_users`, `factories`, `cells`, `pos`, `defects`, `areas`, `sub_areas`, `families`, `area_map` | One-time import, then the admin app (§5) |
| Submissions | `submissions`, `submission_findings`, `submission_photos` | The API, once per Submit PO (§6) |
| Operations | `devices`, `admins`, `audit_log`, `settings` | The admin app and scripts |
| Reporting | views `v_submissions`, `v_findings`, `v_defect_totals`, `v_top5` | Read-only (§8) |
| Photos | objects in the photo store | The API |

Rules that hold for every table: primary keys are explicit; text copied from a master table into a submission is a **snapshot** (so later edits to master data never change history); no table has `ON DELETE CASCADE` from master data to submissions; submissions are never updated or deleted.

## 2. What the old data taught us (kept)

These findings from the old spreadsheet still shape the rules below.

| # | Finding | Rule here |
|---|---|---|
| D1 | A PSI session has 0–24 distinct defects (median 10); one pair can carry several defects. | No slot limit any more: findings are rows (§4). |
| D2 | `QTY INSPECTION` ≠ `A-GRADE` + `TOTAL DEFECT` under ADR-008, so RFT + Defect Rate ≠ 100%. | Stored as computed by the row's `counting_rule` (ADR-008 or ADR-019; §6.3, §9). |
| D3 | PO fields (`MODEL`, `DESTINATION`) carried non-breaking spaces copied from the PO master. | Master text is stored **as imported**, never trimmed or normalised by the import; the search ignores them (§3.3). |
| D4 | 132 historical slots held hand-typed defect names outside `DEFECT_LIST`. | PSI Inspection Report writes only defects that exist in `defects`. |
| D5 | `PARTIAL OF QTY PO` was free text (`1`, `1200`, `P1 1200`). | Two structured numbers (§4.1); the text form `P1 1.200 OF 10.002` is a derived display value (§4.1). |
| D6 | 99% of old slots had photos, at both levels. | ADR-022: one photo per defect with a finding, PSI lv.2 only; older payloads retain Top 5 (§4.3). |

## 3. Master data

All master tables have `id` or a natural key, `active boolean` (inactive rows are hidden but kept, because submissions refer to them), `created_at`, `updated_at`. A single row in `settings` (`key = 'master_version'`) is a counter incremented **in the same transaction** as any master change; the tablet's `/master-data` ETag is derived from it.

### 3.1 `psi_users`

| Column | Type | Rule |
|---|---|---|
| `id` | `integer` identity PK | |
| `username` | `text` not null | Exactly as shown on screen; no NIK (ADR-006) |
| `level` | `text` not null | `PSI lv.1` or `PSI lv.2` (check constraint) |
| `active` | `boolean` | default true |

Unique on (`username`, `level`). The login list (FR-01) is the active rows sorted by `username`, each shown with its level. A name present at both levels appears twice, once per level.

Import rule from the old `USER_LIST`: keep only `TYPE INSPECTION` in (`PSI lv.1`, `PSI lv.2`), de-duplicate on (`USERNAME`, `TYPE INSPECTION`). On 16 Oct 2026 this gives 14 people (6 lv.1, 8 lv.2); `ROIS FATHUR ROHIM` (listed twice) and `EVA JULIYANI` (also a CFA) each appear once.

### 3.2 `factories` and `cells`

| Table | Columns |
|---|---|
| `factories` | `id` PK, `name` unique (`F 1` … `F 5`), `active` |
| `cells` | `id` PK, `factory_id` FK, `code` unique (`F3-10`), `active` |

Only factories of the form `F <number>` are offered at login (decided 16 Oct 2026); `PWA` and `BOTTOM` from the old `DB_CELL` are not imported. A factory with a single active cell has it selected automatically (FR-01.3).

### 3.3 `pos`

| Column | Type | Rule |
|---|---|---|
| `po` | `text` PK | Keeps leading zeros and prefixes (`0902028839`, `CX-0902368685`); never converted to a number (AC-03.5) |
| `article`, `model`, `destination` | `text` | As imported |
| `order_qty` | `integer` not null | ≥ 1 |
| `podd`, `crd` | `date` null | Old ISO text `2026-01-12`; null if empty or unreadable |
| `finished` | `boolean` | From old `FINISH PRODUCTION` / `Balance Prod` if imported (PRD OQ-06 decides whether it filters) |
| `active` | `boolean` | |
| `source` | `text` | `import:<file>` or `admin` |

33,996 rows from the export of 21 Oct 2026: 34,230 non-empty `ALL_PO_MASTER` rows, 3 identical duplicates merged, 231 rows of 91 conflicting PO numbers skipped (§5.1). The sheet's used range is about 71,500 rows, but the rest are blank. **Search (FR-03.2):** case-insensitive substring match on `po`, `article`, `model`, after 3 characters, at most 20 rows. Implemented with the `pg_trgm` extension and one GIN index on `lower(po || ' ' || article || ' ' || model)`; non-breaking spaces are replaced by spaces **in the index expression only**, never in the stored data.

### 3.4 `defects`

| Column | Type | Rule |
|---|---|---|
| `id` | `text` PK | **FTW Defect Code** (`100.01`, `320.04`, `360`, `1400`; check `^[0-9]{3,4}(\.[0-9]{2})?$`) for the adidas catalogue (ADR-026); `D001` … `D098` for the archived old catalogue (ADR-009, check `^D[0-9]{3}$`) |
| `name` | `text` not null | **FTW Defect Classification**, exactly as in the source, mixed case, brackets and typos included; never shortened (doc 06) |
| `description` | `text` null | Since 0009. The catalogue's **Description** (threshold): `<2 dots, <2mm`, `>3mm`, …; null when empty. Shown with the name wherever the name is shown, because many defects share a name |
| `severity` | `text` null | **Defect Category**: `MINOR`, `MAJOR`, `CRITICAL` (check). Null = no category, allowed only for FTW codes (the three Other Defects 200.18, 360, 1400); a `D###` row must have one |
| `ctq_code` | `text` null | **CTQ Defect Code** (`52.1`); equals the defect's `area_map.family_id` for the FTW catalogue. Old rows: the old `CTQ DEFECT CODE`, reference only |
| `ctq_category` | `text` null | **CTQ Defect Classification** ("Outer carton"); old rows: the old `DEFECT CLASSIFICATION`, reference only |
| `active`, `archived_at`, `archived_by` | | `archived_*` since 0009 (§5.2). An archived row has `active = false` |

The adidas catalogue (`reference/mapping/defect-ctq.md`, ADR-026) has 109 defects. Many share a name and differ by `description` (200.01 / 200.02); they stay separate defects. Category reference: MINOR = AQL 2.5, MAJOR = AQL 1.5, CRITICAL = AQL 0 (shown in the admin app; the app does not sample).

The 98 old rows (`D001` … `D098`, row *r* 2–99 of the old `DEFECT_LIST` is `D(r−1)`; D049 and D071 share a name) are archived by the first CTQ import and stay for the submissions that use them; §3.6 links each to its FTW defect.

### 3.5 Areas, sub-areas, CTQ classifications and the map

| Table | Columns |
|---|---|
| `areas` | `id` PK = **Code Area** (`100` … `1400`; old: `A01`…`A12`), `name`, `sort`, `active`, `archived_*` |
| `sub_areas` | `id` PK = **Code Sub-Area** (`310` … `360`; the implicit sub-area of an area without sub-areas has the area's code; old: `SA03L`), `area_id` FK, `name`, `sort`, `active`, `archived_*` |
| `families` | The **CTQ classifications** since ADR-026: `id` PK = CTQ Defect Code (`52.1`, check `^[0-9]{2}\.[0-9]{1,2}$`; old QIP families `F01`…`F15`), `name` = CTQ Defect Classification, `active`, `archived_*` |
| `area_map` | `id` PK (`M-320.04`; old `MAP-035-03`), `area_id`, `sub_area_id`, `family_id`, `defect_id` FKs, `active`, `archived_*`; unique (`sub_area_id`, `family_id`, `defect_id`) |

**The adidas catalogue** (ADR-026): 10 areas (100 PACKING AND LABELING, 200 INSIDE THE SHOE, 300 UPPER, 400 BOTTOM AND STOCKFITTING, 500 ASSEMBLING, 600 CLEATS AND SPIKES, 1100 SLIDES/SANDALS, 1200 KNITTING UPPER, 1300 NO SEW, 1400 OTHER DEFECTS); 15 sub-areas: 310 UPPER MATERIALS, 320 UPPER STITCHING, 330 UPPER TREATMENTS, 340 UPPER APPEARANCE, 350 LACES / VELCROS / SPEED LACE, 360 OTHER DEFECTS under 300, plus one implicit sub-area per other area; 34 CTQ classifications; one map row per defect (109). The tablet shows the area as a button, the sub-areas of UPPER in a modal, never an implicit sub-area (doc 05 §11).

**The old map** (`Footwear_Defect_Mapping_Database_v2.xlsx`: 12 areas A01–A12 bound to the shoe pills, 437 rows, Medial Quarter mirrors Lateral Quarter) is archived by the first CTQ import and stays for old submissions.

**Integrity rules** (constraints and the import / admin validation, §5): every `sub_areas.area_id` exists; every `area_map` row refers to existing rows; a sub-area belongs to exactly one area; an FTW defect has exactly one map row and its code starts with its sub-area code (or its area code when the sub-area is implicit), except that defect `360` and `1400` equal their container's code; `defects.ctq_code` equals its map row's `family_id`; a CTQ code has one name; every active defect has at least one active map row (warning, not an error). The fixed set A01–A12 no longer applies.

### 3.6 `legacy_defect_map` (since 0009, ADR-026)

| Column | Type | Rule |
|---|---|---|
| `legacy_defect_id` | `text` PK, FK `defects` | A `D###` defect |
| `defect_id` | `text` not null, FK `defects` | The FTW defect it is reported as |
| `updated_at`, `updated_by` | | Last change (admin or import) |

98 rows from `reference/mapping/legacy-defect-map.csv` (owner, 28 Nov 2026; D026 → 1400, D098 and D055 → 340.11). Several old defects may point to one FTW defect; no FTW defect needs an old one. Used only by the reporting views (§8); a submission is never changed by it.

## 4. Submissions

One row of `submissions` is one Submit PO (ADR-003).

### 4.1 `submissions`

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | The **submission UUID** created by the tablet when the PSI taps KIRIM. Idempotency key (BR-06) |
| `display_no` | `bigint` identity, unique | Human number for the admin app and reports (`M100-000123`) |
| `payload_sha256` | `bytea` not null | SHA-256 of the JSON part exactly as received (doc 04 §4.3) |
| `sealed_at` | `timestamptz` not null | When the PSI tapped KIRIM |
| `received_at` | `timestamptz` not null default now() | When the API wrote it |
| `inspection_date` | `date` not null | Date of `sealed_at` in WIB (stored, so reports need no time-zone math) |
| `app_version` | `text` | |
| `device_id` | `uuid` FK `devices` | The tablet that sent it |
| `username`, `level` | `text` not null | Snapshot of the PSI (checked against the token) |
| `factory`, `cell` | `text` not null | Snapshot (`F 3`, `F3-10`) |
| `po`, `article`, `model`, `destination` | `text` not null | Snapshot copied from `pos` at write time |
| `order_qty` | `integer` not null | Snapshot |
| `podd`, `crd` | `date` null | Snapshot |
| `partial_no` | `smallint` null | 1–99; null when the PO is not partial (ADR-013) |
| `partial_qty` | `integer` null | 1 … `order_qty`; null when not partial. Check: both null or both set |
| `counting_rule` | `text` not null | `'ADR-019'` for entered counts (PSI lv.1); `'ADR-008'` for tapped counts (PSI lv.2 since ADR-021 and older payloads); CHECK: one of the two |
| `qty_rework`, `qty_bgrade_inspections` | `integer` not null | REWORK and B-GRADE inspections started (the tablet's `counts`); in ADR-019 rows informational only, in no formula |
| `qty_rework_approved` | `integer` null | `counts.reworkApproved`: pairs repaired, re-inspected and passed; 0 for an empty new input, NULL when absent from a payload sealed before ADR-022; CHECK 0 ≤ value ≤ `qty_rework` (BR-11) |
| `photo_rule` | `text` null | PSI lv.2: `'ALL'` when the payload has `photoRule: 'ALL'`, otherwise `'TOP5'`; PSI lv.1: NULL; existing PSI lv.2 rows also keep NULL (read as Top 5). Set at insert, immutable |
| `qty_no_defect` | `integer` null | ADR-008 rows: NO DEFECT taps (not null). ADR-019 rows: null (NO DEFECT no longer exists) |
| `qty_inspection` | `integer` not null | ≥ 1 (check). ADR-019: entered by the PSI (`counts.qtyInspection`). ADR-008: `rework + bgrade_inspections + no_defect` |
| `qty_a_grade` | `integer` not null | ADR-019: `qty_inspection − qty_defect` (BR-01, findings-based). ADR-008: = `qty_no_defect` |
| `qty_b_grade` | `integer` not null | Sum of `qty` of B-GRADE findings |
| `qty_defect` | `integer` not null | Sum of `qty` of all findings |
| `rft` | `numeric(8,5)` not null | `qty_a_grade / qty_inspection` (a fraction, 0.60000 = 60,0%) |
| `defect_rate` | `numeric(8,5)` not null | `qty_defect / qty_inspection`; can exceed 1 |
| `photo_count` | `smallint` not null | Number of `submission_photos` rows |

**Partial text.** The sheet's `P1 1.200 OF 10.002` is a display value, computed when needed (admin app, exports) as `P<partial_no> <partial_qty> OF <order_qty>` with Indonesian number format. It is not stored. The Home info strip shows `P1 · 1.200 dari 10.002`.

**Immutability.** A trigger rejects every `UPDATE` and `DELETE` on `submissions`, `submission_findings` and `submission_photos`; role `m100_app` also has no DELETE grant. There is no void. An admin correction adds a revision (§4.4, ADR-024) and leaves these rows exactly as written.

Constraints (database level, so a bug in the API cannot store inconsistent numbers):
- `CHECK (qty_rework_approved IS NULL OR (qty_rework_approved >= 0 AND qty_rework_approved <= qty_rework))`; NULL preserves unknown older values, never converted to 0;
- `CHECK (photo_rule IS NULL OR (level = 'PSI lv.2' AND photo_rule IN ('TOP5', 'ALL')))`; NULL means PSI lv.1 or an existing PSI lv.2 row sealed before ADR-022 (Top 5 rule);
- every row: `qty_inspection >= 1`; `qty_b_grade <= qty_defect`; the check on `partial_*` above; `counting_rule IN ('ADR-008', 'ADR-019')`;
- `counting_rule = 'ADR-019'`: `qty_no_defect IS NULL`; `qty_inspection >= qty_defect`; `qty_a_grade = qty_inspection - qty_defect`; `qty_inspection <= COALESCE(partial_qty, order_qty)` (BR-10);
- `counting_rule = 'ADR-008'`: `qty_no_defect IS NOT NULL`; `qty_inspection = qty_rework + qty_bgrade_inspections + qty_no_defect`; `qty_a_grade = qty_no_defect`.

**ADR-021 (29 Oct 2026).** PSI lv.2 submissions count their pairs with taps again and are stored as `counting_rule = 'ADR-008'` (`level = 'PSI lv.2'`), with the ADR-008 calculation; no migration. The upper limit (pairs ≤ `COALESCE(partial_qty, order_qty)`) is checked by the tablet and the API (doc 04 §4.2 rule 3), not by a database check: older `ADR-008` rows were written without it.

**Migration 0006 (ADR-019).** Adds `counting_rule` with default `'ADR-008'` (so every existing row is marked by the add itself, without an `UPDATE`, which the immutability trigger would refuse), then drops the default so the API must name the rule; drops `NOT NULL` on `qty_no_defect`; replaces `submissions_qty_inspection_sum_check` and `submissions_qty_a_grade_check` by the per-rule checks above; makes the views read `s.counting_rule` instead of the constant `'ADR-008'`. Existing rows are not changed. The API computes all totals itself from the tablet's counts and findings (doc 04 §4.1); the database re-checks `qty_defect` and `qty_b_grade` against the findings in the same transaction (§6.3).

**Migration 0007 (ADR-022).** Adds nullable `qty_rework_approved` and `photo_rule` and the CHECKs above. Existing rows keep both columns NULL: no backfill and no UPDATE (ADR-022 decision 4, amended 30 Oct 2026). The immutability trigger and grants stay unchanged. No existing counts, rates or payload hashes are recalculated. New inserts explicitly store the rule and approval value. Reporting views expose both columns (§8).

### 4.2 `submission_findings`

One row per inspection type + area + sub-area + defect.

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK, not null | `ON DELETE RESTRICT` |
| `inspection_type` | `text` | `REWORK` or `B-GRADE` |
| `area_id`, `sub_area_id`, `family_id`, `defect_id` | `text` | FKs to the master tables. For the adidas catalogue `family_id` is the CTQ code and `sub_area_id` may be an implicit sub-area (§3.5, ADR-026) |
| `defect_name`, `severity` | `text` | Snapshot of `defects` at write time. `severity` is null for a defect without category (since 0009; ADR-026) |
| `defect_description` | `text` null | Since 0009: snapshot of `defects.description`; null for rows written before 0009 and for defects without one. Added as a nullable column, so no existing row is updated |
| `qty` | `integer` | ≥ 1 |
| `first_recorded_at` | `timestamptz` | When the PSI first tapped it; used for ranking ties |

Unique on (`submission_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). Index on `defect_id` and on (`area_id`). `submission_revision_findings` (§4.4) gets the same two changes in 0009.

### 4.3 `submission_photos`

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK | |
| `defect_id` | `text` | The defect the photo belongs to |
| `object_key` | `text` not null | Key in the photo store, §7 |
| `sha256` | `bytea` | Of the JPEG, matched against the tablet's value |
| `size_bytes` | `integer` | ≤ 1 MB |

Unique on (`submission_id`, `defect_id`): at most one photo per defect (AC-10.5). **Photo rule** (ADR-022, FR-10, BR-04): a PSI lv.2 submission with `photo_rule = 'ALL'` has exactly one photo for each distinct defect with a finding. With `'TOP5'` or legacy NULL on PSI lv.2, the older Top 5 rule applies (extra photos of defects previously in the Top 5 remain allowed). A PSI lv.1 submission has none and `photo_rule IS NULL`. The API checks the selected rule before writing; at most 98 distinct defects/photos.

### 4.4 Revisions (ADR-024, migration 0008)

A correction by an admin (PRD FR-17) is a **revision**: a complete new version of the correctable fields, findings and photos of one submission. The original (revision 0) stays in §4.1–§4.3. The **effective version** of a submission is its highest `revision_no`, or the original when it has none.

`submission_revisions`, one row per correction:

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | Created by the admin app per save; idempotency key of the correction (doc 04 §8.1) |
| `submission_id` | `uuid` FK `submissions`, not null | `ON DELETE RESTRICT` |
| `revision_no` | `integer` not null | 1, 2, …; unique with `submission_id`; the previous highest + 1 (checked in the write, §6.5) |
| `request_sha256` | `bytea` not null | SHA-256 of the JSON part as received; a repeat with the same `id` and another hash is `409` |
| `created_at` | `timestamptz` not null default now() | |
| `admin_id` | `integer` FK `admins`, not null | Who corrected |
| `admin_username` | `text` not null | Snapshot |
| `reason` | `text` not null | CHECK `char_length(btrim(reason)) BETWEEN 10 AND 500` |
| `sealed_at`, `inspection_date` | as `submissions` | Corrected inspection time; `inspection_date` is its WIB date |
| `username`, `factory`, `cell` | `text` not null | Snapshot; `username` of a `psi_users` row with the original's level |
| `po`, `article`, `model`, `destination`, `order_qty`, `podd`, `crd` | as `submissions` | Copied from `pos` when `po` changed, else from the previous version (ADR-024 decision 6) |
| `partial_no`, `partial_qty` | as `submissions` | Same CHECK |
| `qty_rework`, `qty_bgrade_inspections`, `qty_rework_approved`, `qty_no_defect`, `qty_inspection`, `qty_a_grade`, `qty_b_grade`, `qty_defect`, `rft`, `defect_rate`, `photo_count` | as `submissions` | `qty_rework_approved` not null (a revision always states it, 0 when empty) |
| `changes` | `jsonb` not null | The changed fields with old and new values, the findings added, removed or changed, the photos replaced or added; shown by the history and the audit log |

Not in a revision, read from `submissions` for every version: `id`, `display_no`, `payload_sha256`, `received_at`, `app_version`, `device_id`, `level`, `counting_rule`, `photo_rule`. The CHECKs of §4.1 apply to a revision too. Those that depend on `counting_rule` need the parent row, which a CHECK cannot read, so a constraint trigger `submission_revisions_rule_check` enforces them.

`submission_revision_findings`: the columns of `submission_findings` with `revision_id` (FK `submission_revisions`) instead of `submission_id`; unique on (`revision_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). `first_recorded_at` is kept from the finding it replaces; a finding the admin adds gets the revision's `created_at`.

`submission_revision_photos`: the columns of `submission_photos` with `revision_id` instead of `submission_id`; unique on (`revision_id`, `defect_id`). `object_key` is **not** unique, because a kept photo points to the object of an earlier version.

**Immutability.** The three tables have the trigger of §4.1 (no UPDATE, DELETE or TRUNCATE); `m100_app` has SELECT and INSERT only.

**Effective version.** The unique index on (`submission_id`, `revision_no`) also serves "newest revision of a submission". The internal view `v_effective_submissions` (§8) joins each submission with its newest revision.

## 5. Master data: import and administration

### 5.1 One-time import (`scripts/import-master`)

Run by QIP Digital from CSV/XLSX exports of the old sheets and the mapping workbook; no Google access is needed.

| Input | Target | Notes |
|---|---|---|
| `USER_LIST` (csv) | `psi_users` | §3.1 rules |
| `DB_CELL` (csv) | `factories`, `cells` | §3.2 rules |
| `ALL_PO_MASTER` (csv) | `pos` | All text kept as is; dates parsed from ISO text (or a workbook date); rows with empty `PO` or an `ORDER QTY` that is not a whole number ≥ 1 are reported and skipped; repeated PO numbers as below |
| `DEFECT_LIST` (csv) | `defects` | Row order gives `D001…`; the file must have exactly 98 rows or the import stops |
| `Footwear_Defect_Mapping_Database_v2.xlsx` | `areas`, `sub_areas`, `families`, `area_map` | 12 areas, 437 rows; every `DEFECT_ID` must exist in `defects` and its name must equal the workbook's name |

The four old sheets come either as one exported workbook (`.xlsx`) or as four CSV files (`USER_LIST.csv`, or `… - USER_LIST.csv` as Google Sheets names a downloaded tab), never mixed. `FINISH PRODUCTION` / `Balance Prod` are not imported until PRD OQ-06 is decided (`pos.finished` stays null).

**Repeated PO numbers** (decided 21 Oct 2026). The old sheet lists some PO numbers more than once. Rows of one PO that agree in every imported column (`ARTICLE`, `MODEL`, `DESTINATION`, `ORDER QTY`, `PODD`, `CRD`, compared after parsing) are one PO. If any of them differ, **every** row of that PO number is skipped and reported as a conflict: no row is chosen, and quantities are never added up without an approved business rule. Conflicts are found over the whole sheet before anything is written, so no copy of a conflicting PO is ever imported. The admin adds such a PO by hand once the right values are known (§5.2).

**Skipped versus invalid.** Skipped PO rows (empty `PO`, unusable `ORDER QTY`, conflicting PO numbers) are counted and listed in the report, and the rest is imported. Invalid data stops the whole import before anything is written: a missing sheet or column, `DEFECT_LIST` without exactly 98 rows, an unknown `CLASSIFICATION`, a PSI row without a name, a cell listed under two factories, areas other than A01–A12, a mapping row that points to an unknown area, sub-area, family or defect, or a workbook defect name that differs from `DEFECT_LIST`.

The import runs in one transaction, prints a report (non-empty rows, identical duplicates merged, conflicting PO numbers and their rows, other skipped rows with reasons, unique POs, then inserted / updated / unchanged per table), supports `--dry-run` (the same writes, rolled back), and can be repeated: it upserts by natural key and never deletes. It writes one `audit_log` row per real run (counts and PO numbers, no names) and increments `master_version` only when a row was inserted or changed, so a second identical run changes no data. A defect's family is not stored on `defects`; every map row of a defect carries the family given by `Defect_Master`, and `/master-data` takes it from there.

 |
| `Area` | `UPPER` | Required; one name per area code in the file |
| `Code Sub-Area` | `320` | Empty for an area without sub-areas (the implicit sub-area `= Code Area` is created); otherwise `^[0-9]{3,4}# PSI Inspection Report — Data Design (PostgreSQL and object storage)

| | |
|---|---|
| Version | 2.5 — 28 Nov 2026 (ADR-026): adidas CTQ / FTW catalogue in the master tables (§3.4–§3.6), legacy map, archive and layered delete, `admins.role` (§5), catalogue import format (§5.1), catalogue columns of the views (§8), migration 0009. 2.4 — 19 Nov 2026 (ADR-024): submission revisions (§4.4), the correction write (§6.5), revision photo keys and tablet read-back (§7), views on the effective version (§8), migration 0008. 2.3 — 30 Oct 2026 (ADR-022): `qty_rework_approved`, `photo_rule`, migration 0007, photo per defect and report fields. v2.2 — 29 Oct 2026: PSI lv.2 rows are `counting_rule = 'ADR-008'` again (ADR-021, §4.1); no schema change. 2.1 — 27–28 Oct 2026: Qty Inspection entered by the PSI, Qty A-Grade = Qty Inspection − Qty Defect (ADR-019 as revised 28 Oct 2026): `counting_rule` column, `qty_no_defect` nullable, checks per rule (§4.1, §6.3, §9). v2.0 rewritten 20 Oct 2026 for ADR-018 (v1.0, the Google Sheets design, is superseded) |
| Date | 28 Nov 2026 |
| Database | PostgreSQL 16, database `m100`, schema `public`, time zone `Asia/Jakarta` for sessions, all timestamps stored as `timestamptz` |
| Photos | An object store behind the `PhotoStore` interface (S3 API; MinIO or another S3-compatible store, or a plain folder), bucket `m100-photos` |
| Based on | A full read of the old spreadsheet on 16 Oct 2026 (its findings are kept in §2 where they still matter) and ADR-018 |
| Related | ADR-003, 006, 008, 009, 013, 018, 019, 021, 022, 023, 024, 026 in [07 Decision Log](07-decision-log.md); FR-01…FR-17 in [01 PRD](01-prd.md); [03 TDD](03-tdd.md) §5 |

This document says what is stored, where, and how a submission is written. PSI Inspection Report no longer reads or writes the "100%INLINE IMPACTIVA" spreadsheet or any Google service (ADR-018). Historical AppSheet data stays in that spreadsheet and is not migrated.

## 1. Overview

```mermaid
erDiagram
  psi_users ||--o{ submissions : "username, level (copied)"
  pos ||--o{ submissions : "po (copied)"
  devices ||--o{ submissions : "device_id"
  submissions ||--o{ submission_findings : has
  submissions ||--o{ submission_photos : has
  defects ||--o{ area_map : "maps"
  sub_areas ||--o{ area_map : "in"
  families ||--o{ area_map : "of"
  areas ||--o{ sub_areas : has
  factories ||--o{ cells : has
```

| Group | Tables | Written by |
|---|---|---|
| Master data | `psi_users`, `factories`, `cells`, `pos`, `defects`, `areas`, `sub_areas`, `families`, `area_map` | One-time import, then the admin app (§5) |
| Submissions | `submissions`, `submission_findings`, `submission_photos` | The API, once per Submit PO (§6) |
| Operations | `devices`, `admins`, `audit_log`, `settings` | The admin app and scripts |
| Reporting | views `v_submissions`, `v_findings`, `v_defect_totals`, `v_top5` | Read-only (§8) |
| Photos | objects in the photo store | The API |

Rules that hold for every table: primary keys are explicit; text copied from a master table into a submission is a **snapshot** (so later edits to master data never change history); no table has `ON DELETE CASCADE` from master data to submissions; submissions are never updated or deleted.

## 2. What the old data taught us (kept)

These findings from the old spreadsheet still shape the rules below.

| # | Finding | Rule here |
|---|---|---|
| D1 | A PSI session has 0–24 distinct defects (median 10); one pair can carry several defects. | No slot limit any more: findings are rows (§4). |
| D2 | `QTY INSPECTION` ≠ `A-GRADE` + `TOTAL DEFECT` under ADR-008, so RFT + Defect Rate ≠ 100%. | Stored as computed by the row's `counting_rule` (ADR-008 or ADR-019; §6.3, §9). |
| D3 | PO fields (`MODEL`, `DESTINATION`) carried non-breaking spaces copied from the PO master. | Master text is stored **as imported**, never trimmed or normalised by the import; the search ignores them (§3.3). |
| D4 | 132 historical slots held hand-typed defect names outside `DEFECT_LIST`. | PSI Inspection Report writes only defects that exist in `defects`. |
| D5 | `PARTIAL OF QTY PO` was free text (`1`, `1200`, `P1 1200`). | Two structured numbers (§4.1); the text form `P1 1.200 OF 10.002` is a derived display value (§4.1). |
| D6 | 99% of old slots had photos, at both levels. | ADR-022: one photo per defect with a finding, PSI lv.2 only; older payloads retain Top 5 (§4.3). |

## 3. Master data

All master tables have `id` or a natural key, `active boolean` (inactive rows are hidden but kept, because submissions refer to them), `created_at`, `updated_at`. A single row in `settings` (`key = 'master_version'`) is a counter incremented **in the same transaction** as any master change; the tablet's `/master-data` ETag is derived from it.

### 3.1 `psi_users`

| Column | Type | Rule |
|---|---|---|
| `id` | `integer` identity PK | |
| `username` | `text` not null | Exactly as shown on screen; no NIK (ADR-006) |
| `level` | `text` not null | `PSI lv.1` or `PSI lv.2` (check constraint) |
| `active` | `boolean` | default true |

Unique on (`username`, `level`). The login list (FR-01) is the active rows sorted by `username`, each shown with its level. A name present at both levels appears twice, once per level.

Import rule from the old `USER_LIST`: keep only `TYPE INSPECTION` in (`PSI lv.1`, `PSI lv.2`), de-duplicate on (`USERNAME`, `TYPE INSPECTION`). On 16 Oct 2026 this gives 14 people (6 lv.1, 8 lv.2); `ROIS FATHUR ROHIM` (listed twice) and `EVA JULIYANI` (also a CFA) each appear once.

### 3.2 `factories` and `cells`

| Table | Columns |
|---|---|
| `factories` | `id` PK, `name` unique (`F 1` … `F 5`), `active` |
| `cells` | `id` PK, `factory_id` FK, `code` unique (`F3-10`), `active` |

Only factories of the form `F <number>` are offered at login (decided 16 Oct 2026); `PWA` and `BOTTOM` from the old `DB_CELL` are not imported. A factory with a single active cell has it selected automatically (FR-01.3).

### 3.3 `pos`

| Column | Type | Rule |
|---|---|---|
| `po` | `text` PK | Keeps leading zeros and prefixes (`0902028839`, `CX-0902368685`); never converted to a number (AC-03.5) |
| `article`, `model`, `destination` | `text` | As imported |
| `order_qty` | `integer` not null | ≥ 1 |
| `podd`, `crd` | `date` null | Old ISO text `2026-01-12`; null if empty or unreadable |
| `finished` | `boolean` | From old `FINISH PRODUCTION` / `Balance Prod` if imported (PRD OQ-06 decides whether it filters) |
| `active` | `boolean` | |
| `source` | `text` | `import:<file>` or `admin` |

33,996 rows from the export of 21 Oct 2026: 34,230 non-empty `ALL_PO_MASTER` rows, 3 identical duplicates merged, 231 rows of 91 conflicting PO numbers skipped (§5.1). The sheet's used range is about 71,500 rows, but the rest are blank. **Search (FR-03.2):** case-insensitive substring match on `po`, `article`, `model`, after 3 characters, at most 20 rows. Implemented with the `pg_trgm` extension and one GIN index on `lower(po || ' ' || article || ' ' || model)`; non-breaking spaces are replaced by spaces **in the index expression only**, never in the stored data.

### 3.4 `defects`

| Column | Type | Rule |
|---|---|---|
| `id` | `text` PK | **FTW Defect Code** (`100.01`, `320.04`, `360`, `1400`; check `^[0-9]{3,4}(\.[0-9]{2})?$`) for the adidas catalogue (ADR-026); `D001` … `D098` for the archived old catalogue (ADR-009, check `^D[0-9]{3}$`) |
| `name` | `text` not null | **FTW Defect Classification**, exactly as in the source, mixed case, brackets and typos included; never shortened (doc 06) |
| `description` | `text` null | Since 0009. The catalogue's **Description** (threshold): `<2 dots, <2mm`, `>3mm`, …; null when empty. Shown with the name wherever the name is shown, because many defects share a name |
| `severity` | `text` null | **Defect Category**: `MINOR`, `MAJOR`, `CRITICAL` (check). Null = no category, allowed only for FTW codes (the three Other Defects 200.18, 360, 1400); a `D###` row must have one |
| `ctq_code` | `text` null | **CTQ Defect Code** (`52.1`); equals the defect's `area_map.family_id` for the FTW catalogue. Old rows: the old `CTQ DEFECT CODE`, reference only |
| `ctq_category` | `text` null | **CTQ Defect Classification** ("Outer carton"); old rows: the old `DEFECT CLASSIFICATION`, reference only |
| `active`, `archived_at`, `archived_by` | | `archived_*` since 0009 (§5.2). An archived row has `active = false` |

The adidas catalogue (`reference/mapping/defect-ctq.md`, ADR-026) has 109 defects. Many share a name and differ by `description` (200.01 / 200.02); they stay separate defects. Category reference: MINOR = AQL 2.5, MAJOR = AQL 1.5, CRITICAL = AQL 0 (shown in the admin app; the app does not sample).

The 98 old rows (`D001` … `D098`, row *r* 2–99 of the old `DEFECT_LIST` is `D(r−1)`; D049 and D071 share a name) are archived by the first CTQ import and stay for the submissions that use them; §3.6 links each to its FTW defect.

### 3.5 Areas, sub-areas, CTQ classifications and the map

| Table | Columns |
|---|---|
| `areas` | `id` PK = **Code Area** (`100` … `1400`; old: `A01`…`A12`), `name`, `sort`, `active`, `archived_*` |
| `sub_areas` | `id` PK = **Code Sub-Area** (`310` … `360`; the implicit sub-area of an area without sub-areas has the area's code; old: `SA03L`), `area_id` FK, `name`, `sort`, `active`, `archived_*` |
| `families` | The **CTQ classifications** since ADR-026: `id` PK = CTQ Defect Code (`52.1`, check `^[0-9]{2}\.[0-9]{1,2}$`; old QIP families `F01`…`F15`), `name` = CTQ Defect Classification, `active`, `archived_*` |
| `area_map` | `id` PK (`M-320.04`; old `MAP-035-03`), `area_id`, `sub_area_id`, `family_id`, `defect_id` FKs, `active`, `archived_*`; unique (`sub_area_id`, `family_id`, `defect_id`) |

**The adidas catalogue** (ADR-026): 10 areas (100 PACKING AND LABELING, 200 INSIDE THE SHOE, 300 UPPER, 400 BOTTOM AND STOCKFITTING, 500 ASSEMBLING, 600 CLEATS AND SPIKES, 1100 SLIDES/SANDALS, 1200 KNITTING UPPER, 1300 NO SEW, 1400 OTHER DEFECTS); 15 sub-areas: 310 UPPER MATERIALS, 320 UPPER STITCHING, 330 UPPER TREATMENTS, 340 UPPER APPEARANCE, 350 LACES / VELCROS / SPEED LACE, 360 OTHER DEFECTS under 300, plus one implicit sub-area per other area; 34 CTQ classifications; one map row per defect (109). The tablet shows the area as a button, the sub-areas of UPPER in a modal, never an implicit sub-area (doc 05 §11).

**The old map** (`Footwear_Defect_Mapping_Database_v2.xlsx`: 12 areas A01–A12 bound to the shoe pills, 437 rows, Medial Quarter mirrors Lateral Quarter) is archived by the first CTQ import and stays for old submissions.

**Integrity rules** (constraints and the import / admin validation, §5): every `sub_areas.area_id` exists; every `area_map` row refers to existing rows; a sub-area belongs to exactly one area; an FTW defect has exactly one map row and its code starts with its sub-area code (or its area code when the sub-area is implicit), except that defect `360` and `1400` equal their container's code; `defects.ctq_code` equals its map row's `family_id`; a CTQ code has one name; every active defect has at least one active map row (warning, not an error). The fixed set A01–A12 no longer applies.

### 3.6 `legacy_defect_map` (since 0009, ADR-026)

| Column | Type | Rule |
|---|---|---|
| `legacy_defect_id` | `text` PK, FK `defects` | A `D###` defect |
| `defect_id` | `text` not null, FK `defects` | The FTW defect it is reported as |
| `updated_at`, `updated_by` | | Last change (admin or import) |

98 rows from `reference/mapping/legacy-defect-map.csv` (owner, 28 Nov 2026; D026 → 1400, D098 and D055 → 340.11). Several old defects may point to one FTW defect; no FTW defect needs an old one. Used only by the reporting views (§8); a submission is never changed by it.

## 4. Submissions

One row of `submissions` is one Submit PO (ADR-003).

### 4.1 `submissions`

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | The **submission UUID** created by the tablet when the PSI taps KIRIM. Idempotency key (BR-06) |
| `display_no` | `bigint` identity, unique | Human number for the admin app and reports (`M100-000123`) |
| `payload_sha256` | `bytea` not null | SHA-256 of the JSON part exactly as received (doc 04 §4.3) |
| `sealed_at` | `timestamptz` not null | When the PSI tapped KIRIM |
| `received_at` | `timestamptz` not null default now() | When the API wrote it |
| `inspection_date` | `date` not null | Date of `sealed_at` in WIB (stored, so reports need no time-zone math) |
| `app_version` | `text` | |
| `device_id` | `uuid` FK `devices` | The tablet that sent it |
| `username`, `level` | `text` not null | Snapshot of the PSI (checked against the token) |
| `factory`, `cell` | `text` not null | Snapshot (`F 3`, `F3-10`) |
| `po`, `article`, `model`, `destination` | `text` not null | Snapshot copied from `pos` at write time |
| `order_qty` | `integer` not null | Snapshot |
| `podd`, `crd` | `date` null | Snapshot |
| `partial_no` | `smallint` null | 1–99; null when the PO is not partial (ADR-013) |
| `partial_qty` | `integer` null | 1 … `order_qty`; null when not partial. Check: both null or both set |
| `counting_rule` | `text` not null | `'ADR-019'` for entered counts (PSI lv.1); `'ADR-008'` for tapped counts (PSI lv.2 since ADR-021 and older payloads); CHECK: one of the two |
| `qty_rework`, `qty_bgrade_inspections` | `integer` not null | REWORK and B-GRADE inspections started (the tablet's `counts`); in ADR-019 rows informational only, in no formula |
| `qty_rework_approved` | `integer` null | `counts.reworkApproved`: pairs repaired, re-inspected and passed; 0 for an empty new input, NULL when absent from a payload sealed before ADR-022; CHECK 0 ≤ value ≤ `qty_rework` (BR-11) |
| `photo_rule` | `text` null | PSI lv.2: `'ALL'` when the payload has `photoRule: 'ALL'`, otherwise `'TOP5'`; PSI lv.1: NULL; existing PSI lv.2 rows also keep NULL (read as Top 5). Set at insert, immutable |
| `qty_no_defect` | `integer` null | ADR-008 rows: NO DEFECT taps (not null). ADR-019 rows: null (NO DEFECT no longer exists) |
| `qty_inspection` | `integer` not null | ≥ 1 (check). ADR-019: entered by the PSI (`counts.qtyInspection`). ADR-008: `rework + bgrade_inspections + no_defect` |
| `qty_a_grade` | `integer` not null | ADR-019: `qty_inspection − qty_defect` (BR-01, findings-based). ADR-008: = `qty_no_defect` |
| `qty_b_grade` | `integer` not null | Sum of `qty` of B-GRADE findings |
| `qty_defect` | `integer` not null | Sum of `qty` of all findings |
| `rft` | `numeric(8,5)` not null | `qty_a_grade / qty_inspection` (a fraction, 0.60000 = 60,0%) |
| `defect_rate` | `numeric(8,5)` not null | `qty_defect / qty_inspection`; can exceed 1 |
| `photo_count` | `smallint` not null | Number of `submission_photos` rows |

**Partial text.** The sheet's `P1 1.200 OF 10.002` is a display value, computed when needed (admin app, exports) as `P<partial_no> <partial_qty> OF <order_qty>` with Indonesian number format. It is not stored. The Home info strip shows `P1 · 1.200 dari 10.002`.

**Immutability.** A trigger rejects every `UPDATE` and `DELETE` on `submissions`, `submission_findings` and `submission_photos`; role `m100_app` also has no DELETE grant. There is no void. An admin correction adds a revision (§4.4, ADR-024) and leaves these rows exactly as written.

Constraints (database level, so a bug in the API cannot store inconsistent numbers):
- `CHECK (qty_rework_approved IS NULL OR (qty_rework_approved >= 0 AND qty_rework_approved <= qty_rework))`; NULL preserves unknown older values, never converted to 0;
- `CHECK (photo_rule IS NULL OR (level = 'PSI lv.2' AND photo_rule IN ('TOP5', 'ALL')))`; NULL means PSI lv.1 or an existing PSI lv.2 row sealed before ADR-022 (Top 5 rule);
- every row: `qty_inspection >= 1`; `qty_b_grade <= qty_defect`; the check on `partial_*` above; `counting_rule IN ('ADR-008', 'ADR-019')`;
- `counting_rule = 'ADR-019'`: `qty_no_defect IS NULL`; `qty_inspection >= qty_defect`; `qty_a_grade = qty_inspection - qty_defect`; `qty_inspection <= COALESCE(partial_qty, order_qty)` (BR-10);
- `counting_rule = 'ADR-008'`: `qty_no_defect IS NOT NULL`; `qty_inspection = qty_rework + qty_bgrade_inspections + qty_no_defect`; `qty_a_grade = qty_no_defect`.

**ADR-021 (29 Oct 2026).** PSI lv.2 submissions count their pairs with taps again and are stored as `counting_rule = 'ADR-008'` (`level = 'PSI lv.2'`), with the ADR-008 calculation; no migration. The upper limit (pairs ≤ `COALESCE(partial_qty, order_qty)`) is checked by the tablet and the API (doc 04 §4.2 rule 3), not by a database check: older `ADR-008` rows were written without it.

**Migration 0006 (ADR-019).** Adds `counting_rule` with default `'ADR-008'` (so every existing row is marked by the add itself, without an `UPDATE`, which the immutability trigger would refuse), then drops the default so the API must name the rule; drops `NOT NULL` on `qty_no_defect`; replaces `submissions_qty_inspection_sum_check` and `submissions_qty_a_grade_check` by the per-rule checks above; makes the views read `s.counting_rule` instead of the constant `'ADR-008'`. Existing rows are not changed. The API computes all totals itself from the tablet's counts and findings (doc 04 §4.1); the database re-checks `qty_defect` and `qty_b_grade` against the findings in the same transaction (§6.3).

**Migration 0007 (ADR-022).** Adds nullable `qty_rework_approved` and `photo_rule` and the CHECKs above. Existing rows keep both columns NULL: no backfill and no UPDATE (ADR-022 decision 4, amended 30 Oct 2026). The immutability trigger and grants stay unchanged. No existing counts, rates or payload hashes are recalculated. New inserts explicitly store the rule and approval value. Reporting views expose both columns (§8).

### 4.2 `submission_findings`

One row per inspection type + area + sub-area + defect.

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK, not null | `ON DELETE RESTRICT` |
| `inspection_type` | `text` | `REWORK` or `B-GRADE` |
| `area_id`, `sub_area_id`, `family_id`, `defect_id` | `text` | FKs to the master tables. For the adidas catalogue `family_id` is the CTQ code and `sub_area_id` may be an implicit sub-area (§3.5, ADR-026) |
| `defect_name`, `severity` | `text` | Snapshot of `defects` at write time. `severity` is null for a defect without category (since 0009; ADR-026) |
| `defect_description` | `text` null | Since 0009: snapshot of `defects.description`; null for rows written before 0009 and for defects without one. Added as a nullable column, so no existing row is updated |
| `qty` | `integer` | ≥ 1 |
| `first_recorded_at` | `timestamptz` | When the PSI first tapped it; used for ranking ties |

Unique on (`submission_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). Index on `defect_id` and on (`area_id`). `submission_revision_findings` (§4.4) gets the same two changes in 0009.

### 4.3 `submission_photos`

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK | |
| `defect_id` | `text` | The defect the photo belongs to |
| `object_key` | `text` not null | Key in the photo store, §7 |
| `sha256` | `bytea` | Of the JPEG, matched against the tablet's value |
| `size_bytes` | `integer` | ≤ 1 MB |

Unique on (`submission_id`, `defect_id`): at most one photo per defect (AC-10.5). **Photo rule** (ADR-022, FR-10, BR-04): a PSI lv.2 submission with `photo_rule = 'ALL'` has exactly one photo for each distinct defect with a finding. With `'TOP5'` or legacy NULL on PSI lv.2, the older Top 5 rule applies (extra photos of defects previously in the Top 5 remain allowed). A PSI lv.1 submission has none and `photo_rule IS NULL`. The API checks the selected rule before writing; at most 98 distinct defects/photos.

### 4.4 Revisions (ADR-024, migration 0008)

A correction by an admin (PRD FR-17) is a **revision**: a complete new version of the correctable fields, findings and photos of one submission. The original (revision 0) stays in §4.1–§4.3. The **effective version** of a submission is its highest `revision_no`, or the original when it has none.

`submission_revisions`, one row per correction:

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | Created by the admin app per save; idempotency key of the correction (doc 04 §8.1) |
| `submission_id` | `uuid` FK `submissions`, not null | `ON DELETE RESTRICT` |
| `revision_no` | `integer` not null | 1, 2, …; unique with `submission_id`; the previous highest + 1 (checked in the write, §6.5) |
| `request_sha256` | `bytea` not null | SHA-256 of the JSON part as received; a repeat with the same `id` and another hash is `409` |
| `created_at` | `timestamptz` not null default now() | |
| `admin_id` | `integer` FK `admins`, not null | Who corrected |
| `admin_username` | `text` not null | Snapshot |
| `reason` | `text` not null | CHECK `char_length(btrim(reason)) BETWEEN 10 AND 500` |
| `sealed_at`, `inspection_date` | as `submissions` | Corrected inspection time; `inspection_date` is its WIB date |
| `username`, `factory`, `cell` | `text` not null | Snapshot; `username` of a `psi_users` row with the original's level |
| `po`, `article`, `model`, `destination`, `order_qty`, `podd`, `crd` | as `submissions` | Copied from `pos` when `po` changed, else from the previous version (ADR-024 decision 6) |
| `partial_no`, `partial_qty` | as `submissions` | Same CHECK |
| `qty_rework`, `qty_bgrade_inspections`, `qty_rework_approved`, `qty_no_defect`, `qty_inspection`, `qty_a_grade`, `qty_b_grade`, `qty_defect`, `rft`, `defect_rate`, `photo_count` | as `submissions` | `qty_rework_approved` not null (a revision always states it, 0 when empty) |
| `changes` | `jsonb` not null | The changed fields with old and new values, the findings added, removed or changed, the photos replaced or added; shown by the history and the audit log |

Not in a revision, read from `submissions` for every version: `id`, `display_no`, `payload_sha256`, `received_at`, `app_version`, `device_id`, `level`, `counting_rule`, `photo_rule`. The CHECKs of §4.1 apply to a revision too. Those that depend on `counting_rule` need the parent row, which a CHECK cannot read, so a constraint trigger `submission_revisions_rule_check` enforces them.

`submission_revision_findings`: the columns of `submission_findings` with `revision_id` (FK `submission_revisions`) instead of `submission_id`; unique on (`revision_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). `first_recorded_at` is kept from the finding it replaces; a finding the admin adds gets the revision's `created_at`.

`submission_revision_photos`: the columns of `submission_photos` with `revision_id` instead of `submission_id`; unique on (`revision_id`, `defect_id`). `object_key` is **not** unique, because a kept photo points to the object of an earlier version.

**Immutability.** The three tables have the trigger of §4.1 (no UPDATE, DELETE or TRUNCATE); `m100_app` has SELECT and INSERT only.

**Effective version.** The unique index on (`submission_id`, `revision_no`) also serves "newest revision of a submission". The internal view `v_effective_submissions` (§8) joins each submission with its newest revision.

## 5. Master data: import and administration

### 5.1 One-time import (`scripts/import-master`)

Run by QIP Digital from CSV/XLSX exports of the old sheets and the mapping workbook; no Google access is needed.

| Input | Target | Notes |
|---|---|---|
| `USER_LIST` (csv) | `psi_users` | §3.1 rules |
| `DB_CELL` (csv) | `factories`, `cells` | §3.2 rules |
| `ALL_PO_MASTER` (csv) | `pos` | All text kept as is; dates parsed from ISO text (or a workbook date); rows with empty `PO` or an `ORDER QTY` that is not a whole number ≥ 1 are reported and skipped; repeated PO numbers as below |
| `DEFECT_LIST` (csv) | `defects` | Row order gives `D001…`; the file must have exactly 98 rows or the import stops |
| `Footwear_Defect_Mapping_Database_v2.xlsx` | `areas`, `sub_areas`, `families`, `area_map` | 12 areas, 437 rows; every `DEFECT_ID` must exist in `defects` and its name must equal the workbook's name |

The four old sheets come either as one exported workbook (`.xlsx`) or as four CSV files (`USER_LIST.csv`, or `… - USER_LIST.csv` as Google Sheets names a downloaded tab), never mixed. `FINISH PRODUCTION` / `Balance Prod` are not imported until PRD OQ-06 is decided (`pos.finished` stays null).

**Repeated PO numbers** (decided 21 Oct 2026). The old sheet lists some PO numbers more than once. Rows of one PO that agree in every imported column (`ARTICLE`, `MODEL`, `DESTINATION`, `ORDER QTY`, `PODD`, `CRD`, compared after parsing) are one PO. If any of them differ, **every** row of that PO number is skipped and reported as a conflict: no row is chosen, and quantities are never added up without an approved business rule. Conflicts are found over the whole sheet before anything is written, so no copy of a conflicting PO is ever imported. The admin adds such a PO by hand once the right values are known (§5.2).

**Skipped versus invalid.** Skipped PO rows (empty `PO`, unusable `ORDER QTY`, conflicting PO numbers) are counted and listed in the report, and the rest is imported. Invalid data stops the whole import before anything is written: a missing sheet or column, `DEFECT_LIST` without exactly 98 rows, an unknown `CLASSIFICATION`, a PSI row without a name, a cell listed under two factories, areas other than A01–A12, a mapping row that points to an unknown area, sub-area, family or defect, or a workbook defect name that differs from `DEFECT_LIST`.

The import runs in one transaction, prints a report (non-empty rows, identical duplicates merged, conflicting PO numbers and their rows, other skipped rows with reasons, unique POs, then inserted / updated / unchanged per table), supports `--dry-run` (the same writes, rolled back), and can be repeated: it upserts by natural key and never deletes. It writes one `audit_log` row per real run (counts and PO numbers, no names) and increments `master_version` only when a row was inserted or changed, so a second identical run changes no data. A defect's family is not stored on `defects`; every map row of a defect carries the family given by `Defect_Master`, and `/master-data` takes it from there.

, in one area only |
| `Sub-Area` | `UPPER STITCHING` | Required when `Code Sub-Area` is set, empty otherwise; one name per code |
| `CTQ Defect Code` | `51.6` | Required; `^[0-9]{2}\.[0-9]{1,2}# PSI Inspection Report — Data Design (PostgreSQL and object storage)

| | |
|---|---|
| Version | 2.5 — 28 Nov 2026 (ADR-026): adidas CTQ / FTW catalogue in the master tables (§3.4–§3.6), legacy map, archive and layered delete, `admins.role` (§5), catalogue import format (§5.1), catalogue columns of the views (§8), migration 0009. 2.4 — 19 Nov 2026 (ADR-024): submission revisions (§4.4), the correction write (§6.5), revision photo keys and tablet read-back (§7), views on the effective version (§8), migration 0008. 2.3 — 30 Oct 2026 (ADR-022): `qty_rework_approved`, `photo_rule`, migration 0007, photo per defect and report fields. v2.2 — 29 Oct 2026: PSI lv.2 rows are `counting_rule = 'ADR-008'` again (ADR-021, §4.1); no schema change. 2.1 — 27–28 Oct 2026: Qty Inspection entered by the PSI, Qty A-Grade = Qty Inspection − Qty Defect (ADR-019 as revised 28 Oct 2026): `counting_rule` column, `qty_no_defect` nullable, checks per rule (§4.1, §6.3, §9). v2.0 rewritten 20 Oct 2026 for ADR-018 (v1.0, the Google Sheets design, is superseded) |
| Date | 28 Nov 2026 |
| Database | PostgreSQL 16, database `m100`, schema `public`, time zone `Asia/Jakarta` for sessions, all timestamps stored as `timestamptz` |
| Photos | An object store behind the `PhotoStore` interface (S3 API; MinIO or another S3-compatible store, or a plain folder), bucket `m100-photos` |
| Based on | A full read of the old spreadsheet on 16 Oct 2026 (its findings are kept in §2 where they still matter) and ADR-018 |
| Related | ADR-003, 006, 008, 009, 013, 018, 019, 021, 022, 023, 024, 026 in [07 Decision Log](07-decision-log.md); FR-01…FR-17 in [01 PRD](01-prd.md); [03 TDD](03-tdd.md) §5 |

This document says what is stored, where, and how a submission is written. PSI Inspection Report no longer reads or writes the "100%INLINE IMPACTIVA" spreadsheet or any Google service (ADR-018). Historical AppSheet data stays in that spreadsheet and is not migrated.

## 1. Overview

```mermaid
erDiagram
  psi_users ||--o{ submissions : "username, level (copied)"
  pos ||--o{ submissions : "po (copied)"
  devices ||--o{ submissions : "device_id"
  submissions ||--o{ submission_findings : has
  submissions ||--o{ submission_photos : has
  defects ||--o{ area_map : "maps"
  sub_areas ||--o{ area_map : "in"
  families ||--o{ area_map : "of"
  areas ||--o{ sub_areas : has
  factories ||--o{ cells : has
```

| Group | Tables | Written by |
|---|---|---|
| Master data | `psi_users`, `factories`, `cells`, `pos`, `defects`, `areas`, `sub_areas`, `families`, `area_map` | One-time import, then the admin app (§5) |
| Submissions | `submissions`, `submission_findings`, `submission_photos` | The API, once per Submit PO (§6) |
| Operations | `devices`, `admins`, `audit_log`, `settings` | The admin app and scripts |
| Reporting | views `v_submissions`, `v_findings`, `v_defect_totals`, `v_top5` | Read-only (§8) |
| Photos | objects in the photo store | The API |

Rules that hold for every table: primary keys are explicit; text copied from a master table into a submission is a **snapshot** (so later edits to master data never change history); no table has `ON DELETE CASCADE` from master data to submissions; submissions are never updated or deleted.

## 2. What the old data taught us (kept)

These findings from the old spreadsheet still shape the rules below.

| # | Finding | Rule here |
|---|---|---|
| D1 | A PSI session has 0–24 distinct defects (median 10); one pair can carry several defects. | No slot limit any more: findings are rows (§4). |
| D2 | `QTY INSPECTION` ≠ `A-GRADE` + `TOTAL DEFECT` under ADR-008, so RFT + Defect Rate ≠ 100%. | Stored as computed by the row's `counting_rule` (ADR-008 or ADR-019; §6.3, §9). |
| D3 | PO fields (`MODEL`, `DESTINATION`) carried non-breaking spaces copied from the PO master. | Master text is stored **as imported**, never trimmed or normalised by the import; the search ignores them (§3.3). |
| D4 | 132 historical slots held hand-typed defect names outside `DEFECT_LIST`. | PSI Inspection Report writes only defects that exist in `defects`. |
| D5 | `PARTIAL OF QTY PO` was free text (`1`, `1200`, `P1 1200`). | Two structured numbers (§4.1); the text form `P1 1.200 OF 10.002` is a derived display value (§4.1). |
| D6 | 99% of old slots had photos, at both levels. | ADR-022: one photo per defect with a finding, PSI lv.2 only; older payloads retain Top 5 (§4.3). |

## 3. Master data

All master tables have `id` or a natural key, `active boolean` (inactive rows are hidden but kept, because submissions refer to them), `created_at`, `updated_at`. A single row in `settings` (`key = 'master_version'`) is a counter incremented **in the same transaction** as any master change; the tablet's `/master-data` ETag is derived from it.

### 3.1 `psi_users`

| Column | Type | Rule |
|---|---|---|
| `id` | `integer` identity PK | |
| `username` | `text` not null | Exactly as shown on screen; no NIK (ADR-006) |
| `level` | `text` not null | `PSI lv.1` or `PSI lv.2` (check constraint) |
| `active` | `boolean` | default true |

Unique on (`username`, `level`). The login list (FR-01) is the active rows sorted by `username`, each shown with its level. A name present at both levels appears twice, once per level.

Import rule from the old `USER_LIST`: keep only `TYPE INSPECTION` in (`PSI lv.1`, `PSI lv.2`), de-duplicate on (`USERNAME`, `TYPE INSPECTION`). On 16 Oct 2026 this gives 14 people (6 lv.1, 8 lv.2); `ROIS FATHUR ROHIM` (listed twice) and `EVA JULIYANI` (also a CFA) each appear once.

### 3.2 `factories` and `cells`

| Table | Columns |
|---|---|
| `factories` | `id` PK, `name` unique (`F 1` … `F 5`), `active` |
| `cells` | `id` PK, `factory_id` FK, `code` unique (`F3-10`), `active` |

Only factories of the form `F <number>` are offered at login (decided 16 Oct 2026); `PWA` and `BOTTOM` from the old `DB_CELL` are not imported. A factory with a single active cell has it selected automatically (FR-01.3).

### 3.3 `pos`

| Column | Type | Rule |
|---|---|---|
| `po` | `text` PK | Keeps leading zeros and prefixes (`0902028839`, `CX-0902368685`); never converted to a number (AC-03.5) |
| `article`, `model`, `destination` | `text` | As imported |
| `order_qty` | `integer` not null | ≥ 1 |
| `podd`, `crd` | `date` null | Old ISO text `2026-01-12`; null if empty or unreadable |
| `finished` | `boolean` | From old `FINISH PRODUCTION` / `Balance Prod` if imported (PRD OQ-06 decides whether it filters) |
| `active` | `boolean` | |
| `source` | `text` | `import:<file>` or `admin` |

33,996 rows from the export of 21 Oct 2026: 34,230 non-empty `ALL_PO_MASTER` rows, 3 identical duplicates merged, 231 rows of 91 conflicting PO numbers skipped (§5.1). The sheet's used range is about 71,500 rows, but the rest are blank. **Search (FR-03.2):** case-insensitive substring match on `po`, `article`, `model`, after 3 characters, at most 20 rows. Implemented with the `pg_trgm` extension and one GIN index on `lower(po || ' ' || article || ' ' || model)`; non-breaking spaces are replaced by spaces **in the index expression only**, never in the stored data.

### 3.4 `defects`

| Column | Type | Rule |
|---|---|---|
| `id` | `text` PK | **FTW Defect Code** (`100.01`, `320.04`, `360`, `1400`; check `^[0-9]{3,4}(\.[0-9]{2})?$`) for the adidas catalogue (ADR-026); `D001` … `D098` for the archived old catalogue (ADR-009, check `^D[0-9]{3}$`) |
| `name` | `text` not null | **FTW Defect Classification**, exactly as in the source, mixed case, brackets and typos included; never shortened (doc 06) |
| `description` | `text` null | Since 0009. The catalogue's **Description** (threshold): `<2 dots, <2mm`, `>3mm`, …; null when empty. Shown with the name wherever the name is shown, because many defects share a name |
| `severity` | `text` null | **Defect Category**: `MINOR`, `MAJOR`, `CRITICAL` (check). Null = no category, allowed only for FTW codes (the three Other Defects 200.18, 360, 1400); a `D###` row must have one |
| `ctq_code` | `text` null | **CTQ Defect Code** (`52.1`); equals the defect's `area_map.family_id` for the FTW catalogue. Old rows: the old `CTQ DEFECT CODE`, reference only |
| `ctq_category` | `text` null | **CTQ Defect Classification** ("Outer carton"); old rows: the old `DEFECT CLASSIFICATION`, reference only |
| `active`, `archived_at`, `archived_by` | | `archived_*` since 0009 (§5.2). An archived row has `active = false` |

The adidas catalogue (`reference/mapping/defect-ctq.md`, ADR-026) has 109 defects. Many share a name and differ by `description` (200.01 / 200.02); they stay separate defects. Category reference: MINOR = AQL 2.5, MAJOR = AQL 1.5, CRITICAL = AQL 0 (shown in the admin app; the app does not sample).

The 98 old rows (`D001` … `D098`, row *r* 2–99 of the old `DEFECT_LIST` is `D(r−1)`; D049 and D071 share a name) are archived by the first CTQ import and stay for the submissions that use them; §3.6 links each to its FTW defect.

### 3.5 Areas, sub-areas, CTQ classifications and the map

| Table | Columns |
|---|---|
| `areas` | `id` PK = **Code Area** (`100` … `1400`; old: `A01`…`A12`), `name`, `sort`, `active`, `archived_*` |
| `sub_areas` | `id` PK = **Code Sub-Area** (`310` … `360`; the implicit sub-area of an area without sub-areas has the area's code; old: `SA03L`), `area_id` FK, `name`, `sort`, `active`, `archived_*` |
| `families` | The **CTQ classifications** since ADR-026: `id` PK = CTQ Defect Code (`52.1`, check `^[0-9]{2}\.[0-9]{1,2}$`; old QIP families `F01`…`F15`), `name` = CTQ Defect Classification, `active`, `archived_*` |
| `area_map` | `id` PK (`M-320.04`; old `MAP-035-03`), `area_id`, `sub_area_id`, `family_id`, `defect_id` FKs, `active`, `archived_*`; unique (`sub_area_id`, `family_id`, `defect_id`) |

**The adidas catalogue** (ADR-026): 10 areas (100 PACKING AND LABELING, 200 INSIDE THE SHOE, 300 UPPER, 400 BOTTOM AND STOCKFITTING, 500 ASSEMBLING, 600 CLEATS AND SPIKES, 1100 SLIDES/SANDALS, 1200 KNITTING UPPER, 1300 NO SEW, 1400 OTHER DEFECTS); 15 sub-areas: 310 UPPER MATERIALS, 320 UPPER STITCHING, 330 UPPER TREATMENTS, 340 UPPER APPEARANCE, 350 LACES / VELCROS / SPEED LACE, 360 OTHER DEFECTS under 300, plus one implicit sub-area per other area; 34 CTQ classifications; one map row per defect (109). The tablet shows the area as a button, the sub-areas of UPPER in a modal, never an implicit sub-area (doc 05 §11).

**The old map** (`Footwear_Defect_Mapping_Database_v2.xlsx`: 12 areas A01–A12 bound to the shoe pills, 437 rows, Medial Quarter mirrors Lateral Quarter) is archived by the first CTQ import and stays for old submissions.

**Integrity rules** (constraints and the import / admin validation, §5): every `sub_areas.area_id` exists; every `area_map` row refers to existing rows; a sub-area belongs to exactly one area; an FTW defect has exactly one map row and its code starts with its sub-area code (or its area code when the sub-area is implicit), except that defect `360` and `1400` equal their container's code; `defects.ctq_code` equals its map row's `family_id`; a CTQ code has one name; every active defect has at least one active map row (warning, not an error). The fixed set A01–A12 no longer applies.

### 3.6 `legacy_defect_map` (since 0009, ADR-026)

| Column | Type | Rule |
|---|---|---|
| `legacy_defect_id` | `text` PK, FK `defects` | A `D###` defect |
| `defect_id` | `text` not null, FK `defects` | The FTW defect it is reported as |
| `updated_at`, `updated_by` | | Last change (admin or import) |

98 rows from `reference/mapping/legacy-defect-map.csv` (owner, 28 Nov 2026; D026 → 1400, D098 and D055 → 340.11). Several old defects may point to one FTW defect; no FTW defect needs an old one. Used only by the reporting views (§8); a submission is never changed by it.

## 4. Submissions

One row of `submissions` is one Submit PO (ADR-003).

### 4.1 `submissions`

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | The **submission UUID** created by the tablet when the PSI taps KIRIM. Idempotency key (BR-06) |
| `display_no` | `bigint` identity, unique | Human number for the admin app and reports (`M100-000123`) |
| `payload_sha256` | `bytea` not null | SHA-256 of the JSON part exactly as received (doc 04 §4.3) |
| `sealed_at` | `timestamptz` not null | When the PSI tapped KIRIM |
| `received_at` | `timestamptz` not null default now() | When the API wrote it |
| `inspection_date` | `date` not null | Date of `sealed_at` in WIB (stored, so reports need no time-zone math) |
| `app_version` | `text` | |
| `device_id` | `uuid` FK `devices` | The tablet that sent it |
| `username`, `level` | `text` not null | Snapshot of the PSI (checked against the token) |
| `factory`, `cell` | `text` not null | Snapshot (`F 3`, `F3-10`) |
| `po`, `article`, `model`, `destination` | `text` not null | Snapshot copied from `pos` at write time |
| `order_qty` | `integer` not null | Snapshot |
| `podd`, `crd` | `date` null | Snapshot |
| `partial_no` | `smallint` null | 1–99; null when the PO is not partial (ADR-013) |
| `partial_qty` | `integer` null | 1 … `order_qty`; null when not partial. Check: both null or both set |
| `counting_rule` | `text` not null | `'ADR-019'` for entered counts (PSI lv.1); `'ADR-008'` for tapped counts (PSI lv.2 since ADR-021 and older payloads); CHECK: one of the two |
| `qty_rework`, `qty_bgrade_inspections` | `integer` not null | REWORK and B-GRADE inspections started (the tablet's `counts`); in ADR-019 rows informational only, in no formula |
| `qty_rework_approved` | `integer` null | `counts.reworkApproved`: pairs repaired, re-inspected and passed; 0 for an empty new input, NULL when absent from a payload sealed before ADR-022; CHECK 0 ≤ value ≤ `qty_rework` (BR-11) |
| `photo_rule` | `text` null | PSI lv.2: `'ALL'` when the payload has `photoRule: 'ALL'`, otherwise `'TOP5'`; PSI lv.1: NULL; existing PSI lv.2 rows also keep NULL (read as Top 5). Set at insert, immutable |
| `qty_no_defect` | `integer` null | ADR-008 rows: NO DEFECT taps (not null). ADR-019 rows: null (NO DEFECT no longer exists) |
| `qty_inspection` | `integer` not null | ≥ 1 (check). ADR-019: entered by the PSI (`counts.qtyInspection`). ADR-008: `rework + bgrade_inspections + no_defect` |
| `qty_a_grade` | `integer` not null | ADR-019: `qty_inspection − qty_defect` (BR-01, findings-based). ADR-008: = `qty_no_defect` |
| `qty_b_grade` | `integer` not null | Sum of `qty` of B-GRADE findings |
| `qty_defect` | `integer` not null | Sum of `qty` of all findings |
| `rft` | `numeric(8,5)` not null | `qty_a_grade / qty_inspection` (a fraction, 0.60000 = 60,0%) |
| `defect_rate` | `numeric(8,5)` not null | `qty_defect / qty_inspection`; can exceed 1 |
| `photo_count` | `smallint` not null | Number of `submission_photos` rows |

**Partial text.** The sheet's `P1 1.200 OF 10.002` is a display value, computed when needed (admin app, exports) as `P<partial_no> <partial_qty> OF <order_qty>` with Indonesian number format. It is not stored. The Home info strip shows `P1 · 1.200 dari 10.002`.

**Immutability.** A trigger rejects every `UPDATE` and `DELETE` on `submissions`, `submission_findings` and `submission_photos`; role `m100_app` also has no DELETE grant. There is no void. An admin correction adds a revision (§4.4, ADR-024) and leaves these rows exactly as written.

Constraints (database level, so a bug in the API cannot store inconsistent numbers):
- `CHECK (qty_rework_approved IS NULL OR (qty_rework_approved >= 0 AND qty_rework_approved <= qty_rework))`; NULL preserves unknown older values, never converted to 0;
- `CHECK (photo_rule IS NULL OR (level = 'PSI lv.2' AND photo_rule IN ('TOP5', 'ALL')))`; NULL means PSI lv.1 or an existing PSI lv.2 row sealed before ADR-022 (Top 5 rule);
- every row: `qty_inspection >= 1`; `qty_b_grade <= qty_defect`; the check on `partial_*` above; `counting_rule IN ('ADR-008', 'ADR-019')`;
- `counting_rule = 'ADR-019'`: `qty_no_defect IS NULL`; `qty_inspection >= qty_defect`; `qty_a_grade = qty_inspection - qty_defect`; `qty_inspection <= COALESCE(partial_qty, order_qty)` (BR-10);
- `counting_rule = 'ADR-008'`: `qty_no_defect IS NOT NULL`; `qty_inspection = qty_rework + qty_bgrade_inspections + qty_no_defect`; `qty_a_grade = qty_no_defect`.

**ADR-021 (29 Oct 2026).** PSI lv.2 submissions count their pairs with taps again and are stored as `counting_rule = 'ADR-008'` (`level = 'PSI lv.2'`), with the ADR-008 calculation; no migration. The upper limit (pairs ≤ `COALESCE(partial_qty, order_qty)`) is checked by the tablet and the API (doc 04 §4.2 rule 3), not by a database check: older `ADR-008` rows were written without it.

**Migration 0006 (ADR-019).** Adds `counting_rule` with default `'ADR-008'` (so every existing row is marked by the add itself, without an `UPDATE`, which the immutability trigger would refuse), then drops the default so the API must name the rule; drops `NOT NULL` on `qty_no_defect`; replaces `submissions_qty_inspection_sum_check` and `submissions_qty_a_grade_check` by the per-rule checks above; makes the views read `s.counting_rule` instead of the constant `'ADR-008'`. Existing rows are not changed. The API computes all totals itself from the tablet's counts and findings (doc 04 §4.1); the database re-checks `qty_defect` and `qty_b_grade` against the findings in the same transaction (§6.3).

**Migration 0007 (ADR-022).** Adds nullable `qty_rework_approved` and `photo_rule` and the CHECKs above. Existing rows keep both columns NULL: no backfill and no UPDATE (ADR-022 decision 4, amended 30 Oct 2026). The immutability trigger and grants stay unchanged. No existing counts, rates or payload hashes are recalculated. New inserts explicitly store the rule and approval value. Reporting views expose both columns (§8).

### 4.2 `submission_findings`

One row per inspection type + area + sub-area + defect.

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK, not null | `ON DELETE RESTRICT` |
| `inspection_type` | `text` | `REWORK` or `B-GRADE` |
| `area_id`, `sub_area_id`, `family_id`, `defect_id` | `text` | FKs to the master tables. For the adidas catalogue `family_id` is the CTQ code and `sub_area_id` may be an implicit sub-area (§3.5, ADR-026) |
| `defect_name`, `severity` | `text` | Snapshot of `defects` at write time. `severity` is null for a defect without category (since 0009; ADR-026) |
| `defect_description` | `text` null | Since 0009: snapshot of `defects.description`; null for rows written before 0009 and for defects without one. Added as a nullable column, so no existing row is updated |
| `qty` | `integer` | ≥ 1 |
| `first_recorded_at` | `timestamptz` | When the PSI first tapped it; used for ranking ties |

Unique on (`submission_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). Index on `defect_id` and on (`area_id`). `submission_revision_findings` (§4.4) gets the same two changes in 0009.

### 4.3 `submission_photos`

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint` identity PK | |
| `submission_id` | `uuid` FK | |
| `defect_id` | `text` | The defect the photo belongs to |
| `object_key` | `text` not null | Key in the photo store, §7 |
| `sha256` | `bytea` | Of the JPEG, matched against the tablet's value |
| `size_bytes` | `integer` | ≤ 1 MB |

Unique on (`submission_id`, `defect_id`): at most one photo per defect (AC-10.5). **Photo rule** (ADR-022, FR-10, BR-04): a PSI lv.2 submission with `photo_rule = 'ALL'` has exactly one photo for each distinct defect with a finding. With `'TOP5'` or legacy NULL on PSI lv.2, the older Top 5 rule applies (extra photos of defects previously in the Top 5 remain allowed). A PSI lv.1 submission has none and `photo_rule IS NULL`. The API checks the selected rule before writing; at most 98 distinct defects/photos.

### 4.4 Revisions (ADR-024, migration 0008)

A correction by an admin (PRD FR-17) is a **revision**: a complete new version of the correctable fields, findings and photos of one submission. The original (revision 0) stays in §4.1–§4.3. The **effective version** of a submission is its highest `revision_no`, or the original when it has none.

`submission_revisions`, one row per correction:

| Column | Type | Rule |
|---|---|---|
| `id` | `uuid` PK | Created by the admin app per save; idempotency key of the correction (doc 04 §8.1) |
| `submission_id` | `uuid` FK `submissions`, not null | `ON DELETE RESTRICT` |
| `revision_no` | `integer` not null | 1, 2, …; unique with `submission_id`; the previous highest + 1 (checked in the write, §6.5) |
| `request_sha256` | `bytea` not null | SHA-256 of the JSON part as received; a repeat with the same `id` and another hash is `409` |
| `created_at` | `timestamptz` not null default now() | |
| `admin_id` | `integer` FK `admins`, not null | Who corrected |
| `admin_username` | `text` not null | Snapshot |
| `reason` | `text` not null | CHECK `char_length(btrim(reason)) BETWEEN 10 AND 500` |
| `sealed_at`, `inspection_date` | as `submissions` | Corrected inspection time; `inspection_date` is its WIB date |
| `username`, `factory`, `cell` | `text` not null | Snapshot; `username` of a `psi_users` row with the original's level |
| `po`, `article`, `model`, `destination`, `order_qty`, `podd`, `crd` | as `submissions` | Copied from `pos` when `po` changed, else from the previous version (ADR-024 decision 6) |
| `partial_no`, `partial_qty` | as `submissions` | Same CHECK |
| `qty_rework`, `qty_bgrade_inspections`, `qty_rework_approved`, `qty_no_defect`, `qty_inspection`, `qty_a_grade`, `qty_b_grade`, `qty_defect`, `rft`, `defect_rate`, `photo_count` | as `submissions` | `qty_rework_approved` not null (a revision always states it, 0 when empty) |
| `changes` | `jsonb` not null | The changed fields with old and new values, the findings added, removed or changed, the photos replaced or added; shown by the history and the audit log |

Not in a revision, read from `submissions` for every version: `id`, `display_no`, `payload_sha256`, `received_at`, `app_version`, `device_id`, `level`, `counting_rule`, `photo_rule`. The CHECKs of §4.1 apply to a revision too. Those that depend on `counting_rule` need the parent row, which a CHECK cannot read, so a constraint trigger `submission_revisions_rule_check` enforces them.

`submission_revision_findings`: the columns of `submission_findings` with `revision_id` (FK `submission_revisions`) instead of `submission_id`; unique on (`revision_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`). `first_recorded_at` is kept from the finding it replaces; a finding the admin adds gets the revision's `created_at`.

`submission_revision_photos`: the columns of `submission_photos` with `revision_id` instead of `submission_id`; unique on (`revision_id`, `defect_id`). `object_key` is **not** unique, because a kept photo points to the object of an earlier version.

**Immutability.** The three tables have the trigger of §4.1 (no UPDATE, DELETE or TRUNCATE); `m100_app` has SELECT and INSERT only.

**Effective version.** The unique index on (`submission_id`, `revision_no`) also serves "newest revision of a submission". The internal view `v_effective_submissions` (§8) joins each submission with its newest revision.

## 5. Master data: import and administration

### 5.1 One-time import (`scripts/import-master`)

Run by QIP Digital from CSV/XLSX exports of the old sheets and the mapping workbook; no Google access is needed.

| Input | Target | Notes |
|---|---|---|
| `USER_LIST` (csv) | `psi_users` | §3.1 rules |
| `DB_CELL` (csv) | `factories`, `cells` | §3.2 rules |
| `ALL_PO_MASTER` (csv) | `pos` | All text kept as is; dates parsed from ISO text (or a workbook date); rows with empty `PO` or an `ORDER QTY` that is not a whole number ≥ 1 are reported and skipped; repeated PO numbers as below |
| `DEFECT_LIST` (csv) | `defects` | Row order gives `D001…`; the file must have exactly 98 rows or the import stops |
| `Footwear_Defect_Mapping_Database_v2.xlsx` | `areas`, `sub_areas`, `families`, `area_map` | 12 areas, 437 rows; every `DEFECT_ID` must exist in `defects` and its name must equal the workbook's name |

The four old sheets come either as one exported workbook (`.xlsx`) or as four CSV files (`USER_LIST.csv`, or `… - USER_LIST.csv` as Google Sheets names a downloaded tab), never mixed. `FINISH PRODUCTION` / `Balance Prod` are not imported until PRD OQ-06 is decided (`pos.finished` stays null).

**Repeated PO numbers** (decided 21 Oct 2026). The old sheet lists some PO numbers more than once. Rows of one PO that agree in every imported column (`ARTICLE`, `MODEL`, `DESTINATION`, `ORDER QTY`, `PODD`, `CRD`, compared after parsing) are one PO. If any of them differ, **every** row of that PO number is skipped and reported as a conflict: no row is chosen, and quantities are never added up without an approved business rule. Conflicts are found over the whole sheet before anything is written, so no copy of a conflicting PO is ever imported. The admin adds such a PO by hand once the right values are known (§5.2).

**Skipped versus invalid.** Skipped PO rows (empty `PO`, unusable `ORDER QTY`, conflicting PO numbers) are counted and listed in the report, and the rest is imported. Invalid data stops the whole import before anything is written: a missing sheet or column, `DEFECT_LIST` without exactly 98 rows, an unknown `CLASSIFICATION`, a PSI row without a name, a cell listed under two factories, areas other than A01–A12, a mapping row that points to an unknown area, sub-area, family or defect, or a workbook defect name that differs from `DEFECT_LIST`.

The import runs in one transaction, prints a report (non-empty rows, identical duplicates merged, conflicting PO numbers and their rows, other skipped rows with reasons, unique POs, then inserted / updated / unchanged per table), supports `--dry-run` (the same writes, rolled back), and can be repeated: it upserts by natural key and never deletes. It writes one `audit_log` row per real run (counts and PO numbers, no names) and increments `master_version` only when a row was inserted or changed, so a second identical run changes no data. A defect's family is not stored on `defects`; every map row of a defect carries the family given by `Defect_Master`, and `/master-data` takes it from there.

 |
| `CTQ Defect Classification` | `Stitch / Seam appearance` | Required; one name per CTQ code in the file |
| `FTW Defect Code` | `320.01` | Required, unique in the file; starts with `<Code Sub-Area>.` (or `<Code Area>.` when no sub-area), or equals that code (`360`, `1400`) |
| `FTW Defect Classification` | `WRONG STITCH LENGTH` | Required; stored exactly as written |
| `Description` | `not 9-10 stitches/inch` | Optional |
| `Defect Category` | `MINOR` | `MINOR`, `MAJOR`, `CRITICAL` or empty (no category); case-insensitive, stored upper case |

**Sheet `Legacy Map`** (optional; CSV: a second file named `*legacy*.csv`): `Legacy Defect ID` (an existing `D###`) and `FTW Defect Code` (a defect of the `Defects` sheet or already stored).

**Validation** (any error applies nothing; every error is listed with its row, AC-14.3): missing or extra header, the rules above, a code that is stored with another meaning (an area code already used as a sub-area code of another area, an FTW code under another area), a used row whose ID would change (§5.2).

**Writing** (one transaction): upserts areas, sub-areas, CTQ classifications, defects, map rows and legacy rows by their code; a changed text writes the new text; nothing is deleted. With `--archive-missing` (admin: **Arsipkan yang tidak ada di file**) every active area, sub-area, CTQ classification, defect and map row that is not in the file is archived (§5.2), and the dry run lists them. One `audit_log` row per real run (counts and codes) and one `master_version` bump when anything changed. The first CTQ load runs with `--archive-missing` and so archives the old catalogue of §3.4–§3.5.

### 5.2 Administration (FR-14, doc 05 §20)

After the import, master data is maintained in the admin web app by people with an `admins` account:

| Subject | Operations |
|---|---|
| PSI users | add, rename, change level, deactivate / reactivate |
| Factories and cells | add, rename, deactivate / reactivate |
| POs | search, add or edit one PO, **import a CSV/XLSX of POs** (upsert by `po`, dry-run report first, never deletes) |
| Defects and area map | view; deactivate / reactivate a defect or a map row; import the catalogue (§5.1a). **Super Admin** (ADR-026): add and edit areas, sub-areas, CTQ classifications, defects (name, description, category, CTQ) and map rows, edit the legacy map |
| Submissions | list (DataTable), filter, open, view photos, export CSV (read-only) |
| Admins | add, deactivate, reset password; **Super Admin**: give or remove the `super_admin` role |
| Every master table (PSI users, factories, cells, POs, areas, sub-areas, CTQ, defects, map rows, legacy map) | **Super Admin**: edit every field; **delete** (layered, below); show archived rows; **restore** |

Every change writes an `audit_log` row (`at`, `actor`, `action`, `entity`, `entity_id`, `details` JSON with old and new values) and increments `master_version` when it affects what tablets download.

**Roles** (since 0009, ADR-026 decision 6). `admins.role` is `admin` (the rights above without the Super Admin parts) or `super_admin`. At least one active `super_admin` must remain; nobody removes their own role. Beyond the role: `403 FORBIDDEN` (doc 04 §6).

**Layered delete** (ADR-026 decision 5). A row is **in use** when a submission, a revision or a finding refers to it (by foreign key, or by the snapshot keys `username` + `level`, `factory`, `cell`, `po`) or another master row does (a factory's cells, an area's sub-areas, a CTQ's or defect's map rows, a legacy row). Delete of an unused row removes it. Delete of a used row **archives** it: `active = false`, `archived_at = now()`, `archived_by = 'admin:<username>'`. Archived rows are not sent to tablets, are hidden in the admin lists unless the Arsip filter is on, and keep showing on submissions and reports. **Restore** clears `archived_*` and leaves the row inactive. The ID of a used row cannot change; only its texts. Every delete, archive and restore writes one `audit_log` row (`master.delete`, `master.archive`, `master.restore`) with the old values.

### 5.3 Operations tables

| Table | Columns |
|---|---|
| `devices` | Managed by the CLI `device:add` / `device:revoke` / `device:list` (no admin screen). `id` uuid PK, `label` unique, `key_sha256` bytea unique, `created_at`, `revoked_at` null, `last_seen_at` null. Only the SHA-256 of the device key is stored (ADR-014) |
| `admins` | `id` PK, `username` unique, `password_hash` (argon2id), `role` (`admin` | `super_admin`, since 0009), `active`, `created_at`, `last_login_at`, `failed_logins`, `locked_until` |
| `audit_log` | `id` bigint identity, `at` timestamptz, `actor` text (`admin:<username>`, `script:<name>`, `system`), `action`, `entity`, `entity_id`, `details` jsonb |
| `settings` | `key` text PK, `value` text — `master_version`, `submit_enabled` |

## 6. Writing a submission

### 6.1 Order of operations

```mermaid
sequenceDiagram
  participant T as Tablet
  participant A as API
  participant P as PhotoStore
  participant D as PostgreSQL
  T->>A: POST /submissions (multipart)
  A->>A: device key, token, rate limit, validate (doc 04 §4.2)
  A->>D: SELECT submission by uuid
  alt already written, same hash
    A-->>T: 200 (stored result)
  else already written, different hash
    A-->>T: 409 SUBMISSION_UUID_REUSED
  else new
    A->>P: put photos (parallel, deterministic keys)
    A->>D: BEGIN; INSERT submission, findings, photos; COMMIT
    A-->>T: 201 (displayNo, totals)
  end
```

1. **Look up the UUID.** If a row exists with the same `payload_sha256`, return its stored result (`200`); with a different hash, `409` (BR-06).
2. **Validate** (doc 04 §4.2) using the master tables, in one read-only transaction at `REPEATABLE READ`, so a master edit during validation cannot produce a half-valid result.
   Independently validate `counts.reworkApproved` when supplied (integer, 0…`counts.rework`) and photo coverage under `photoRule` (doc 04 §4.2); older payloads without the marker retain Top 5. Persist the approval value and derived stored photo rule in the same submission transaction; CHECKs enforce BR-11 and the marker's level.
3. **Put photos** into the store under deterministic keys (§7). Putting the same key again overwrites it with identical bytes, so this step is safe to repeat. A row must never point to a missing object, so photos go first.
4. **Write the rows** in **one transaction**: `INSERT INTO submissions … ON CONFLICT (id) DO NOTHING RETURNING …`; if nothing was returned a concurrent attempt won, so read it and answer as in step 1; otherwise insert the findings and photo rows with the snapshot columns filled from the master tables inside the same transaction, then re-check `qty_defect` and `qty_b_grade` against the findings (`SELECT sum(qty)`); a mismatch rolls back and returns `500 INTERNAL`.
5. **Answer** `201` with `displayNo` and the totals.

### 6.2 Crashes and retries

| Crashed after | Left behind | The retry (same UUID, same bytes) |
|---|---|---|
| Validation | nothing | starts normally |
| Some photos put | objects without rows | overwrites them, continues |
| Transaction begun, not committed | nothing (rolled back) | writes it |
| Commit, before the answer | a complete submission | step 1 returns `200` with the stored result |

Objects whose key has no `submission_photos` or `submission_revision_photos` row and are older than 24 hours are removed by a weekly sweep (`scripts/sweep-photos`, `--dry-run` first). A submission is therefore always complete or absent; nothing needs repair. The same holds for a correction (§6.5).

### 6.3 Totals

Computed by the API from the tablet's `counts` and `findings` with the ADR-019 rules and **verified in the database** (§4.1). Formulas: Qty Inspection = `counts.qtyInspection` as entered by the PSI; Qty Defect = Σ `qty` (defect findings, not defective pairs); Qty B-Grade = Σ `qty` of B-GRADE findings; Qty A-Grade = Qty Inspection − Qty Defect; `rft` = A-Grade ÷ Qty Inspection; `defect_rate` = Qty Defect ÷ Qty Inspection (so `rft + defect_rate = 1`). Qty Inspection is at least 1 and at least Qty Defect, and at most the partial quantity or `order_qty` (BR-10), so the rates always have a denominator and A-Grade is never negative. The request carries no totals: the API computes them itself and the database checks them again in the same transaction, so neither the tablet nor a client can store totals that disagree. A payload with tapped counts (PSI lv.2 since ADR-021, or an older app version; `counts.noDefect` instead of `counts.qtyInspection`, doc 04 §4.1) is computed with the ADR-008 formulas (Qty Inspection = rework + B-GRADE inspections + NO DEFECT; Qty A-Grade = NO DEFECT) and stored with `counting_rule = 'ADR-008'`. Fractions are stored with 5 decimals; screens and exports show percentages with one decimal and an Indonesian decimal comma.

The independent BR-11 CHECK verifies `qty_rework_approved` against `qty_rework` in this transaction; it does not alter Qty Inspection, Qty Defect, Qty A-Grade or either rate. Report-only figures use ADR-022 decision 7 (PRD FR-12). NULL approval values and dependent figures display "—" for older submissions; their NULL photo rule also displays "—" (CSV fields empty). Photo coverage follows the stored rule (§4.3), and `photo_count` equals the inserted photo rows.

### 6.4 Time

`sealed_at` comes from the tablet and is rejected if more than 5 minutes in the future (R7). `received_at` is the server clock. `inspection_date` is the WIB date of `sealed_at`.

### 6.5 Writing a correction (ADR-024)

`POST /v1/admin/submissions/{id}/revisions` (doc 04 §8.1), in this order:

1. **Look up the revision id.** If a row with this `id` exists: same `request_sha256` → `200` with the stored result; another hash → `409 CONFLICT`.
2. **Validate** at `REPEATABLE READ` against the master tables and the effective version: `baseRevisionNo` equals the current highest `revision_no` (0 without revisions), else `409 REVISION_CONFLICT`; the reason; the PSI, cell and PO exist (active or not); the PSI's level equals the original's; the counts, findings and photos by doc 04 §4.2 rules 3–8 for the original's `counting_rule` and `photo_rule` (a finding's map row may be inactive). The totals are computed with the shared engine, as for a submission (§6.3).
3. **Put new photos** under `submissions/<yyyy>/<MM>/<uuid>/r<n>/<defectId>.jpg` (§7). Safe to repeat.
4. **One transaction:** take a transaction advisory lock on the submission (`pg_advisory_xact_lock`; not `FOR UPDATE`, which needs an UPDATE grant `m100_app` does not have), check `baseRevisionNo` again, `INSERT INTO submission_revisions … ON CONFLICT (id) DO NOTHING`, the findings and photo rows (a kept photo copies `object_key`, `sha256` and `size_bytes` of the earlier row), re-check `qty_defect` and `qty_b_grade` against the findings, and the `audit_log` row (`submission.revise`).
5. **Answer** `201` with the new effective detail.

A crash before the commit leaves at most photo objects without rows, which the sweep removes; a retry with the same revision id completes the correction.

## 7. Photo storage

- **Interface.** `PhotoStore` (doc 03 §5.2): `put`, `get` (stream), `exists`, `delete`, `probe`, `list` (for the orphan sweep). Implementations: `S3PhotoStore` (any S3-compatible server, using `@aws-sdk/client-s3` with path-style addressing) and `DiskPhotoStore` (a folder, `PHOTO_DIR`).
- **Bucket and key.** Bucket `m100-photos`, private, no public access. Key: `submissions/<yyyy>/<MM>/<submission uuid>/<defect id>.jpg`, for example `submissions/2026/10/0f6b6c1e-6a52-4c9f-9a3e-5d7a2b0c41f2/D035.jpg` (old catalogue) or `…/320.04.jpg` (adidas catalogue, ADR-026). The year and month come from the original's `inspection_date`. A photo added or replaced by a correction (ADR-024): `submissions/<yyyy>/<MM>/<submission uuid>/r<revision no>/<defect id>.jpg`, with the year and month of the original's key, also when the correction changes the inspection date.
- **Content.** JPEG, ≤ 960 px on the long edge; the tablet resizes to ≤ 500 KB (AC-10.1, ADR-022), the API accepts ≤ 1 MB per photo. The API checks the JPEG signature and SHA-256; it does not re-encode.
- **Access.** Admins view a photo through `GET /v1/admin/photos/{id}` (a `submission_photos` row) or `GET /v1/admin/revision-photos/{id}` (a `submission_revision_photos` row); both check the admin session and stream the object. A tablet reads only the photos of the effective version of its own corrected submissions (`GET /v1/submissions/{id}/corrections/{revisionNo}/photos/{defectId}`, doc 04 §3.4, ADR-024). No pre-signed URLs and no public address are used.
- **Volume.** Up to 98 photos per PSI lv.2 submission (one per defect), plus one JSON part: 99 multipart parts, within the 100-part parser ceiling and 100 MB body limit (doc 04 §7). ADR-022 expects about 11 photos for a typical PO; capacity testing uses 15 photos per PSI lv.2 submission.
- **Retention.** Kept indefinitely. Delete only through a reviewed script after a written decision.

## 8. Reporting

Leader Quality no longer reads `DATA_INSPECTION` for this data (ADR-018). Three routes, none of which write:

1. **Admin app:** filterable submission list, detail with photos and revision history, corrections (ADR-024), CSV export (columns of `v_submissions` plus Top 5).
2. **Views** for reporting tools, readable by the database role `m100_report` (read-only, no access to base tables or to `devices`/`admins`):

| View | One row per | Content |
|---|---|---|
| `v_submissions` | submission | The **effective version** (§4.4): `display_no`, `inspection_date`, `sealed_at` (WIB), `username`, `level`, `factory`, `cell`, PO fields, `partial_text`, all `qty_*` (including nullable `qty_rework_approved`), `rft`, `defect_rate`, `photo_count`, `counting_rule`, `photo_rule`, and since 0008 `revision_no` (0 = original), `corrected_at`, `corrected_by`, `correction_reason` (null for the original) |
| `v_findings` | finding of the effective version | submission keys plus area, sub-area, family, defect, severity, `inspection_type`, `qty`; since 0009 `defect_description` and the **catalogue columns** `catalog_defect_id`, `catalog_defect_name`, `catalog_description`, `catalog_category`, `catalog_ctq_code`, `catalog_ctq_name`, `catalog_area_id`, `catalog_area_name`, `catalog_sub_area_id`, `catalog_sub_area_name`: the finding's own defect, or for a `D###` finding the FTW defect of `legacy_defect_map` (null when unmapped) (ADR-026 decision 3) |
| `v_defect_totals` | submission + defect | total `qty` over areas and types, `rank_in_submission` by the Top 5 order (quantity, then severity CRITICAL > MAJOR > MINOR > none, then first recorded), `has_photo`; since 0009 the catalogue columns of `v_findings` |
| `v_top5` | submission + rank ≤ 5 | `v_defect_totals` filtered |

Migration 0008 rebuilds the four views on `v_effective_submissions` (internal, not granted to `m100_report`), so every reporting tool sees corrected figures without a change; existing columns keep their names and meaning.

3. A BI tool (Looker Studio, Metabase, Power BI) connected to the views with `m100_report`. The owner plans a central QIP dashboard that will read these views (PRD OQ-13).

## 9. How the numbers differ from the old AppSheet rows

Under ADR-019 Qty Defect counts defect findings and Qty A-Grade = Qty Inspection − Qty Defect, so Qty Inspection = A-Grade + Qty Defect and RFT + Defect Rate = 100%. Example (ADR-019): the PSI enters Qty Inspection 30 and records 10 REWORK pairs with 8 findings and 2 B-GRADE pairs with 3 findings → Qty Defect 11, B-Grade 3, A-Grade 30 − 11 = 19, RFT 63,3%, Defect Rate 36,7%. This is the same convention as the old AppSheet rows (A-Grade = Qty Inspection − Total Defect).

ADR-008 rows differ: A-Grade was the NO DEFECT taps, so the same pairs (with 18 NO DEFECT taps) gave A-Grade 18 and RFT 60,0%, and RFT + Defect Rate need not add to 100%. ADR-008 rows keep their stored figures and are never recalculated. Every view carries `counting_rule` (`ADR-008` or `ADR-019`, from the row) so a combined report can tell them apart; in ADR-019 rows `qty_no_defect` is empty.

**Metric definition.** Pass Rate (RFT) in ADR-019 rows is a findings-based operational metric, (Qty Inspection − Qty Defect) ÷ Qty Inspection, not a pair-based first-time yield: a pair with three findings lowers A-Grade by 3 (ADR-019 decision 4).

## 10. Readiness checks (API)

The API reports each check in `GET /system/status`. Submit PO is disabled (`503 SUBMIT_DISABLED`) and the reason is shown in the gear menu if any fails:

| Id | Check |
|---|---|
| `DB` | The database answers and the migrations are at the expected version |
| `MASTER_DATA` | Active `psi_users`, `cells`, `defects`, `areas` and `area_map` rows exist; the integrity rules of §3.5 hold. Since ADR-026 the catalogue has no fixed size (before: exactly 98 defects and 12 areas, which the CTQ catalogue would fail) |
| `PHOTO_STORE` | A probe object can be put, read and deleted |
| `SUBMIT_ENABLED` | `settings.submit_enabled` is true (an admin or script can switch submitting off for maintenance) |

Checks run at start, every 5 minutes, and every 30 seconds while any is failing, so a repaired store re-enables submitting without a restart. Login and inspection keep working offline on tablets while Submit PO is disabled; submissions wait in the outbox.

## 11. Capacity and backup

| Item | Estimate |
|---|---|
| Rows | ≈ 290 submissions a month today (design: 3,000), each ≈ 12 findings → < 40k findings a month; the database stays far below 1 GB for years |
| `pos` | ≈ 34,000 rows (33,996 at import) ≈ 7 MB with its index |
| Photos | §7 |
| Backup | Nightly `pg_dump` (custom format) and a copy of the photo store to another disk or machine, 14 daily and 12 monthly copies; a restore test at pilot start and every quarter (doc 03 §7.6). Recovery point: up to 24 hours; tablets keep unsent sessions and photos for 7 days after confirmation |

## 12. Decisions taken in this document

| # | Decision | Why |
|---|---|---|
| Q1 | One `submissions` row plus findings and photos rows replaces the 276-column row; no slots, no LINK formulas. | The wide row existed to fit AppSheet; PostgreSQL needs none of it |
| Q2 | The submission UUID is the primary key; `display_no` is the human number. | The tablet already creates a UUID and idempotency becomes a constraint |
| Q3 | Snapshots of user, PO and defect text are copied into each submission and finding. | History must not change when master data is edited |
| Q4 | Submissions are fully immutable: no edit, no delete, no void in release 1. A mistaken submission is handled outside the app by the database owner and noted in the runbook. **Amended 19 Nov 2026 (ADR-024):** an admin corrects it by adding a revision (§4.4); stored rows still never change and nothing is deleted or voided. | Keeps reports trustworthy and traceable; replaces "append only" (BR-07) |
| Q5 | Photos go to the store before the transaction; a weekly sweep removes orphans. | A row never points to a missing object, and no repair step is needed |
| Q6 | Percentages are stored as fractions with 5 decimals. | Display rounding is a screen concern |
| Q7 | Master data is imported once from CSV/XLSX exports, then edited in the admin app. | Answer of 20 Oct 2026; no Google access needed |
| Q8 | Photos are read back only through the admin API. **Amended 19 Nov 2026 (ADR-024):** a tablet also reads the photos of its own corrected submissions, with its device key and the author's token. | No public or pre-signed URLs to protect |
| Q9 | (ADR-024) A correction is a complete copy, not a diff; the effective version is the newest revision. | Views and the tablet read one version without replaying changes; every earlier version stays readable |
