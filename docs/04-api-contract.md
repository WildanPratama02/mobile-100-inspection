# PSI Inspection Report — API Contract

| | |
|---|---|
| Version | 2.7 — 1 Dec 2026 (ADR-028): SHAS of a PO for the tablet (§3, §3.5), `SHAS_NOT_FOUND`, SHAS limits (§7), SHAS admin endpoints (§8.3), A21. 2.6 — 28 Nov 2026 (ADR-027): `soilingAreas` and `soilingMap` in `/master-data` (§3.2), `soilingAreaId` of a finding (§4.1, §4.2), soiling admin endpoints (§8.2). 2.5 — 28 Nov 2026 (ADR-026): adidas CTQ / FTW catalogue in `/master-data` (§3.2) and in the IDs of a finding (§4.2), `FORBIDDEN`, admin editing with roles, layered delete, archive and restore, legacy map, catalogue import options (§8.2). 2.4 — 19 Nov 2026 (ADR-024): admin corrections as revisions (§8, §8.1), the tablet reads corrections of its own submissions (§3, §3.4), `REVISION_CONFLICT`, A20. 2.3 — 30 Oct 2026 (ADR-022): `counts.reworkApproved`, `photoRule`, per-defect photos, 100 MB body limit, admin detail and CSV fields. v2.2 — 29 Oct 2026: PSI lv.2 sends `counts.noDefect` again (tapped counts, ADR-021); tapped counts above the partial quantity / `ORDER QTY` are refused (§4.1, §4.2 rule 3, A18). 2.1 — 27 Oct 2026: `counts.qtyInspection` entered by the PSI, `noDefect` only for sessions sealed before the update (ADR-019, §4.1, §4.2, A17). v2.0 — 20 Oct 2026, rewritten for ADR-018 (PostgreSQL and object storage). v1.x (Google Sheets) is superseded |
| Date | 1 Dec 2026 |
| Machine-readable spec | [`04-openapi.yaml`](04-openapi.yaml) (OpenAPI 3.1) |
| Related | [01 PRD](01-prd.md) FR-01, FR-03, FR-11, FR-13, FR-14, FR-16, FR-17, FR-18; [02 Data Design](02-data-design.md); [07 Decision Log](07-decision-log.md) ADR-006, 008, 013, 014, 018, 019, 021, 022, 023, 024, 026, 027, 028 |

This document explains the rules behind the OpenAPI file: who may call what, what the API checks, and how the tablet must react to each answer. Where the two disagree, `04-openapi.yaml` is corrected to match this text. Two audiences use the API: the **tablet app** (§2–§7) and the **admin web app** (§8).

## 1. Conventions

- Base path `/v1`. Breaking changes get `/v2`; additions (new optional fields, new endpoints) stay in `/v1`, and clients ignore fields they don't know.
- JSON in UTF-8. Field names in camelCase. Times are ISO 8601 with `+07:00` (WIB), for example `2026-10-16T14:32:05+07:00`.
- Strings from the master data (names, PO, model, destination) are passed through exactly as stored, including any non-breaking spaces (doc 02 §3.3).
- Every error is `application/problem+json` (RFC 9457) with a stable `code`, a `retryable` flag and a `detail` in Indonesian that the app can show as is (§6).
- Every response carries `X-Request-Id`; the API logs it with the submission UUID (NFR-10).

## 2. Authentication

**Tablets** use two layers, because PSI login has no password (ADR-006):

| Layer | Header | Issued | Purpose |
|---|---|---|---|
| Device key | `X-Device-Key: <key>` | Once per tablet, by QIP Digital with the server command `device:add` (doc 03 §7.5). Stored on the tablet. | Only known tablets reach the API. A lost tablet is cut off by revoking its key. |
| User token | `Authorization: Bearer <JWT>` | `POST /auth/login` | Says which PSI, factory and cell the requests are for. |

- `/health` needs nothing. `/system/status`, `/master-data` and `/auth/login` need only the device key (the login screen must work before anyone is logged in). Everything else for tablets needs both.
- The token lives **30 days** so that the login survives closing the app (AC-01.3). The app calls `POST /auth/refresh` when fewer than 7 days remain. Refresh takes a token of the same, unrevoked device that is still valid or expired less than 30 days ago, and returns a new 30-day token with the same claims; it does not check the master data again (that happens on each submission, §4.2). An older token gets `401 TOKEN_INVALID` and the PSI logs in again (§10 A7). Logout only deletes the token on the tablet; the token itself is not revoked, which is acceptable because it is useless without the device key. Tablets are shared (NFR-01), so the outbox keeps the token of each submission's author until that submission is sent, even after the author logs out and another PSI logs in; it refreshes that token if needed.
- The token's claims: `sub` = username, `lvl` = PSI level, `fac`, `cel`, `dev` = device ID, `aud` = `tablet`. The API takes the user, factory and cell for a submission from the request body and checks they match the token (§4.2 rule 1).

**Admins** (§8) log in with a username and password (`POST /admin/auth/login`). The API sets an `HttpOnly; Secure; SameSite=Strict` cookie holding a JWT with `aud` = `admin`, valid 8 hours. Every state-changing admin request must also carry the header `X-Requested-With: m100-admin`. A tablet token never works on `/admin/*`, and an admin cookie never works on tablet endpoints.

## 3. Endpoints (tablet)

| Method and path | Auth | Purpose | PRD |
|---|---|---|---|
| `GET /health` | — | Liveness | — |
| `GET /system/status` | device | Is Submit PO possible right now? Result of the readiness checks (doc 02 §10) | FR-11 |
| `POST /auth/login` | device | Log in by name, level, factory, cell | FR-01 |
| `POST /auth/refresh` | both | New token | AC-01.3 |
| `GET /master-data` | device | Users, factories/cells, areas, families, defects, area map, with ETag | FR-13 |
| `GET /pos?q=&limit=` | both | PO search, ≥ 3 characters, ≤ 20 results | FR-03 |
| `GET /pos/{po}` | both | One PO | FR-03 |
| `GET /pos/{po}/shas` | both | The SHAS of a PO: Service Identifier, file name, SHA-256, size (§3.5) | FR-18 |
| `GET /shas/{serviceIdentifier}` | both | The SHAS PDF (§3.5) | FR-18 |
| `POST /submissions` | both | Submit a sealed session with its photos | FR-11 |
| `GET /submissions/corrections?ids=` | both | Newest admin correction of the token's own submissions (§3.4) | FR-17 |
| `GET /submissions/{id}/corrections/{revisionNo}/photos/{defectId}` | both | One photo of that correction (§3.4) | FR-17 |

The tablet endpoints change no master data. Administration is a separate set under `/admin` (§8).

### 3.1 `POST /auth/login`

```json
{ "username": "AZIZAH", "level": "PSI lv.2", "factory": "F 3", "cell": "F3-10" }
```

The API checks that an **active** (`username`, `level`) exists in `psi_users` and that an active (`factory`, `cell`) exists in `factories`/`cells`. Failures: `422` with `USER_NOT_FOUND` or `CELL_NOT_FOUND`.

### 3.2 `GET /master-data`

One document with everything the tablet needs offline. The tablet sends `If-None-Match` with the version it holds; `304` means its copy is current. The ETag is the database's `master_version` (doc 02 §3), which changes in the same transaction as any master edit, so tablets pick up an admin's change at their next refresh (at most 30 minutes, AC-13.2). Only active rows are included (archived rows are never active); `factories` lists only `F <number>` factories. Since ADR-027 the document also has `soilingAreas` [{`id`, `name`, `order`}] and `soilingMap` [{`subAreaId`, `familyId`, `soilingAreaId`, `order`}] (active rows only): the tablet offers those soiling areas for a defect of that sub-area and CTQ. Since ADR-026 a defect carries `description` (string or null) and `severity` may be `null` (no category); `families` are the CTQ classifications (`id` = CTQ code); `subAreas` include the implicit sub-area of an area without sub-areas (same code as the area), which the tablet does not show. Size today: about 63 KB uncompressed, ~7 KB gzipped.

### 3.3 `GET /pos`

Case-insensitive substring match on `po`, `article` and `model` using the trigram index (doc 02 §3.3); a match must lie inside one of the three, not across them. `q` is trimmed first; shorter than 3 characters (or longer than 40) → `422`. `limit` is 1–20, default 20. Which POs are included (all, or only unfinished) is PRD OQ-06; until it is decided, all active POs are searchable. Dates are returned as `YYYY-MM-DD` (`null` if empty).

**Order (§10 A8).** PSI usually type the last 3 or 4 digits of a PO, so the results are ordered: (1) `po` ends with `q`, (2) `po` contains `q` elsewhere, (3) only `article` or `model` contains `q`; within each group the newest PODD first (no PODD last), then `po`.

`GET /pos/{po}` takes the exact PO number (URL-encoded; leading zeros and prefixes kept) and answers `404 PO_NOT_FOUND` for an unknown or deactivated PO. A database error on either endpoint answers `503 DB_UNAVAILABLE` (doc 03 §5.7).

### 3.4 Corrections of the PSI's own submissions (ADR-024)

`GET /submissions/corrections?ids=<uuid>,<uuid>,…` takes up to 50 submission UUIDs (the tablet's sent outbox items of one author) and answers `200 { items: [...] }` with one entry per UUID that has at least one revision **and** whose original `username` is the token's `sub`. Every other UUID (unknown, not corrected, another PSI's) is simply absent, so the answer never tells whether another PSI's submission exists. More than 50 ids or a malformed id is `422 VALIDATION_FAILED`. Each entry: `submissionUuid`, `revisionNo`, `correctedAt`, `reason`, `submission` (the effective version: `displayNo`, `sealedAt`, `inspectionDate`, `user` {`username`, `level`}, `factory`, `cell`, `po`, `article`, `model`, `destination`, `orderQty`, `partial`, `countingRule`, `photoRule`, `counts`, `findings` with `familyId`, `defectName` and `severity`, `totals`) and `photos` [{`defectId`, `sha256`, `sizeBytes`}].

`GET /submissions/{id}/corrections/{revisionNo}/photos/{defectId}` streams that photo (`image/jpeg`, `Cache-Control: private, no-store`) under the same ownership rule; anything else, including a revision that is no longer the newest, is `404 NOT_FOUND`. The tablet fetches only photos whose `sha256` it does not hold yet. Both endpoints count towards the device's rate limit (§7) and change nothing.

### 3.5 SHAS of a PO (ADR-028)

`GET /pos/{po}/shas` takes the exact PO number (URL-encoded, as `GET /pos/{po}`) and answers `200` with `{ po, serviceIdentifier, fileName, sha256, sizeBytes, uploadedAt }` (`sha256` in lower-case hex) when `po_shas_map` maps the PO **and** its document has a PDF. Otherwise `404 SHAS_NOT_FOUND`, both for an unmapped PO and for a document without PDF; the PO master is not consulted (doc 02 §3.8). The answer carries `Cache-Control: no-store`.

`GET /shas/{serviceIdentifier}` streams the stored PDF as `application/pdf` with `Content-Length`, `ETag: "<sha256 hex>"` and `Cache-Control: private, no-store`; `If-None-Match` with the current SHA-256 answers `304`. An unknown Service Identifier or one without PDF is `404 SHAS_NOT_FOUND`; a store error `503 PHOTO_STORE_UNAVAILABLE`, a database error `503 DB_UNAVAILABLE`. Any PSI may read any SHAS: it is reference material, not PSI data.

The tablet asks for the POs of the logged-in PSI's list at the master-data check (doc 03 §4.12), one request per PO, and downloads only a PDF whose SHA-256 it does not hold. Both endpoints count towards the device's rate limit (§7) and change nothing.

## 4. Submitting a session

### 4.1 Request

`POST /submissions` as `multipart/form-data`:

- part `submission`: the JSON below, `Content-Type: application/json`;
- one part per photo, named `photo_<DEFECT_ID>`, `Content-Type: image/jpeg`.

**Example: PSI lv.2 tapped counts (ADR-021, calculated with ADR-008), with ADR-022 approval and photos.**

```json
{
  "submissionUuid": "0f6b6c1e-6a52-4c9f-9a3e-5d7a2b0c41f2",
  "sealedAt": "2026-10-16T14:32:05+07:00",
  "appVersion": "1.0.0",
  "user": { "username": "AZIZAH", "level": "PSI lv.2" },
  "factory": "F 3",
  "cell": "F3-10",
  "po": "0903359388",
  "partial": { "number": 1, "qty": 1200 },
  "counts": { "rework": 10, "bGrade": 2, "noDefect": 18, "reworkApproved": 4 },
  "photoRule": "ALL",
  "findings": [
    { "inspectionType": "REWORK", "areaId": "A03", "subAreaId": "SA03L", "familyId": "F03",
      "defectId": "D035", "qty": 3, "firstRecordedAt": "2026-10-16T13:05:11+07:00" },
    { "inspectionType": "B-GRADE", "areaId": "A11", "subAreaId": "SA11B", "familyId": "F12",
      "defectId": "D082", "qty": 2, "firstRecordedAt": "2026-10-16T13:40:02+07:00" }
  ],
  "photos": [
    { "defectId": "D035", "part": "photo_D035", "sha256": "9f2c…" },
    { "defectId": "D082", "part": "photo_D082", "sha256": "41aa…" }
  ]
}
```

The PSI lv.2 tablet sends **what happened**, not totals: NO DEFECT taps, REWORK and B-GRADE inspections started, and findings per area + sub-area + defect + inspection type. The API computes the totals itself with ADR-008 (ADR-021); for the example above:

| Total | Computed as |
|---|---|
| Qty Inspection | `rework + bGrade + noDefect` = 10 + 2 + 18 = 30 |
| Qty Defect | sum of all `findings[].qty` = 3 + 2 = 5 (defect findings, not defective pairs) |
| Qty A-Grade | `noDefect` = 18 |
| Qty B-Grade | sum of `qty` of findings with `inspectionType` = `B-GRADE` = 2 |
| RFT, Defect Rate | 18 ÷ 30 = 60,0%; 5 ÷ 30 = 16,7% (doc 02 §6.3) |

The result returns these totals; the tablet compares them with what it showed the PSI and logs any difference.

**Tapped counts: PSI lv.2 (ADR-021) and sessions sealed before the ADR-019 update.** A PSI lv.2 session counts its pairs with taps and sends `counts: { rework, bGrade, noDefect }` without `qtyInspection`; so does a session sealed by an app version from before ADR-019 (its bytes never change, §4.3). The API computes it with the ADR-008 rules (Qty Inspection = `rework + bGrade + noDefect`, Qty A-Grade = `noDefect`), storing `counting_rule = 'ADR-008'` (doc 02 §4.1). `counts` must have exactly one of `qtyInspection` and `noDefect`. PSI lv.1 sends `qtyInspection` (ADR-019): Qty Inspection is the entered value and Qty A-Grade = `qtyInspection − Qty Defect`; findings totals and rate denominators follow the same rules above.

**ADR-022 fields.** New tablet sessions at both levels send `counts.reworkApproved` (whole number 0…`counts.rework`; empty input is sent as 0). Only PSI lv.2 payloads also send `photoRule: 'ALL'`; PSI lv.1 payloads carry no photo rule. These fields remain optional for already sealed outbox payloads: absent `reworkApproved` is stored as NULL, never filled with 0; absent `photoRule` selects Top 5 for PSI lv.2. The only supplied request marker is `'ALL'`; other values are invalid. PSI lv.1 still sends no photos and always stores `photo_rule = NULL`. A PSI lv.1 payload that carries `photoRule` is accepted; the marker is ignored and `photo_rule` stays NULL. PSI lv.2 stores `'ALL'` or `'TOP5'` as selected. Existing rows are not backfilled: their approval and photo rule stay NULL; PSI lv.2 with stored NULL uses the Top 5 rule. Admin detail shows "—" and CSV leaves NULL fields empty. All stored fields are immutable. INSPECTION REWORK QTY is the existing `counts.rework`; neither new field changes the ADR-019 / ADR-021 counting formulas. Report figures follow ADR-022 decision 7 (PRD FR-12).

### 4.2 Checks before anything is written

All failures are collected and returned together as one `422 VALIDATION_FAILED` with an `errors` list (path, code, message), unless a more specific code is named. Each entry of `errors` carries its own code; when every failure has the same specific code (for example only required defect photos are missing), the answer carries that code (`PHOTO_MISSING`), otherwise `VALIDATION_FAILED`. `PO_NOT_FOUND` is `422` here.

1. `user`, `factory`, `cell` match the token and exist, active, in the master data (`USER_NOT_FOUND`, `CELL_NOT_FOUND`).
2. `po` exists in `pos` (`PO_NOT_FOUND`).
3. `counts` (BR-10), each failure as `errors[].code` `INVALID` on path `counts.qtyInspection` (or `counts`):
   - exactly one of `qtyInspection` and `noDefect` is present ("Qty Inspection wajib diisi.");
   - with `qtyInspection` (ADR-019): a positive integer ("Qty Inspection minimal 1."); ≥ Qty Defect, the sum of `findings[].qty` ("Qty Inspection minimal {n}: jumlah defect yang tercatat."); ≤ `partial.qty` when `partial` is present, otherwise ≤ the PO's `ORDER QTY` ("Qty Inspection maksimal {n} pasang."). When Qty Defect is itself above that maximum, both messages are returned;
   - the API applies these rules itself, from the request and the PO in the database; it never relies on the tablet having checked them. The request carries no totals: the API computes them (§4.1) and the database checks them again in the same transaction (doc 02 §4.1, §6.3);
   - with `noDefect` (tapped counts, §4.1): `rework + bGrade + noDefect` ≥ 1 ("Qty Inspection 0: belum ada inspeksi."), and ≤ `partial.qty` when `partial` is present, otherwise ≤ the PO's `ORDER QTY` ("Qty Inspection maksimal {n} pasang.", ADR-021; path `counts`).
   - when `counts.reworkApproved` is present: integer, ≥ 0, ≤ `counts.rework` (BR-11); failure returns `422 VALIDATION_FAILED`, `errors[].path = 'counts.reworkApproved'`, `errors[].code = 'INVALID'`, with the applicable limit in the message. Missing is allowed for older sealed payload compatibility (§4.1); the tablet sends 0 for an empty new input.
4. Each finding: `qty` ≥ 1; `defectId` exists in `defects` (an FTW code such as `320.04`, or `D###` of the old catalogue, ADR-026; photo parts are named `photo_<defectId>`, e.g. `photo_320.04`); `subAreaId` belongs to `areaId`; if `inspectionType` is `REWORK` then `counts.rework` ≥ 1, and likewise for `B-GRADE`. The defect must be mapped to that sub-area in `area_map`, *or* have been mapped there when the session was recorded: a finding is not rejected because the map changed after the PSI tapped it (a deactivated map row is still accepted; a defect id that no longer exists in `defects` is not).
5. No two findings share (`inspectionType`, `areaId`, `subAreaId`, `defectId`, `soilingAreaId`); a missing `soilingAreaId` counts as one value.
   5a. (ADR-027) A finding may carry `soilingAreaId`. When present, it must be mapped to the finding's sub-area and CTQ in `soiling_area_map` (an inactive or archived row is accepted, like a map row in rule 4); otherwise `422 VALIDATION_FAILED` on `findings[i].soilingAreaId`. When absent, the finding is accepted: older tablets and sessions recorded before a soiling list existed send none; the tablet requires the choice.
6. `partial`, if present: `number` 1–99, `qty` 1 … the PO's `ORDER QTY`.
7. Photos (ADR-022):
   - PSI lv.1: no photo parts and an empty `photos` array, otherwise `PHOTO_NOT_ALLOWED`.
   - `photoRule`, when supplied, must be `'ALL'`; otherwise `422 VALIDATION_FAILED` with path `photoRule`, code `INVALID`.
   - PSI lv.2 with `photoRule: 'ALL'`: every distinct `defectId` in the findings requires exactly one photo. Missing photos produce an `errors` entry with code `PHOTO_MISSING` for each missing defect; when these are the only errors, the response is `422 PHOTO_MISSING`. Without the marker, rank by quantity, severity, then first recorded and require only the Top 5; additional photos outside the Top 5 stay allowed for older sealed payloads. At most one photo per defect, at most 2000 photos (bounded by the findings limit), including all 109 catalogue defects.
   - Every `photos[]` entry has its part and every part has an entry; each part is JPEG, ≤ 1 MB, and its SHA-256 matches.
8. `sealedAt` is not more than 5 minutes in the future (tablet clock check).
9. Whole request ≤ 100 MB (`413 PAYLOAD_TOO_LARGE`).

### 4.3 Idempotency

- The tablet creates `submissionUuid` (UUID v4) when the PSI taps KIRIM and never changes it, however many times it retries.
- The tablet serialises the JSON part once, when it seals the session, stores that exact string, and sends those same bytes on every retry (doc 03 §4.6). The API stores the SHA-256 of the part as received (`submissions.payload_sha256`). A repeated UUID with the same hash returns the stored result with `200`. A repeated UUID with a different hash returns `409 SUBMISSION_UUID_REUSED`, and nothing is written.
- Writing follows doc 02 §6: photos first, then one database transaction. A crash at any point leaves either nothing or a complete submission, so a retry just completes it.

### 4.4 Responses

| Status | When | Body |
|---|---|---|
| `201` | Written by this request | `SubmissionResult`: `status: written`, `displayNo`, `totals` |
| `200` | This UUID was written before | Same as the original `201` |
| `409`, `413`, `422` | The request can never succeed as sent | Problem |
| `429` | Too many requests from this device | Problem + `Retry-After` |
| `503` | `SUBMIT_DISABLED` (a readiness check failed), `DB_UNAVAILABLE` or `PHOTO_STORE_UNAVAILABLE` | Problem + `Retry-After` |

The API answers only when the submission is committed (typically under 2 seconds, photo upload time depends on the number and size of photos). There is no queue, no `202` and no status endpoint. A tablet whose request timed out simply resends; the answer is `200` if the first attempt got through.

## 5. What the tablet does with each answer (outbox)

The outbox on the tablet (FR-11, AC-11.2 … AC-11.4) follows this table exactly:

| Answer | Outbox state | Next step |
|---|---|---|
| `200`, `201` | Terkirim | Store `displayNo`; remove the photos from the tablet after 7 days |
| `401 TOKEN_EXPIRED` | unchanged | `POST /auth/refresh`, then resend once |
| `401 DEVICE_KEY_INVALID` / `TOKEN_INVALID` | Gagal | Show "Tablet belum terdaftar, hubungi admin" |
| `409`, `413`, `422` | Gagal | Show `detail` and `errors`; keep the item; never resend automatically (AC-11.4) |
| `429`, `503`, `5xx`, no connection, timeout | Menunggu koneksi | Resend after `Retry-After`, or with back-off 5 s, 15 s, 1 min, 5 min, then every 5 min |
| App closed or killed while the item was Mengirim | Menunggu koneksi at next start | Resend the same UUID and bytes; the answer is `200` if the first attempt got through |

The request timeout on the tablet is 60 seconds (weak Wi-Fi, up to 109 photos for the current catalogue). The tablet never needs to ask whether a submission arrived; resending is always safe.

## 6. Error codes

| Code | HTTP | Retryable | `detail` shown to the PSI (example) |
|---|---|---|---|
| `DEVICE_KEY_INVALID` | 401 | no | Tablet belum terdaftar. Hubungi admin. |
| `TOKEN_INVALID` | 401 | no | Sesi login tidak valid. Silakan login ulang. |
| `TOKEN_EXPIRED` | 401 | after refresh | — (handled silently) |
| `USER_NOT_FOUND` | 422 | no | Nama tidak ada di daftar PSI. |
| `CELL_NOT_FOUND` | 422 | no | Factory/Cell tidak ditemukan. |
| `PO_NOT_FOUND` | 404 / 422 | no | PO tidak ditemukan di master PO. |
| `SUBMISSION_UUID_REUSED` | 409 | no | Data kiriman berbeda dengan kiriman sebelumnya. Hubungi admin. |
| `VALIDATION_FAILED` | 422 | no | Data tidak lengkap: (list) |
| `PHOTO_MISSING` | 422 | no | Foto wajib untuk: (defects) |
| `PHOTO_NOT_ALLOWED` | 422 | no | PSI lv.1 tidak mengirim foto. |
| `PAYLOAD_TOO_LARGE` | 413 | no | Ukuran foto terlalu besar. |
| `RATE_LIMITED` | 429 | yes | — (shown as Menunggu koneksi) |
| `SUBMIT_DISABLED` | 503 | yes | Pengiriman sedang dinonaktifkan: (reason from `/system/status`) |
| `DB_UNAVAILABLE` | 503 | yes | — (shown as Menunggu koneksi) |
| `PHOTO_STORE_UNAVAILABLE` | 503 | yes | — (shown as Menunggu koneksi) |
| `INTERNAL` | 500 | yes | Terjadi kesalahan server. Data tetap tersimpan di tablet. |
| `NOT_FOUND` | 404 | no | — (a correction photo that is not the tablet's or no longer current; the tablet asks for the corrections again) |
| `SHAS_NOT_FOUND` | 404 | no | SHAS belum tersedia untuk PO ini. (the tablet shows its own text, doc 05 §15) |

Admin-only codes (§8): `ADMIN_AUTH_REQUIRED` 401, `ADMIN_LOGIN_FAILED` 401, `ADMIN_LOCKED` 423, `NOT_FOUND` 404, `CONFLICT` 409 (duplicate natural key, or a revision id repeated with other bytes), `REVISION_CONFLICT` 409 (another admin saved a correction of this submission first: "Submission ini baru saja dikoreksi admin lain. Muat ulang lalu ulangi koreksi."), `IMPORT_INVALID` 422 (with a row-level `errors` list), `FORBIDDEN` 403 (the action needs the `super_admin` role, ADR-026: "Hanya Super Admin yang dapat melakukan ini."), `IN_USE` 409 (an ID change of a row in use, or removing the last active super_admin; the `detail` names the reason).

## 7. Limits

| Limit | Value |
|---|---|
| Submission request size | 100 MB; larger → `413 PAYLOAD_TOO_LARGE` |
| Submission multipart parts | Up to 2000 distinct finding-defect photos + 1 JSON part; parser ceiling 2002 (109 photos in the current catalogue) |
| Photo | JPEG, API ≤ 1 MB; tablet resizes to ≤ 500 KB and ≤ 960 px long edge (AC-10.1), server never re-encodes |
| Findings per submission | 2,000 |
| Rate per device | 60 requests / minute |
| Admin login | 5 failures → 10 min lock |
| `GET /pos` results | 20 |
| `GET /submissions/corrections` ids | 50 |
| SHAS PDF | `%PDF-` signature, 1 byte … 20 MB (20,971,520 bytes) |
| SHAS upload request (admin) | up to 10 PDF files, 100 MB in all |
| SHAS import file (admin) | CSV/XLSX ≤ 20 MB |
| Correction request (admin) | as a submission: 100 MB, up to 2000 distinct finding-defect photos + 1 JSON part, photo ≤ 1 MB; reason 10–500 characters |

## 8. Admin API

Used only by the admin web app (doc 05 §20), in a desktop browser. Cookie auth as in §2; JSON in and out except the imports and the correction (multipart) and the CSV export. Every change writes an `audit_log` row (doc 02 §5.3) with the old and new values of the changed fields, and every master-data change (POs included) bumps `master_version` in the same transaction; a change that changes nothing writes nothing. A duplicate natural key is `409 CONFLICT`. Since ADR-026 master rows can also be deleted by a Super Admin, layered: an unused row is removed, a used one archived (§8.2, doc 02 §5.2).

| Method and path | Purpose |
|---|---|
| `POST /admin/auth/login`, `POST /admin/auth/logout`, `GET /admin/me`, `POST /admin/me/password` | Session and own password. 5 failed logins lock the account for 10 minutes; password ≥ 10 characters |
| `GET/POST/PATCH /admin/psi-users` | List, add, rename, change level, deactivate/reactivate (no delete) |
| `GET/POST/PATCH /admin/factories`, `/admin/cells` | Same; `GET /admin/cells?factoryId=` filters by factory |
| `GET /admin/pos?q=`, `POST /admin/pos`, `PATCH /admin/pos/{po}` | Search (inactive included, ≤ 50), add, edit one PO; `finished` is neither set nor imported until OQ-06 |
| `POST /admin/pos/import?dryRun=true\|false` | Upload CSV/XLSX (≤ 20 MB); dry run returns counts and row errors; the real run upserts by `po` and never deletes (§10 A9) |
| `GET /admin/defects`, `GET /admin/area-map`, `PATCH /admin/defects/{id}`, `PATCH /admin/area-map/{id}` | View (`/admin/area-map` returns areas, sub-areas, families and map rows); toggle `active` |
| `POST /admin/area-map/import?dryRun=` | Upload the mapping workbook; same validation as doc 02 §5.1, against the stored defects (§10 A10) |
| `GET /admin/submissions?from=&to=&factory=&cell=&username=&po=&page=` | Paged list, 50 per page, newest sealed first (§10 A12) |
| `GET /admin/submissions/{id}?revision=` | Detail of the effective version with findings, Top 5, photos, revision fields and audit trail (§10 A13, A20); `revision=<n>` shows an earlier version (0 = the original) |
| `GET /admin/submissions/{id}/revisions` | History: revision 0 (the PSI's submission) and every correction with time, admin, reason and `changes` (§8.1) |
| `POST /admin/submissions/{id}/revisions` | Correct the submission: adds a revision (§8.1, ADR-024) |
| `GET /admin/photos/{id}` | Streams the JPEG of a `submission_photos` row after checking the admin session (§10 A13) |
| `GET /admin/revision-photos/{id}` | Same for a `submission_revision_photos` row (§8.1) |
| `GET /admin/submissions/export.csv?…` | The list's filters, one row per submission, with the Top 5 as columns (§10 A14) |
| `GET/POST/PATCH /admin/admins` | List, add, deactivate, reactivate, reset a password (§10 A15) |
| `GET /admin/audit-log?from=&to=&actor=&page=` | Read-only, 50 per page, newest first (§10 A16) |
| `/admin/shas…` | SHAS mapping and PDFs, Admin and Super Admin (§8.3, ADR-028) |

### 8.2 Super Admin: editing, delete, archive, restore (ADR-026)

Every endpoint below needs `role = super_admin`; an `admin` gets `403 FORBIDDEN`. `{entity}` is one of `psi-users`, `factories`, `cells`, `pos`, `areas`, `sub-areas`, `ctq`, `defects`, `area-map`, `legacy-map`.

| Method and path | Purpose |
|---|---|
| `GET /admin/{entity}?archived=true` | Include archived rows (each row carries `archivedAt`, `archivedBy`) |
| `GET /admin/{entity}/{id}/usage` | `{ inUse, submissions, revisions, masterRows, action: 'delete' | 'archive' }`: what a delete will do, for the confirmation dialog |
| `POST /admin/{entity}`, `PATCH /admin/{entity}/{id}` | Add; edit every field. A changed `id` of a row in use is `409 IN_USE` |
| `DELETE /admin/{entity}/{id}` | Layered delete: `200 { action: 'deleted' }` or `200 { action: 'archived', usage }` |
| `POST /admin/{entity}/{id}/restore` | Clears the archive; the row stays inactive |
| `POST /admin/area-map/import?dryRun=&archiveMissing=` | Catalogue import (doc 02 §5.1a); `archiveMissing=true` archives rows not in the file and the dry run lists them |
| `PATCH /admin/admins/{id}` with `role` | Give or remove `super_admin`; not the caller's own role; never the last active one (`409 IN_USE`) |

`GET /admin/me` returns `role`. ADR-027: `soiling-areas` (`GET/POST/PATCH /admin/soiling-areas`) and `soiling-map` (`GET/POST/PATCH /admin/soiling-map`) are master entities too, with the same usage, delete, archive and restore (`GET /admin/area-map` carries both lists as `soilingAreas` and `soilingMap`, so A5 and the correction form need no extra request); a correction finding may carry `soilingAreaId`, checked as in §4.2 rule 5a; the submission detail and CSV carry each finding's `soilingAreaId` and `soilingAreaName`. Defects carry `description`, `severity` (nullable), `ctqCode`, `ctqCategory`; the submission detail and the CSV carry each finding's `defectDescription` and the catalogue columns of doc 02 §8. Each change writes one `audit_log` row and bumps `master_version` when tablets download the entity.

Admin and Super Admin can call `DELETE /admin/submissions/{id}` with `X-Requested-With: m100-admin` and a JSON `reason` (1–2000 characters after trimming). It returns `204` for a newly removed submission or a retry, `404` for an unknown ID, and `422` for an invalid reason. A removal records a deletion marker and one `submission.delete` audit entry in the same transaction. The submission is excluded from reports and its detail, revisions and photo endpoints return `404`. The original rows and their idempotency keys are retained.

### 8.3 SHAS (ADR-028)

Every endpoint needs an admin session, `admin` or `super_admin`; state changes need `X-Requested-With: m100-admin`. None changes `master_version`.

| Method and path | Purpose |
|---|---|
| `GET /admin/shas?q=&missing=` | The documents: `serviceIdentifier`, `fileName`, `poCount`, `hasPdf`, `sizeBytes`, `sha256`, `uploadedAt`, `uploadedBy`; `q` matches Service Identifier or file name (ignoring case), `missing=true` only those without PDF; ordered by Service Identifier; plus `totals` { `pos`, `documents`, `withPdf` } |
| `GET /admin/shas/pos?q=` | PO lookup: mapped POs containing `q` (≥ 3 characters, ignoring case), ≤ 50, each with `serviceIdentifier`, `fileName`, `hasPdf` |
| `POST /admin/shas/import?dryRun=true\|false` | Multipart part `file` (CSV/XLSX ≤ 20 MB). Validation and counts as doc 02 §5.2 (`TIDAK ADA DI SHAS` rows counted as `noShas`, not mapped; a file without data rows is `422 IMPORT_INVALID`, also as a dry run); the dry run answers `200 { counts, errors }`; applying with any error is `422 IMPORT_INVALID` and writes nothing; applied, `200 { counts }` |
| `POST /admin/shas/files` | Multipart: 1–10 parts `file` (PDF, ≤ 20 MB each, ≤ 100 MB in all) and an optional field `serviceIdentifier` (only with exactly one file). Each file is matched and stored as doc 02 §5.2; the answer is `200 { results: [{ fileName, serviceIdentifier?, status: 'uploaded' \| 'unchanged' \| 'error', code?, detail? }] }`, in the order sent; one file's error does not stop the others. Codes: `NOT_PDF`, `TOO_LARGE`, `NO_MATCH` ("File tidak cocok dengan Service Identifier di mapping."). More than 10 files or 100 MB is `413 PAYLOAD_TOO_LARGE` and stores nothing |
| `GET /admin/shas/{serviceIdentifier}/file` | The PDF, `application/pdf`, `Content-Disposition: inline; filename*=UTF-8''<file name>`, `Cache-Control: private, no-store`; `404 NOT_FOUND` without PDF |
| `DELETE /admin/shas/{serviceIdentifier}` | Deletes a document no PO uses (`200`); used: `409 IN_USE` with the number of POs; unknown: `404` |

### 8.1 Correcting a submission (ADR-024)

`POST /admin/submissions/{id}/revisions`, `multipart/form-data` like `POST /submissions`: one JSON part `revision` and one part `photo_<DEFECT_ID>` per new photo. It needs `X-Requested-With: m100-admin`. The JSON part:

| Field | Rule |
|---|---|
| `revisionId` | UUID v4 created by the admin app when the form opens; a retry sends the same id and bytes |
| `baseRevisionNo` | The `revisionNo` of the version the form was opened from (0 for the original) |
| `reason` | 10–500 characters after trimming |
| `sealedAt` | Inspection time, ISO 8601 with `+07:00`; not more than 5 minutes in the future |
| `username`, `factory`, `cell` | A `psi_users` row with the original's level, and a cell of that factory; active or not |
| `po` | An existing PO, active or not. When it differs from the effective version, article, model, destination, Qty Order, PODD and CRD are taken from the PO master; otherwise they are kept |
| `partial` | null, or `{ number 1–99, qty 1 … Qty Order }` |
| `counts` | As §4.1 for the original's `counting_rule`: `rework`, `bGrade`, `reworkApproved` (required) and `qtyInspection` (`ADR-019`) or `noDefect` (`ADR-008`); the other one is `422` |
| `findings` | The complete list of the new version (as §4.1); rule 4 of §4.2 accepts an inactive map row |
| `photos` | One entry per defect that keeps or gets a photo: `{ defectId, keep: true }` keeps the effective version's photo of that defect; `{ defectId, part, sha256 }` brings a new one. Coverage follows the original's `photo_rule` (§4.2 rule 7); PSI lv.1: none |

The API applies §4.2 rules 3–9 with these differences: rule 1 accepts inactive master rows and does not compare with a token; the level cannot change (`errors[].path` `username`, code `LEVEL_CHANGE`). A correction identical to the effective version is `422` with code `NO_CHANGE`. The write follows doc 02 §6.5. Answers: `201` with the new detail (`AdminSubmissionDetail`); `200` for a repeat of the same `revisionId` and bytes; `409 REVISION_CONFLICT` when `baseRevisionNo` is not the current one; `409 CONFLICT` for the same `revisionId` with other bytes; `413`, `422`, `503` as for a submission. The audit row (`submission.revise`) carries `revisionNo`, `reason` and `changes`.

The detail (`GET /admin/submissions/{id}`) carries `revisionNo` (0 = no correction), `correctedAt`, `correctedBy`, `correctionReason` (null at 0), and each photo and Top 5 place carries `photoUrl` (`/v1/admin/photos/{id}` for the original, `/v1/admin/revision-photos/{id}` for a revision). The list and the CSV show the effective version; the CSV adds `revision_no`, `corrected_at`, `corrected_by`, `correction_reason`, and the list item `revisionNo`. Filters apply to the effective version.

A tablet resend of the original (§4.3) still compares with the original's `payload_sha256` and answers `200` with the original's stored result.

## 9. Not in this API

- Exports of the PSI's own session (FR-12) are made on the tablet, also from a correction it has received (§3.4, AC-12.5).
- Device-key provisioning is in the admin API above and in [03 TDD](03-tdd.md) §7.5.
- Reporting tools read the database views (doc 02 §8), not this API.

## 10. Decisions taken during review

| # | Decision |
|---|---|
| A1 | Every tablet has its own device key in addition to the name login (§2, ADR-014). |
| A2 | Login lasts 30 days, refreshed automatically, until LOGOUT (§2). |
| A3 | (v2.0) `POST /submissions` is synchronous: no `202`, no status endpoint, no server queue (§4.4). |
| A4 | 60 requests per minute per tablet (§7). |
| A5 | (v2.0) A tablet resends after any timeout; `200` means "already written" (§5). |
| A6 | (v2.0) Admins use a separate cookie session with `aud` = `admin` and a password; PSI keep name-only login (§2). |
| A7 | (21 Oct 2026, product owner, T2.5) `POST /auth/refresh` also accepts a token up to 30 days past its expiry, so the outbox's "`TOKEN_EXPIRED` → refresh, resend" (§5) works for a tablet left unused for weeks; refresh does not re-check the PSI or cell (§2). |
| A8 | (21 Oct 2026, product owner, T2.6) `GET /pos` puts POs ending with `q` first, because PSI search by the last 3–4 digits; then other PO matches, then article/model matches, each newest PODD first. `q` is trimmed. `GET /pos/{po}` of a deactivated PO is `404` (§3.3). |
| A9 | (23 Oct 2026, product owner, T3b.2) The admin PO import is strict (AC-14.3): every row the one-time import would skip (empty PO, `ORDER QTY` not a whole number ≥ 1, rows of one PO number that differ) is an error, and so is a non-empty PODD/CRD that is not a date. The dry run answers `200` with the errors and the counts of the valid rows; applying with any error answers `422 IMPORT_INVALID` and writes nothing. `skipped` counts unchanged rows and identical repeats; blank lines are ignored. A workbook is read from its sheet `ALL_PO_MASTER`, else its first sheet. |
| A10 | (23 Oct 2026, product owner, T3b.2) The mapping re-import only upserts: areas, sub-areas, families and map rows stored but missing from the workbook stay as they are and are listed in `warnings`; a single map row is switched off with `PATCH /admin/area-map/{id}`. |
| A11 | (23 Oct 2026, product owner, T3b.2) The admin CRUD uses TypeORM entities over the existing tables (doc 03 §5.1); the two imports keep the batched SQL upserts of the one-time import. |
| A12 | (23 Oct 2026, product owner, T3b.3) Submission list filters: `from` / `to` are inclusive WIB dates on `inspection_date`, each optional (the admin app sends today by default); `factory`, `cell` and `username` match exactly; `po` matches any part of the PO number, ignoring case; an empty value is no filter. Newest `sealed_at` first, then `display_no`; 50 per page; the answer is `{ total, page, pageSize, items }`. A bad date, `to` before `from` or a bad `page` is `422`. |
| A13 | (23 Oct 2026, product owner, T3b.3) The detail adds the PO snapshot, `receivedAt`, `appVersion`, `counts`, the findings in first-tap order (the tablet history) with area, sub-area and family names, the Top 5 computed with the shared ranking (with the photo id of each place), the photo ids, `counts.reworkApproved` (nullable), `photoRule` (`ALL` / `TOP5` / null), and the audit-log rows about the submission (none are written in release 1). An unknown or malformed id is `404`. `GET /admin/photos/{id}` sends the stored bytes as `image/jpeg` with `Cache-Control: private, no-store`; a photo row without its object is `404` (and logged), a store error `503 PHOTO_STORE_UNAVAILABLE`. |
| A14 | (23 Oct 2026, product owner, T3b.3) The CSV export: UTF-8 with a BOM, `,` between fields, CRLF, RFC 4180 quoting, one header row; the columns of `v_submissions` (`display_no` as `M100-000123`, `sealed_at` in WIB) and `top<n>_defect_id`, `top<n>_defect_name`, `top<n>_qty` for n = 1…5. Raw numbers: no thousands separator, a dot for decimals, `rft` and `defect_rate` as the stored fractions (`0.60000`). Text typed by people that starts with `=`, `+`, `-`, `@`, a tab or CR gets a leading `'` (CSV injection). ADR-022 adds `qty_rework_approved` (empty for legacy NULL) and `photo_rule` (ALL / TOP5, empty for PSI lv.1 and existing PSI lv.2 rows with NULL); `qty_rework` remains INSPECTION REWORK QTY. The column list is in `04-openapi.yaml`. |
| A15 | (23 Oct 2026, product owner, T3b.3) `PATCH /admin/admins/{id}` takes either `{ password }` (a reset, which also clears a lock) or `{ active }`, one change per request. A deactivated admin may be reactivated, audited like any change. Deactivating yourself or the last active admin is `422` with `errors[].code` `SELF` / `LAST_ACTIVE_ADMIN`; a taken username is `409 CONFLICT`; a password under 10 characters `422` (`PASSWORD_TOO_SHORT`). The list never carries a password hash. |
| A16 | (23 Oct 2026, product owner, T3b.3) `GET /admin/audit-log`: `from` / `to` inclusive WIB days of `at`, `actor` exact (`admin:<name>`, `script:<name>`, `system`), newest first, 50 per page, `{ total, page, pageSize, items }`. The admin app renders the summary from `details`. |
| A21 | (1 Dec 2026, product owner, ADR-028) The tablet reads the SHAS of a PO with `GET /pos/{po}/shas` and the PDF with `GET /shas/{serviceIdentifier}` (§3.5); the SHAS is not part of `/master-data` because the mapping is large (5,540 POs) and changes apart from the master data. Admins import the mapping (replacing it whole) and upload PDFs under §8.3. New endpoints only, so it stays in `/v1`. |
| A20 | (19 Nov 2026, product owner, ADR-024) Admins correct a submission with `POST /admin/submissions/{id}/revisions` (§8.1): a complete new version with a reason, never an UPDATE; the level, counting rule and photo rule stay the original's; a changed PO takes its snapshot from the PO master. Every read (list, detail, CSV, views) shows the effective version; `revision=<n>` and `/revisions` show the history. The tablet reads the newest correction of its own submissions and its photos (§3.4). New endpoints and fields only, so it stays in `/v1`. |
| A19 | (30 Oct 2026, ADR-022) New sessions at both levels send `counts.reworkApproved` (empty input → 0); only PSI lv.2 payloads carry `photoRule: 'ALL'`, and PSI lv.1 payloads carry none; the API independently checks BR-11 and every defect photo. Older sealed payloads omit the fields: store approval NULL and use Top 5 for PSI lv.2. Body limit is 100 MB; per-photo limit stays 1 MB. Admin detail adds `counts.reworkApproved` and `photoRule`; CSV adds `qty_rework_approved` and `photo_rule`. Older NULL approval and dependent report figures display "—", with only the photos stored; counts are never recalculated. |
| A18 | (29 Oct 2026, product owner, ADR-021) PSI lv.2 sends tapped counts (`noDefect`) again; the API calculates them with ADR-008 as before and now also refuses pairs above the partial quantity or `ORDER QTY` (§4.2 rule 3). No new field, so it stays in `/v1`. A payload sealed before ADR-019 with more pairs than that maximum is refused too (accepted risk, ADR-021). |
| A17 | (27 Oct 2026, product owner, ADR-019; revised 28 Oct 2026) `counts.qtyInspection` replaces `counts.noDefect`: the PSI enters Qty Inspection, the API derives Qty A-Grade as `qtyInspection − Qty Defect` (Qty Defect = sum of the findings' `qty`) and checks BR-10 itself (§4.2 rule 3). `rework` and `bGrade` stay in `counts` for the finding-type check and the admin detail; they are in no formula. A payload with `noDefect` (sealed before the update) is still accepted under ADR-008 and stored with `counting_rule = 'ADR-008'`; this stays in `/v1` because no client needs to change for it. The admin detail's `counts` and the summary carry `countingRule`; `counts.noDefect` is `null` for ADR-019 rows and `counts.qtyInspection` is the stored `qty_inspection`. |
