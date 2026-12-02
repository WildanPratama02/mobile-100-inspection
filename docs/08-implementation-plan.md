# Mobile 100% Inspection — Implementation Plan (draft v0.6)

| | |
|---|---|
| Status | **Draft.** Rewritten for PostgreSQL + photo store + admin app (ADR-018). Phases 0–4 are ready to build (docs 01–05, 07 exist). HTTPS (ADR-016) and the server (Windows, QIP Digital) are decided. The photo store is a plain folder for release 1 (TQ-6 decided); open before Phase 4: the server pre-checks (TQ-5). v0.6 adds Phase 5: Qty Inspection entered by the PSI (ADR-019). Tasks of Phases 0–3b that mention NO DEFECT or the ADR-008 table describe what was built then; Phase 5 changes it. |
| Executed by | Claude Code, one task per session, following `CLAUDE.md` |
| Last updated | 1 Dec 2026 (Phase 12, ADR-028) |

## How to use this plan

- Do tasks in order. A task is **done** when every acceptance check listed under it passes and the commands in `CLAUDE.md` → Commands are green.
- Each task names the requirements it covers (FR / AC / BR / NFR from `docs/01-prd.md`). If a task and the PRD disagree, the PRD wins.
- A task marked **Blocked** must not be started. Report the blocker instead.

## Phase 0 — Foundation

### T0.1 Scaffold the monorepo
pnpm workspace with `apps/web` (React 18 + TS + Vite + vite-plugin-pwa), `apps/api` (NestJS, empty module only), `apps/admin` (React + Vite, empty page), `packages/shared`, `db/migrations/`. ESLint, Prettier, Vitest, Playwright, strict TypeScript, `.env.example`, root scripts `dev`, `test`, `lint`, `typecheck`, `e2e`.
- [ ] `pnpm install && pnpm typecheck && pnpm test && pnpm lint` all pass on a clean clone.
- [ ] `pnpm dev` serves a blank page titled "Mobile 100% Inspection".
- [ ] `CLAUDE.md` → Commands updated with the real commands.

### T0.2 Shared domain model and mapping
In `packages/shared`: types for User, Cell, PO, Area, SubArea, Family, Defect, Session, Inspection, Finding; a loader that reads `reference/mapping/mapping.json` into typed lookups.
- [ ] Tests: 12 areas (A01–A12); 98 defects (D001–D098); D049 and D071 both exist with the same name; Medial Quarter offers the same defects as Lateral Quarter (AC-07.1).

### T0.3 Counting engine (BR-01, BR-02, BR-05, FR-08 UNDO)
Pure functions in `packages/shared`: `startInspection(type)`, `noDefect()`, `recordDefect(...)`, `endInspection()`, `undo()`, `totals(session)`, `top5(session)`.
- [ ] Unit tests reproduce every row of the ADR-008 table.
- [ ] A B-GRADE pair with two defects adds 2 to Qty B-Grade.
- [ ] Rates are one decimal and "—" when Qty Inspection is 0.
- [ ] UNDO follows the four cases of FR-08 exactly and never reaches an ended inspection.
- [ ] Top 5 tie order: CRITICAL > MAJOR > MINOR, then first recorded (AC-05.1).

### T0.4 Design tokens and UI kit
Import `design-system/tokens.css` (with self-hosted fonts instead of the Google `@import`). Port the design-system components to `apps/web/src/ui/` with the props in `design-system/components/index.d.ts`. Light and dark themes.
- [ ] A dev-only `/ui` page shows every component in every state from its README.
- [ ] No hex colour in `apps/web/src` outside `tokens.css` (lint rule or test).
- [ ] Every tappable element ≥ 44 × 44 px (Playwright check on `/ui`).
- [ ] `ShoeMap` renders `erasebg-transformed.avif` with 12 pills; pill positions match the design-system preview.

## Phase 1 — Offline PWA with local data (no backend)

Master data comes from a `MasterDataSource` interface. Phase 1 implements it with local fixtures (`apps/web/src/data/fixtures/`: a few fake PSI users of both levels, two factories with cells, ~10 fake POs); Phase 2 swaps in the API implementation without changing screens. Fixtures must not contain real names from the old `USER_LIST`.

### T1.1 Persistence
Dexie schema for login, PO list, sessions (per user, per PO), photos and outbox. Zustand store hydrated from Dexie.
- [ ] Every change is written to IndexedDB before the UI shows it (NFR-05); a reload mid-inspection restores everything (AC-06.2).
- [ ] Sessions are scoped to the user (AC-02.3).

### T1.2 Login and logout (FR-01, FR-02)
- [ ] AC-01.1 … AC-01.4 and AC-02.1 … AC-02.3, using fixtures.

### T1.3 Home: PO list, Add PO, results panel, Top 5 (FR-03, FR-04, FR-05; doc 05 S3, S4, S5)
- [ ] AC-03.1 … AC-03.7 (including PO PARTIAL with the in-app number pad), AC-04.1 … AC-04.2, AC-05.1 … AC-05.2.
- [ ] Layout follows the prototype; styling follows the design system.

### T1.4 Defect screen (FR-06, FR-07, FR-08, FR-09)
Commands, ShoeMap, drill-down with auto-skip (BR-08), breadcrumb, history, BACK / HOME / UNDO.
- [ ] AC-06.1 … AC-06.3, AC-07.1 … AC-07.3, AC-08.1, AC-09.1 … AC-09.2.
- [ ] Tap feedback within 100 ms (NFR-03).

### T1.5 Photos (FR-10)
Camera via `<input type="file" accept="image/*" capture="environment">`, resize to ≤ 960 px JPEG on the tablet, store in IndexedDB.
- [ ] AC-10.1 … AC-10.6: PSI lv.2 only, exactly one photo per Top 5 defect; no photo UI and no photos at all for PSI lv.1.

### T1.6 Export PDF and Excel (FR-12)
- [ ] AC-12.1 … AC-12.4.

### T1.7 Submit PO, local half (FR-11 steps 1–3)
Pre-checks, confirmation dialog, sealing the session with a UUID into the outbox, new empty session. Sending is a stub that leaves items "waiting".
- [ ] Every pre-check message from FR-11.1; BR-04 for PSI lv.2.
- [ ] Outbox list and waiting count in the header (AC-11.3).

### T1.8 PWA and end-to-end tests
- [ ] Installable; after first load the whole Phase 1 flow works with the network off (NFR-04).
- [ ] Playwright covers: login → add PO → REWORK with 2 defects → END → B-GRADE with 1 defect → NO DEFECT → UNDO → submit to outbox, checking every number on Home.
- [ ] Layouts Regular, Compact and Stacked from `design-system/README.md` checked at 1280×800, 915×412 and 800×1280.

## Before Phase 2 — what the product owner prepares (not Claude's work)

1. **Master data files** exported from the old spreadsheet (File → Download → CSV/XLSX), kept out of the repo's public history: `USER_LIST`, `DB_CELL`, `ALL_PO_MASTER`, `DEFECT_LIST` and the area-mapping workbook (`reference/mapping/` already holds the mapping). They are imported once (T2.4). No Google Cloud project, service account or OAuth is needed any more.
2. **A development PostgreSQL 16** (local Windows service or Docker on the developer machine) with an empty database `m100_dev` and the roles of doc 03 §6 (`m100_app`, `m100_migrate`, `m100_report`). The `.env` has `DATABASE_URL` and `MIGRATE_DATABASE_URL`.
3. **A photo folder** for development (`PHOTO_STORE=disk`, `PHOTO_DIR`). The S3 variant (T3.4) is optional for release 1 and is tested against a throw-away S3-compatible container; it is not deployed.

## Phase 2 — Database, API and master data · Ready

Spec: doc 02 (all), doc 03 §5, doc 04 §2–3, §8.

### T2.1 API skeleton
NestJS app with validated configuration (doc 03 §7.4), pino logging with `X-Request-Id`, `GET /health`, a global filter that returns `application/problem+json` with the codes of doc 04 §6, a throttler of 60 requests per minute per device, and a test helper that validates responses against `docs/04-openapi.yaml`.
- [ ] A missing environment variable stops the process and names the variable.
- [ ] The 61st request in a minute from one device gets `429 RATE_LIMITED` with `Retry-After`.
- [ ] An unknown route returns problem+json, not HTML.

### T2.2 Schema and migrations
`db/migrations/` as explicit SQL (no auto-sync): every table, constraint, index, trigger and view of doc 02 §3–§8, extension `pg_trgm`, roles and grants (doc 03 §6), `settings` rows. A `pnpm db:migrate` command using `MIGRATE_DATABASE_URL`; a test database is created per test run.
- [ ] Migrations apply to an empty database and are recorded; running them again changes nothing.
- [ ] The immutability trigger: every UPDATE and DELETE on submissions, findings and photos fails.
- [ ] The check constraints reject a submission whose totals disagree with its counts (doc 02 §4.1).
- [ ] `m100_report` can SELECT the views and nothing else; `m100_app` cannot DELETE from submission tables.

### T2.3 Repositories and the PhotoStore
Postgres repositories for master data, POs, devices, admins, audit log and submissions; `PhotoStore` interface with `DiskPhotoStore` (doc 03 §5.2).
- [ ] Repository tests run against the real test database.
- [ ] `DiskPhotoStore.put` is atomic (temp file + rename), idempotent for the same key and bytes, and refuses a key that escapes `PHOTO_DIR`.

### T2.4 Master data import (`import-master`) and readiness
The CLI `import-master` (doc 02 §5.1) for users, factories/cells, POs, defects and area map, with `--dry-run`; the cached `/master-data` with ETag (`settings.master_version`); readiness checks `DB`, `MASTER_DATA`, `PHOTO_STORE`, `SUBMIT_ENABLED` and `/system/status` (doc 02 §10, doc 03 §5.3).
- [ ] From the real files: 14 login names, `ROIS FATHUR ROHIM` once, `EVA JULIYANI` as PSI lv.1 only, factories `F 1`…`F 5` (no `PWA`, no `BOTTOM`), 98 defects, 437 map rows; `ALL_PO_MASTER` 34,230 non-empty rows giving 33,996 POs (3 identical duplicates merged, 91 conflicting PO numbers with 231 rows skipped, doc 02 §5.1; export of 21 Oct 2026); a second run changes nothing.
- [ ] A dry run writes nothing and reports counts; any invalid row stops the real run before any write.
- [ ] Stopping the database sets `SUBMIT_ENABLED` false with the failing check id; starting it re-enables within 30 seconds.

### T2.5 Devices and authentication
Device guard (SHA-256 lookup, constant-time compare); `POST /auth/login`, `POST /auth/refresh`; 30-day JWT with `aud`=`tablet` and the claims of doc 04 §2; CLI `device:add` (single and `--batch`) that prints key, setup link and a QR code, `device:revoke` and `device:list`; each writes an `audit_log` row.
- [ ] Only the SHA-256 of a key is stored. A revoked device is rejected with `DEVICE_KEY_INVALID` even with an unexpired token.
- [ ] `USER_NOT_FOUND` and `CELL_NOT_FOUND` as `422`; refresh works when fewer than 7 days remain.
- [ ] A batch of 40 unique labels creates 40 keys and one printable sheet; a duplicate label is refused.

### T2.6 PO search
`GET /pos`, `GET /pos/{po}` (doc 04 §3.3) with `pg_trgm`.
- [ ] Fewer than 3 characters → `422`; at most 20 results; leading zeros and prefixes kept (`0902028839`, `CX-0902368685`); `model` and `destination` returned byte for byte.
- [ ] Over the full imported PO set: p95 under 100 ms.

### T2.7 Web: switch from fixtures to the API
`ApiMasterDataSource`, the setup page (doc 03 §4.9), login against the API, token refresh, PO search through the API, cache behaviour.
- [ ] AC-01.1 … AC-01.4 and AC-13.1 … AC-13.4 against the API on `localhost` and the test database.
- [ ] The setup link stores the key and removes the fragment from the address.
- [ ] After one online launch the app starts, logs in from cache and works with the network off.

## Phase 3 — Submit PO · Ready

Spec: doc 02 §4, §6–8, doc 03 §5.4–5.8, doc 04 §4–5. All against the real test database.

### T3.1 Pure functions
`computeTotals`, `top5`, `photoKey`, `partialText`, `inspectionDate` (doc 03 §5.5).
- [ ] The doc 02 §9 example gives Qty Inspection 30, A-Grade 18, B-Grade 3, Qty Defect 11, RFT 0,600, Defect Rate 0,367.
- [ ] `top5` on the API equals `top5` on the tablet for the same findings (shared package).
- [ ] `P1 1.200 OF 10.002` formatting; `photoKey` uses the WIB month.

### T3.2 Request parsing and validation
Multipart parsing with limits, and every check of doc 04 §4.2 with the error shapes of doc 04 §6.
- [ ] One test per check; all failures returned together in one `VALIDATION_FAILED`; `PHOTO_MISSING` lists the defects; `PHOTO_NOT_ALLOWED` for PSI lv.1; `413` over 8 MB; a non-JPEG part is refused; counts that disagree with the findings are refused (the request carries no totals, doc 04 §4.1; a `totals` field is an unknown field).

### T3.3 Submission write
`POST /submissions` as in doc 02 §6.1 / doc 03 §5.4: UUID lookup, validation at `REPEATABLE READ`, photos first, one transaction, `201`/`200`/`409`.
- [ ] Same UUID and bytes twice (also in parallel) → one submission, one answer `201` and the others `200`. Same UUID and different bytes → `409 SUBMISSION_UUID_REUSED`, nothing written.
- [ ] A fake store that throws after two photos, and a failure injected before commit: the retry leaves exactly one submission, one set of findings, and one file per photo; no submission row ever points to a missing file.
- [ ] Snapshot columns (factory, cell, PO fields, defect names and severity) equal the master data at write time and do not change when master data is edited afterwards.
- [ ] Database down → `503 DB_UNAVAILABLE`; store down → `503 PHOTO_STORE_UNAVAILABLE`; `SUBMIT_ENABLED` false → `503 SUBMIT_DISABLED`; submission log line (NFR-10).

### T3.4 S3 PhotoStore (optional, can be postponed)
`S3PhotoStore` (`@aws-sdk/client-s3`, path-style) and the weekly orphan sweep CLI `sweep-photos` (`--dry-run`).
- [ ] The same photo-store test suite passes for disk and S3 implementations.
- [ ] The sweep removes only objects older than 24 hours without a `submission_photos` row.

### T3.5 Web: sealing and the outbox sender
The seal transaction, the sender loop following doc 04 §5 exactly (synchronous answers, 60 s timeout), the four states, the header counter and the gear-menu list (doc 03 §4.6).
- [ ] AC-11.1 … AC-11.4 against a stub API.
- [ ] Wi-Fi off → submit → close app → Wi-Fi on → reopen: exactly one submission sent (AC-11.2).
- [ ] Every row of the doc 04 §5 table has a test, including a timeout followed by a resend of the same bytes that gets `200`.
- [ ] Two PSI on one tablet: A seals, logs out, B logs in; A's submission is sent under A's name.

### T3.6 End-to-end
Playwright: web against the real API process and database.
- [ ] PSI lv.2 flow with five photos produces the expected submission, findings and photo files; PSI lv.1 flow produces no photos.
- [ ] PO PARTIAL on and off stores the right partial (AC-03.7).

### T3.7 Load and fault tests
- [ ] 50 simulated tablets, five photos each, within 5 minutes: no loss, no duplicate; p95 per submission reported.
- [ ] Database stopped for 10 minutes, then started: every submission ends stored exactly once.

## Phase 3b — Admin web app · Ready (can run parallel to Phase 3)

Spec: PRD FR-14, doc 05 §20, doc 04 §8.

### T3b.1 Admin API and authentication
`AdminModule`: login (argon2id, lockout, cookie JWT `aud`=`admin`, `X-Requested-With` check), logout, `/admin/me`, CLI `admin:create` (also `--reset`), audit-log writing for every change.
- [ ] 5 wrong passwords lock the account 10 minutes (`ADMIN_LOCKED`); a tablet token is refused on admin endpoints and the reverse.
- [ ] A state-changing request without the header is refused; every change appears in `audit_log` with admin, target and summary.
- [ ] The last active admin cannot be deactivated.

### T3b.2 Master data CRUD and imports
PSI users, factories/cells, POs, defects/area map endpoints; imports with `dryRun`; each change bumps `master_version`.
- [ ] Duplicate natural keys → `409 CONFLICT`; an import with any invalid row applies nothing (AC-14.3).
- [ ] After a change, `/master-data` returns a new ETag (AC-14.1); deactivated rows disappear from `/master-data` but stay readable on old submissions (AC-14.2).

### T3b.3 Submissions endpoints (read-only)
Submissions list/detail/photos/export.csv, admins CRUD, audit-log read.
- [ ] No endpoint changes a submission (AC-14.4); the database rejects a manual UPDATE or DELETE.
- [ ] CSV export matches the filter, uses UTF-8 with BOM, a comma for lists and a dot for decimals in raw columns (documented), and the photo endpoint returns the JPEG only to an admin.

### T3b.4 Admin web screens
`apps/admin` with the screens A0–A7 of doc 05 §20 and the 3-step import flow.
- [ ] Each screen's states (loading, empty, error, saved) are reproducible in Playwright; login lockout and the 3-step import are covered.
- [ ] Keyboard-only use works; touch targets ≥ 44 px.

## Phase 4 — Deploy and pilot · Ready after the server pre-checks (doc 03 §7.3, TQ-5)

### T4.1 Deployment files
PowerShell `install.ps1` and `upgrade.ps1`, WinSW service definitions for Caddy (with the Cloudflare DNS module) and the API, PostgreSQL installation and database/role creation, the `Caddyfile` for `m100.qdms.web.id` including `/admin/` (doc 03 §7.2.1), the Windows Firewall rule, cache headers and CSP, the nightly backup task (`pg_dump` + photo copy, retention 14 daily / 12 monthly), and a restore script. No bash scripts: the server is Windows.
- [ ] On a clean Windows VM, `install.ps1` leaves all services running in the right order (PostgreSQL before the API); they come back after a reboot; `upgrade.ps1` takes a dump, runs migrations, switches release and a rollback restores the previous code; logs rotate.
- [ ] Caddy obtains a Let's Encrypt certificate through the Cloudflare DNS challenge, and `https://m100.qdms.web.id/v1/health` and `/admin/` open from the factory Wi-Fi without a warning.
- [ ] **Restore test:** the nightly backup is restored on another machine; submission counts match and sample photos open (doc 03 §7.6).

### T4.2 Device checklist on a real Redmi Pad 2
Install, setup-link storage visible in the installed app, camera `capture` and gallery pick (ADR-023: Ambil Foto and Pilih dari Galeri), offline start, certificate trust, 1280 × 800 layout (doc 03 R8, R9).
- [ ] Every item passes, or the fallback of doc 03 §4.9 is applied.

### T4.3 Runbook and PSI instruction card
Cloudflare and DNS setup (doc 03 §7.2.1), domain renewal date and account owners, server install, `.env` and secrets, initial `admin:create` and `import-master`, tablet setup, backup and restore, upgrade, revoke, troubleshooting, and a one-page card for PSI ("never clear site data while submissions are waiting").
- [ ] A person who did not write the runbook reinstalls the system on a clean server from it and restores a backup.

### T4.4 Pilot
One or two tablets in production for a defined period. The old AppSheet process continues separately; the pilot compares totals for the same POs by hand (OQ-05, OQ-13).
- [ ] Goals G1–G5 of the PRD are met over the pilot period; a go / no-go note is written.

### T4.5 Rollout to all tablets
Device keys in batch, setup of every tablet (doc 03 §7.5), the PSI instruction card handed out, the waiting counters watched during the first week.
- [ ] Every tablet shows "Tablet terdaftar", lets a PSI log in, and has completed one test submission checked in the admin app.

## Phase 5 — Qty Inspection entered by the PSI (ADR-019) · Ready

A change request of 27 Oct 2026 (revised 28 Oct 2026) to code that is already built (T0.3, T1.3, T1.4, T1.7, T2.2, T3.1–T3.3, T3.5, T3b.3, T3b.4). Qty Inspection is entered on Home with the number pad; NO DEFECT disappears; **Qty Defect counts findings and Qty A-Grade = Qty Inspection − Qty Defect**; limits BR-10 (≥ 1, ≥ Qty Defect, ≤ partial / Qty Order); Qty A-Grade `0` and rates `0,0%` while Qty Inspection is empty or not valid. Specs: ADR-019 (decisions 1–9); PRD v0.7 FR-04, FR-06, FR-08, FR-11, **FR-15**, BR-01, BR-02, **BR-10**; doc 02 v2.1 §4.1, §6.3, §9; doc 04 v2.1 §4.1, §4.2, A17; doc 03 v0.4 §4.2, §5.5; doc 05 v0.3 §8, **§10b (S5b)**, §11, §13.1, §15, U20–U22. Do the tasks in order on one feature branch; T5.1–T5.3 ship in one release (the API accepts both payload shapes, so tablets that have not updated yet keep working). Merge only after T5.1–T5.4 and the full regression (`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm e2e`) are green. Recommended before T4.4, so the pilot runs with the counting the PSI will keep.

### T5.1 Shared counting engine and limits (`packages/shared`)
Replace the ADR-008 counting with ADR-019: the `SET_QTY_INSPECTION{qty}` event, `noDefect()` removed, `totals(state, po)`, `qtyInspectionLimits(qtyDefect, partial, orderQty)`, `checkQtyInspection`, `computeTotals(counts, findings)` for both payload shapes, `countingRule(counts)` (doc 03 §5.5). Type-only shims elsewhere keep `pnpm typecheck` green; web and API behaviour tests that encode ADR-008 are rewritten in T5.2/T5.3.
- [ ] **Regression:** one REWORK pair with three findings raises Qty Defect by exactly 3 (not 1) and lowers Qty A-Grade by 3; likewise B-GRADE (Qty B-Grade +3).
- [ ] Unit tests reproduce every row of the ADR-019 table; the doc 02 §9 example (Qty Inspection 30, 10 REWORK pairs with 8 findings, 2 B-GRADE pairs with 3 findings) gives Qty Defect 11, B-Grade 3, A-Grade 19, RFT 0,633, Defect Rate 0,367, rule `ADR-019`.
- [ ] Qty Inspection empty, below Qty Defect or above the maximum → Qty A-Grade, Defect Rate and Pass Rate `null` (shown as `0` / `0,0%`), Qty Defect and Qty B-Grade still counted.
- [ ] `qtyInspectionLimits`: min = max(1, Qty Defect); max = partial qty when set, else Qty Order. `checkQtyInspection` gives `IMPOSSIBLE` for Qty Defect > Qty Order, Qty Defect > partial qty and any min > max; then no value is accepted and no finding is removed.
- [ ] Recording a finding is never refused because of Qty Inspection; the last `SET_QTY_INSPECTION` wins; a SET never changes the UNDO history; UNDO follows FR-08 (two cases) and never changes Qty Inspection; a `NO_DEFECT` event left in an old session is ignored on replay.
- [ ] `computeTotals` with `{ rework, bGrade, noDefect }` still gives the ADR-008 figures and rule `ADR-008`; with `qtyInspection` it gives the ADR-019 figures and rule `ADR-019`.

### T5.2 Database and API (migration 0006, submission write, admin read)
Migration `0006` exactly as doc 02 §4.1 "Migration 0006"; the submission schema and checks of doc 04 §4.1–§4.2 (rule 3); the write stores `counting_rule`; the admin list, detail and CSV carry `countingRule` and the new `counts` (A17).
- [x] On a database that holds ADR-008 submissions, `pnpm db:migrate` applies 0006, every old row reads `counting_rule = 'ADR-008'` with its numbers unchanged, and the immutability trigger is still in place; a second run applies nothing.
- [x] The checks reject an ADR-019 row with `qty_no_defect` set, `qty_a_grade` ≠ `qty_inspection − qty_defect`, `qty_inspection` below `qty_defect` or above `COALESCE(partial_qty, order_qty)`; they accept a valid ADR-019 row and still accept an ADR-008 row with its original figures.
- [x] `POST /submissions` validates on its own (never trusting the tablet): one test per rule-3 failure (both or neither of `qtyInspection`/`noDefect`, not a positive integer, below Qty Defect, above the partial, above `ORDER QTY`, Qty Defect above the maximum), each `422 VALIDATION_FAILED` with path `counts.qtyInspection`; the stored totals equal the server's own calculation (A-Grade = Qty Inspection − Qty Defect) and pass the database re-check; a valid ADR-019 payload is stored with `counting_rule = 'ADR-019'` and `qty_no_defect` null; an ADR-008 payload (sealed by the old app) is stored with `'ADR-008'` and the ADR-008 figures.
- [x] The views and the CSV export show `counting_rule` from the row; `qty_no_defect` is empty for ADR-019 rows.

### T5.3 Tablet app (web)
Home: QTY INSPECTION row tappable (`StatRow onClick`, U20), dialog S5b with `NumberPad min` (U21), results and notices of §8.1–§8.2. Defect screen: NO DEFECT gone (§11.1–§11.2), UNDO cases (§11.4). Submit PO: the Qty Inspection checks of §13.1; sealing writes `counts.qtyInspection`. Exports show the same seven values as Home. Port the two new optional props into `design-system/components` (index.d.ts, README, bundle) and `apps/web/src/ui` with the same names.
- [x] S5b: SIMPAN disabled outside `min`…`max` with the NumberPad message; SIMPAN stores the event before closing; the value survives a reload and belongs to the selected PO only (AC-15.1 … AC-15.4).
- [x] Each row of the §8.2 state table and each new row of §13.1 has a test; the `/ui` catalogue shows `StatRow` with `onClick` and `NumberPad` with `min`; every tappable element is ≥ 44 × 44 px.
- [x] Home shows Qty A-Grade `0` and both rates `0,0%` while Qty Inspection is empty or not valid; Qty Defect and Qty B-Grade always show the findings; a finding recorded after Qty Inspection makes it not valid without blocking the tap.
- [x] Playwright covers: login → add PO with partial → REWORK with 2 defects → END → B-GRADE with 1 defect → END → UNDO disabled → Home shows A-Grade 0, rates 0,0% → QTY INSPECTION 2 refused (below 3 defects) → QTY INSPECTION 30 → Home shows A-Grade 27, Defect Rate 10,0%, Pass Rate 90,0% → submit; the stored submission has Qty Inspection 30, Qty Defect 3, A-Grade 27 and `counting_rule = 'ADR-019'`.
- [x] An outbox item sealed before the update (fixture with `noDefect`) is sent unchanged and stored as ADR-008.

### T5.4 Admin app
A1 list and A1b detail show the counting rule and the counts (doc 05 §20.3).
- [x] The detail of an ADR-019 submission shows Qty Inspection, REWORK and B-GRADE pairs and "Qty Inspection diisi PSI"; an ADR-008 one shows its NO DEFECT count and "Hitung per tap (lama)" ("Hitung per tap (NO DEFECT)" since ADR-021).
- [x] The admin Playwright tests pass with both kinds of submission in the database.

## Phase 6 — PSI lv.2 counts with taps, data per factory and cell, slimmer exports (ADR-021) · Done 29 Oct 2026

A change request of 29 Oct 2026 to code that is already built (Phase 5). Specs: ADR-021; PRD v0.8 AC-02.4, FR-04, FR-06, FR-08, FR-11, FR-12, FR-15, BR-01, BR-02, BR-09, BR-10; doc 02 v2.2 §4.1; doc 03 v0.5 §4.1, §4.2, §4.4; doc 04 v2.2 §4.1, §4.2, A18; doc 05 v0.4 §8, §11, §13.1, §15, G4. One branch, one release; no database migration.

### T6.1 Counting engine per PSI level (`packages/shared`)
`CountingMode` (`ENTERED` / `TAPPED`), `countingMode(level)`, `emptySession(mode)`, `replay(events, mode)`, `noDefect(state, po)`, `canAddPair`, `startInspection(state, type, po)`; `totals` and `checkSubmit` (`NO_PAIRS`) per mode; `buildSubmission` sends `noDefect` for `TAPPED`.
- [x] NO DEFECT: Qty Inspection +1, Qty A-Grade +1; a REWORK / B-GRADE pair counts at END INSPECTION; three findings in one B-GRADE pair add 3 to Qty Defect and Qty B-Grade; UNDO right after NO DEFECT removes it.
- [x] At the partial quantity / Qty Order: NO DEFECT, REWORK and B-GRADE refused, defects of an open inspection still recorded; a partial lowered afterwards gives ABOVE.
- [x] `TAPPED` ignores `SET_QTY_INSPECTION`; `ENTERED` ignores `NO_DEFECT`; tablet totals equal `computeTotals` of the submitted counts.

### T6.2 API maximum and admin label
- [x] `POST /submissions` refuses tapped counts above `partial.qty` / `ORDER QTY` (`counts`, `INVALID`); the doc 02 §9 test example moves to the 1.200-pair fixture PO so its 30 pairs fit.
- [x] The admin app labels ADR-008 rows "Hitung per tap (NO DEFECT)".

### T6.3 Tablet app (web)
- [x] PSI lv.2: NO DEFECT on S6 (toast, UNDO "No Defect dibatalkan"), disabled during an inspection and at the maximum with the S6 notice; QTY INSPECTION on Home not tappable; SUBMIT PO with no pair → "Belum ada pasang diinspeksi"; the payload carries `noDefect`. PSI lv.1 unchanged.
- [x] POs, sessions and the screen per username + factory + cell (Dexie v2/v3, `repo.claimUnscoped`): another factory or cell starts empty and the first comes back (Vitest and Playwright `login.spec.ts`); a database of version 1 opens with every row kept and claimed by the next login.
- [x] The floating toast lets taps through (NO DEFECT tapped in a row).

### T6.4 Exports
- [x] PDF and Excel without the Foto column and without the full defect list (no "DAFTAR DEFECT" table, no "Daftar Defect" sheet).

### T6.5 Admin reload
- [x] The tablet service worker leaves `/admin`, `/admin/` and `/admin/…` to the server (Playwright `pwa.spec.ts`, which fails without the denylist).

## Phase 7 — PSI Inspection Report: all defects, rework re-inspection, template exports (ADR-022) · Done 2 Nov 2026

A change request of 30 Oct 2026 (`docs/change-psi-feature-export.md`) to code that is already built (Phase 6). Spec: ADR-022; the PRD, doc 02, doc 03, doc 04 and doc 05 sections are written in T7.1 before any code. One branch (`phase-7-psi-report`, in a worktree), one PR, one release; one database migration (`0007`). Order: T7.1 → T7.2 → T7.3 → T7.4 / T7.5 → T7.6 → T7.7 → T7.8.

### T7.1 Docs (ADR-022)
Bring every spec in line with ADR-022 before code; no code in this task.
- [x] PRD: FR-04 (Inspection Rework QTY, Rework and Approved on Home), FR-05 (ALL DEFECT instead of TOP 5 DEFECT), FR-06 / AC-06.3 (END INSPECTION needs a defect; Defect screen list per inspection), FR-10 / BR-04 (a photo per defect for PSI lv.2), FR-12 (exports in the template layout, report figures of ADR-022 decision 7), BR-01 (Inspection Rework QTY shown, still outside the formulas), a new BR for the Rework and Approved limit, §12 glossary (PSI Inspection Report, Inspection Rework QTY, Rework and Approved, Offered Lot Qty, Balance Qty, Balance Rework, Total Approved Qty).
- [x] Doc 02 v2.3: `submissions.qty_rework_approved`, `submissions.photo_rule`, their CHECKs and backfill, §7 photo sizes; reporting views if they list submission columns.
- [x] Doc 04 v2.3 + `04-openapi.yaml`: `counts.reworkApproved`, `photoRule`, validation and error codes (limit, photo missing per defect when `photoRule = 'ALL'`), body limit 100 MB, the admin detail and CSV fields.
- [x] Doc 03: the export section (tablet, one PO session, PDF and Excel contents), the photo resize target 500 KB, the multipart limits.
- [x] Doc 05: Home (ALL DEFECT list, the two rework rows, the number pad for Rework and Approved and its states), S6 (END INSPECTION state, list per inspection), the export layouts, admin A-screens (title, new fields).
- [x] `CLAUDE.md` and `AGENTS.md`: UI label `ALL DEFECT` replaces `TOP 5 DEFECT`; hard rule 6 and the counting notes follow ADR-022; ADR range up to 022.

### T7.2 Shared rules (`packages/shared`)
`APP_NAME` "PSI Inspection Report"; event `SET_REWORK_APPROVED`; `totals()` adds Inspection Rework QTY, Rework and Approved, Inspected Qty (Including Rework) per PSI level, Rejected Qty, Total Approved Qty, Not Reworkable Defect %, Offered Lot Qty, Balance Qty, Balance Rework; `allDefects()` (the ranked list, `top5` kept for `photoRule` TOP5 checks); `missingPhotos` by photo rule; `checkSubmit` refuses a Rework and Approved above Inspection Rework QTY; `buildSubmission` sends `counts.reworkApproved` (empty → 0) and `photoRule: 'ALL'` for PSI lv.2.
- [x] Unit tests reproduce the ADR-022 decision 7 table for PSI lv.1 and PSI lv.2 (the lv.2 Including Rework equals QTY INSPECTION; the lv.1 one adds the REWORK pairs).
- [x] Rework and Approved: 0 ≤ value ≤ Inspection Rework QTY; UNDO of a REWORK start below the value leaves the value and makes it not valid (SUBMIT refused), never changed by the app.
- [x] PSI lv.2 with 7 defects: `missingPhotos` lists all 7 under `ALL`, the Top 5 under `TOP5`; PSI lv.1 never needs a photo.
- [x] `APP_NAME` tests in `packages/shared` and `apps/api` updated.

### T7.3 Database and API
Migration `0007`: `submissions.qty_rework_approved` (NULL allowed, CHECK 0 ≤ value ≤ `qty_rework`), `submissions.photo_rule` (`'TOP5'` / `'ALL'` / NULL), no backfill: existing rows keep NULL (Top 5 rule for PSI lv.2); the immutability trigger and grants unchanged. `POST /submissions` reads `reworkApproved` and `photoRule`; multipart body limit 100 MB.
- [x] `pnpm db:migrate` applies `0007` once; a second run applies nothing; an UPDATE of the new columns is refused like every submission column.
- [x] A payload with `photoRule: 'ALL'` and a defect without photo → `422 PHOTO_MISSING` for that defect; without the marker (older app) only the Top 5 need a photo and the payload is accepted (`201`).
- [x] `reworkApproved` above `counts.rework` → `422` on `counts.reworkApproved`; the database CHECK refuses it too.
- [x] A submission with 98 photos of 1 MB is accepted; 100 MB + 1 byte → `413 PAYLOAD_TOO_LARGE`.
- [x] Admin detail and CSV carry Rework and Approved and the photo rule; old rows show them empty.

### T7.4 Tablet Home and name (web)
- [x] `index.html` title, manifest `name` "PSI Inspection Report" / `short_name` "PSI Inspection", login brand.
- [x] ALL DEFECT list: every defect in ranking order, scrolling inside its pane, photo status per row for PSI lv.2 ("Foto wajib" or the thumbnail); SUBMIT PO and EXPORT refused while one is missing (`MissingPhotosDialog` lists all).
- [x] Hasil pane: Inspection Rework QTY (read-only) and Rework and Approved (number pad, disabled at 0, not-valid state after UNDO; a not-valid value keeps the row tappable, also at 0 rework, so it can be corrected); every change saved to IndexedDB before the screen confirms it (NFR-03).
- [x] Photo resize target 500 KB.
- [x] Playwright: PSI lv.2 with 7 defects needs 7 photos before SUBMIT PO; Rework and Approved entered, sent and shown; `smoke`, `pwa` and `export` title checks updated.

### T7.5 Tablet Defect screen (web)
- [x] END INSPECTION disabled after REWORK / B-GRADE until a defect is tapped; UNDO of the only defect disables it again; UNDO of the start removes the inspection.
- [x] The defect list shows only the current inspection and is empty at each new start; Home totals unchanged.
- [x] Playwright for both flows (PSI lv.1 and PSI lv.2).

### T7.6 Exports (web)
- [x] Excel: one sheet in the template's labels and order (title, Part I, Part II, Part III vertical label/value block (template rows 25–37), Defect Findings List No / Defect / Severity / Qty / %), values only; figures equal the T7.2 totals.
- [x] PDF: "PSI INSPECTION REPORT", "DATE INSPECTION" (inspection date), results with the two rework figures, an all-defect table (No / Defect / Severity / Area / Qty / %), every photo.
- [x] File name `PSI_<PO>_<yyyyMMdd>`; PDF creator "PSI Inspection Report".
- [x] Vitest on the report model (PSI lv.1 and lv.2, a PO with and without partial quantity); Playwright `export.spec.ts` downloads both files.

### T7.7 Admin app
- [x] Title "PSI Inspection Admin".
- [x] Submission detail: Inspection Rework QTY, Rework and Approved ("—" for older rows), photo rule, every photo.
- [x] Playwright admin detail test updated.

### T7.8 Load test
- [x] `pnpm test:load` with 15 photos per PSI lv.2 submission (`LOAD_PHOTOS`, default 15) passes the T3.7 targets; figures recorded in the PR.

## Phase 8 — NO DEFECT total with the number pad, defect photo from the gallery (ADR-023) · Done 11 Nov 2026

A change request of 10 Nov 2026 to code that is already built (Phase 7). Spec: ADR-023; PRD v0.9.3 FR-06, FR-08, FR-09 (AC-09.3), FR-10 (AC-10.7), BR-01; doc 03 v0.6.3 §4.2, §4.5, R8; doc 05 §11.1, §11.2, §11.4, §11.6 (S6a), §12.1, §12.2, §G. Tablet only: no database migration, no API or contract change, exports and admin app unchanged. One branch (`phase-8-no-defect-photo-source`, in a worktree), one PR, one release. Order: T8.1 → T8.2 → T8.3 / T8.4 → T8.5.

### T9.1 Docs (ADR-024)
Bring every spec in line with ADR-024 before code; no code in this task.
- [x] ADR-023 in doc 07 (and the missing ADR-021 row of its summary table); amendment notes on ADR-021 decisions 1 and 2 and ADR-022 decision 3.
- [x] PRD v0.9.3: FR-06, FR-08 (UNDO of a set total), FR-09 and AC-09.3 (NO DEFECT row and its limit), FR-10 and AC-10.7 (camera or gallery, unreadable image), BR-01, BR-02 and the glossary ("NO DEFECT pairs").
- [x] Doc 03 v0.6.3: event `SET_NO_DEFECT{qty}`, `setNoDefect`, `noDefectRun` as a list of steps, the two photo inputs, R8.
- [x] Doc 05: the always-shown NO DEFECT row (`HistoryRow onClick`), S6a, UNDO toast, the photo menu for add and GANTI FOTO, copy in §G.
- [x] `CLAUDE.md`: ADR range up to 023, hard rules 5 and 6.

### T9.2 Shared rules (`packages/shared`)
Event `SET_NO_DEFECT{qty}`; command `setNoDefect(state, qty, po)`; `noDefectRun` becomes the list of the run's steps (tap, or set with the total before it).
- [x] `TAPPED`: `SET_NO_DEFECT` replaces the NO DEFECT pairs counted so far; later `NO_DEFECT` taps add one each; Qty Inspection, Qty A-Grade and both rates follow; `buildSubmission` sends the set value in `counts.noDefect` and `totals` equals `computeTotals` of the submitted counts.
- [x] `setNoDefect` accepts integers 0 ≤ qty ≤ (partial or Qty Order) − REWORK − B-GRADE pairs; refuses above it and during an inspection; accepts lowering when the maximum is already exceeded (ABOVE cleared); returns no event for an unchanged value.
- [x] UNDO after taps, a set and more taps takes back the later taps one by one, then the set (back to the total before it), then the earlier taps; a REWORK / B-GRADE start ends the run; UNDO is disabled once the run is empty.
- [x] `ENTERED` (PSI lv.1) ignores `SET_NO_DEFECT`; a session without the event replays to the same state as before.

### T8.3 Tablet Defect screen (web)
- [x] `HistoryRow` gets the optional `onClick` (button, ≥ `--tap-min`) in `apps/web/src/ui`, `design-system/components/index.d.ts` and its README.
- [x] PSI lv.2 with no inspection running: the NO DEFECT row shows at 0, after taps and at the maximum, and opens S6a; hidden during an inspection; PSI lv.1 never sees it; the empty text "Belum ada data tercatat." is removed.
- [x] S6a: pre-filled, "Maksimum {max} pasang", above the maximum "Melebihi maksimum {max} pasang" and SIMPAN disabled, empty saves 0; SIMPAN writes the event to IndexedDB before closing (NFR-05), toast "No Defect diubah menjadi {n}"; BATAL changes nothing; UNDO toast "Perubahan No Defect dibatalkan".
- [x] Vitest for the row and the dialog.

### T8.4 Tablet photo menu (web)
- [x] The photo button and GANTI FOTO open "Foto defect" with Ambil Foto (input with `capture="environment"`) and Pilih dari Galeri (input without `capture`), both `accept="image/*"`; BATAL or a cancelled picker changes nothing.
- [x] An image that can't be decoded → toast "Foto tidak bisa dibaca. Pilih foto JPG atau PNG.", nothing stored; a gallery photo goes through the same resize (≤ 960 px, ≤ 500 KB).
- [x] `HomeScreen.test.tsx` (the `capture` check) and the photo tests updated.

### T8.5 End-to-end
- [x] Playwright, PSI lv.2: set NO DEFECT to 120, tap NO DEFECT once, UNDO twice (121 → 120 → previous total), set again, SUBMIT PO; the API stores `qty_no_defect` equal to the total.
- [x] Playwright, PSI lv.2: a photo attached through Pilih dari Galeri (`setInputFiles`) is accepted and SUBMIT PO succeeds.
- [x] Device check of both photo paths on a physical tablet (manual; target Redmi Pad 2, T4.2). Done on a substitute tablet: Samsung SM-T225, Android 12, Chrome 156, installed app (11 Nov 2026, `phase5-integration-review.md`); the product owner accepted that result for this task on 11 Nov 2026. The Redmi Pad 2 run stays open in T4.2 and go-live step G0 (`phase5-release-preparation.md` §8.2).

## Phase 9 — Admin corrections of submissions (ADR-024) · Planned 19 Nov 2026

A change request of 19 Nov 2026 (ADR-024, PRD FR-17). Spec: ADR-024; the PRD, doc 02, doc 03, doc 04 and doc 05 sections are written in T9.1 before any code. One branch (`phase-8-corrections`), one PR, one release; one database migration (`0008`). Order: T9.1 → T9.2 → T9.3 → T9.4 / T9.5 → T9.6.

### T9.1 Docs (ADR-024)
Bring every spec in line with ADR-024 before code; no code in this task.
- [x] ADR-024 written and accepted; ADR-018 decision 6 amended.
- [x] PRD v0.10: FR-17 with AC-17.1–17.7, AC-12.5, BR-07, AC-14.4, scope, glossary (Revision, Effective version).
- [x] Doc 02 v2.4: §4.4 revision tables, §6.5 correction write, §7 revision photo keys and tablet read-back, §8 views on the effective version, Q4, Q8, Q9.
- [x] Doc 04 v2.4 + `04-openapi.yaml` 2.4.0: §3.4 tablet correction reads, §8.1 correction endpoint, `REVISION_CONFLICT`, A20.
- [x] Doc 03 v0.7: §4.2 Dexie version 4, §4.10 exports from a correction, §4.11 correction check, §5.4.1 correction procedure.
- [x] Doc 05 v0.6: A1 "Rev" chip, A1b KOREKSI and Riwayat, A1c correction form, S9 "Dikoreksi admin", §8.5 export mark, copy, U18, U23.
- [x] `CLAUDE.md` hard rules 2 and 6 and the `.claude/rules/api-postgres.md` immutability rule follow ADR-024.

### T9.2 Shared rules (`packages/shared`)
The database-free checks of doc 04 §4.2 (counts, duplicate findings, partial, photo coverage, clock) move from `apps/api/src/submissions/submission-checks.ts` to `packages/shared/src/rules.ts`, unchanged, so the API, the correction and the admin form use one copy. `revision.ts`: `checkRevision(request, original, base, context)`: those checks for the original's counting rule and photo rule, plus reason (10–500), level unchanged, the counts field of the rule, `reworkApproved` required, `keep` only for a base photo, `NO_CHANGE`; `revisionVersion` builds the new version (PO snapshot, `firstRecordedAt`, kept photos); `versionTotals` reuses `computeTotals`; `revisionChanges(before, after)` builds the `changes` object.
- [x] Unit tests: a correction of the ADR-019 example (doc 02 §9) to Qty Inspection 25 gives A-Grade 14; Qty Inspection below Qty Defect, above the partial or Qty Order → the same errors as a submission; PSI lv.2 noDefect above the maximum refused; reworkApproved above rework refused; a level change refused; an identical correction is `NO_CHANGE`.
- [x] Photo rule: `ALL` with a new defect and no photo → `PHOTO_MISSING`; `TOP5` needs only the Top 5; PSI lv.1 with a photo → `PHOTO_NOT_ALLOWED`.
- [x] `revisionChanges` lists changed header fields, counts, findings added / removed / changed and photos replaced, and nothing for equal versions.

### T9.3 Database and API
Migration `0008`: `submission_revisions`, `submission_revision_findings`, `submission_revision_photos`, their immutability triggers and the rule constraint trigger, grants (`m100_app` SELECT + INSERT), `v_effective_submissions`, the four reporting views rebuilt on the effective version with the new `v_submissions` columns. `SubmissionRevisionRepository`; `POST/GET /admin/submissions/{id}/revisions`, `GET /admin/submissions/{id}?revision=`, `GET /admin/revision-photos/{id}`; list, detail and CSV on the effective version; `GET /submissions/corrections`, `GET /submissions/{id}/corrections/{n}/photos/{defectId}`; `sweep-photos` also keeps revision photo keys. As built: three commits (T9.3a migration and repository, T9.3b admin endpoints, T9.3c tablet endpoints and sweep); corrections of one submission are serialised by a transaction advisory lock, not `FOR UPDATE` (that needs an UPDATE grant); the CSV's revision columns come after the Top 5.
- [x] `pnpm db:migrate` applies `0008` once; a second run applies nothing; UPDATE, DELETE and TRUNCATE of every revision table fail, and the original tables' triggers are unchanged.
- [x] A correction is written with its findings, photos and one `audit_log` row (`submission.revise`); the original rows are byte-for-byte unchanged; `v_submissions` and `v_top5` show the new figures with `revision_no` 1; `revision=0` returns the original.
- [x] Refused with `422` and nothing written: reason under 10 characters, level change, BR-10 / BR-11 break, duplicate finding, missing photo under `ALL`, no change. `baseRevisionNo` stale → `409 REVISION_CONFLICT`; two admins at once → one `201`, one `409`; same `revisionId` and bytes → `200`, other bytes → `409 CONFLICT`.
- [x] A changed PO takes article, model, destination, Qty Order, PODD and CRD from `pos`; an unchanged PO keeps the previous snapshot after the PO master is edited.
- [x] A kept photo points to the earlier object; a new one is stored under `r<n>/`; `sweep-photos --dry-run` lists neither.
- [x] A tablet resend of the original after a correction → `200` with the original's result.
- [x] Tablet endpoints: the author's token gets the newest correction; another PSI's token, an uncorrected or unknown UUID → absent; more than 50 ids → `422`; a photo of an older revision or another PSI → `404`; an admin cookie on them → `401`, a tablet token on the admin endpoints → `401`.
- [x] CSV carries `revision_no`, `corrected_at`, `corrected_by`, `correction_reason`.
- [x] `04-openapi.yaml`: `AdminSubmissionDetail` lists `revisionNo`, `latestRevisionNo`, `correctedAt`, `correctedBy`, `correctionReason` and `photos[].url` as required again (left optional in T9.1/T9.2 so the contract tests stay green until the API returns them).

### T9.4 Admin app
- [x] A1: "Rev {n}" chip; filters on the effective version.
- [x] A1b: KOREKSI, the correction notice, Riwayat with each change, earlier versions read-only.
- [x] A1c: the form of doc 05 §20.3a for PSI lv.1 and PSI lv.2 (counts, findings, photos, live totals), the reason dialog, `409 REVISION_CONFLICT` and `422` handling, unsaved-changes warning.
- [x] Playwright: correct a PSI lv.1 submission (Qty Inspection and a finding) and a PSI lv.2 submission (replace a photo, add a defect with its photo); check the list chip, detail, history and CSV; a stale form gets the conflict notice.

### T9.5 Tablet app (web)
Dexie version 4 (`corrections`, `correctionPhotos`); the correction check in the outbox loop (doc 03 §4.11); the S9 mark; exports from the correction (doc 03 §4.10).
- [x] Vitest: a received correction is stored in one transaction with its photos; a failed photo download stores nothing; a newer revision replaces the older; the outbox item's `payloadJson` and photos are unchanged; rows go with the outbox item after 7 days.
- [x] Vitest on the report model: the export of a corrected item uses the correction's figures, photos and inspection date and carries the revision mark.
- [x] Playwright against the real API: a PSI submits, an admin corrects through the API, the tablet shows "Dikoreksi admin" with the reason in Pengaturan and EXPORT PDF / EXCEL carry the corrected numbers; Home and the open session are unchanged.

### T9.6 Load and regression
- [ ] `pnpm test`, `pnpm e2e`, `pnpm typecheck`, `pnpm lint` green; `pnpm test:load` (quick settings) passes with the correction check of 50 tablets running.

## Phase 10 — adidas CTQ / FTW defect catalogue, area buttons, Super Admin (ADR-026) · Planned 28 Nov 2026

A change request of 28 Nov 2026 (ADR-026). Spec: ADR-026; the PRD, doc 02, doc 03, doc 04 and doc 05 sections are written in T10.1 before any code. Source data: `reference/mapping/defect-ctq.md` (catalogue) and `reference/mapping/legacy-defect-map.csv` (D### → FTW). One branch (`phase-10-ctq-catalogue`), one database migration (`0009`), one release. Order: T10.1 → T10.2 → T10.3 → T10.4 → T10.5 / T10.6 → T10.7. The catalogue is switched on the server only after T10.7 passes, at a shift change (ADR-026 decision 8).

### T10.1 Docs (ADR-026)
Bring every spec in line with ADR-026 before code; no code in this task.
- [x] ADR-026 written and accepted; ADR-009 amended; ADR-025 and ADR-026 in the index.
- [x] PRD v0.11: FR-07 (area buttons, CTQ, FTW, description), FR-14 (Super Admin, layered delete, import format), AC-14.2, AC-14.5–14.8, glossary (FTW code, CTQ classification, Defect Category, Archive, Super Admin).
- [x] Doc 03 v0.8: §4 drill-down and the two bundled catalogues, §5 `RoleGuard` and `MasterUsage`.
- [x] Doc 02 v2.5: §3.4 defects, §3.5 areas / sub-areas / CTQ / map, §3.6 legacy map, §5.1 import format, §5.2 administration with roles, §5.3 `admins.role`, `archived_*`, §7 photo key example, §8 catalogue columns, migration 0009.
- [x] Doc 04 v2.5: §3.2 master-data document (description, nullable category), §4.2 ID formats, §6 `FORBIDDEN`, §8 admin endpoints (edit, delete / archive / restore, legacy map, roles, import options).
- [x] Doc 05 v0.7: §11 Defect screen (area buttons, Trefoil, Upper modal, CTQ and FTW levels), §15 copy, §20.5 A5 editor, §20.6 roles, delete and archive dialogs.
- [x] `CLAUDE.md`: the `ShoeMap` rule, defect identity rule 7, master data delete in rule 2, the reading table.
- [x] Source data: `reference/mapping/defect-ctq.md`, `reference/mapping/legacy-defect-map.csv` (98 rows, D026 → 1400, D098 → 340.11).

### T10.2 Database
Migration `0009`: widened ID checks; `defects.description`; `severity` nullable except for `D###`; `archived_at`, `archived_by` on `psi_users`, `factories`, `cells`, `pos`, `areas`, `sub_areas`, `families`, `defects`, `area_map`; `legacy_defect_map`; `admins.role` (`admin` | `super_admin`, default `admin`); grants; the reporting views with the catalogue columns (ADR-026 decision 3). Repositories: `usage(entity, id)` (who refers to a row), `delete`, `archive`, `restore`. As built: `PgMasterUsageRepository` (`usage`, `remove` = delete or archive in one transaction with the row locked, `restore`), `AdminRepository.setRole`; a map row counts as used when a finding has its area, sub-area and defect; `ON DELETE RESTRICT` answers `23001`; the internal view `v_catalog_defects` gives the catalogue columns; the TypeORM entities get the new columns in T10.5, where they are first used.
- [x] `pnpm db:migrate` applies `0009` once; a second run applies nothing; existing submission rows are byte-for-byte unchanged and their triggers still refuse UPDATE and DELETE.
- [x] A `D###` defect without severity is refused; an FTW defect without category is accepted; an ID of neither form is refused.
- [x] `v_findings` of an old finding carries the mapped FTW defect; of a new finding, its own.
- [x] Deleting a used defect, area, PO or PSI user is refused by the database (FK) and the repository archives it instead; an unused one is deleted.

### T10.3 Catalogue import
Parser and import for the format of ADR-026 decision 7 (`import-master --mapping <file> [--archive-missing]`, `POST /admin/area-map/import?dryRun=&archiveMissing=`); `reference/mapping/defect-mapping-template.xlsx` and `reference/mapping/defect-mapping-ctq.xlsx` (the 109 rows and the legacy map, generated from `defect-ctq.md` and `legacy-defect-map.csv`). As built: `parse-catalogue.ts`, `import-catalogue.ts` (`loadStoredCatalogue`, `importCatalogue`), `catalogueFromBuffer` / `readCatalogue` in `sources.ts`, `MasterDataRepository.upsertLegacyMap` and `archiveMissing`, `scripts/build-catalogue-workbook.mjs` (`pnpm catalogue:workbook`); the admin endpoint tells the two formats apart by the sheet `Defects` (CSV: the column `Code Area`) and refuses `archiveMissing` for the old workbook; a code with a decimal point in a number cell is refused (51.10 would read as 51.1); a defect that findings use cannot move area, sub-area or CTQ; `04-openapi.yaml` lists `archiveMissing` and `archived`; `AreaId` / `DefectId` in `packages/shared` are plain strings now. The old catalogue has 17 families (F01–F17), not 15. The Super Admin guard on `archiveMissing` comes with T10.5.
- [x] The CTQ file imports 10 areas, 15 sub-areas (6 under 300 and 9 implicit), 34 CTQ classifications, 109 defects, 109 map rows and 98 legacy rows; a second run changes nothing.
- [x] Refused with every row listed: duplicate FTW code, FTW code outside its sub-area / area, a CTQ code with two names, a sub-area under two areas, an unknown category, a legacy row to an unknown defect.
- [x] `--archive-missing` dry run lists A01–A12, their sub-areas, F01–F17, D001–D098 and 437 map rows; the real run archives them and deletes nothing.

### T10.4 Shared rules and API
`packages/shared`: ID formats, category order (CRITICAL > MAJOR > MINOR > none) in `rankDefects()` / `top5()`, and the mapping loader for the new master-data document. API: `/master-data` carries description and a nullable category; submissions accept old and FTW IDs, including `photo_<defectId>` parts. Findings and revision findings snapshot `defect_description`; admin detail carries `defectDescription`; tablet and admin show no chip for a defect without category (the tablet layout follows in T10.6). The readiness check now requires active defects and areas rather than exactly 98 defects and 12 areas, so the CTQ import keeps Submit PO available (doc 02 section 10).
- [x] Unit tests: Top 5 with categories and a defect without category; 200.01 and 200.02 stay two defects.
- [x] `04-openapi.yaml` 2.5.0: `DefectId` and `AreaId` of both forms, nullable `Classification`, master-data defect `description`, admin finding `defectDescription`; contract tests green. The admin §8.2 endpoints, `FORBIDDEN` and `IN_USE` follow in T10.5.
- [x] Jest: a submission with FTW defects and photos `320.04.jpg`; a submission of a session started on the old catalogue after the switch is accepted (`201`); an ADR-019 and an ADR-008 payload as before.

### T10.5 Admin app: Super Admin and full master editing
Split into two independently validated commits.

**T10.5a: API.** Role in the principal and `/admin/me`; `@SuperAdmin()` checked by the session guard; Super Admin role assignment with self-change and last-active-Super-Admin protection; CLI `--role` and `--set-role` for bootstrap. Catalogue CRUD (areas, sub-areas, CTQ, defects, area map, legacy map), full existing master editing, usage, layered delete and inactive restore. Lists hide archives unless `archived=true`; PO filtering happens before the result limit. Master mutations, audit and version increment share one transaction; a used code cannot change. Template download uses the workbook already copied by the release builder. OpenAPI includes the endpoints and role/error contracts.
- [x] Jest with PostgreSQL: an admin gets `403 FORBIDDEN` on delete, restore, code edits, roles and `archiveMissing`; the last active Super Admin cannot lose the role; each master change writes one audit row and bumps `master_version`.
- [x] Jest: unused CTQ deletion, used-defect archiving with submission detail preserved, inactive restore, used-code rejection, catalogue editing and template download; OpenAPI contracts checked.

**T10.5b: admin UI.** A2-A4 full editing, delete/archive dialog, Arsip filter and restore; A5 catalogue editor tabs and import options; A6 role chip, creation and role change. Restricted actions hidden from ordinary admins. The existing Map tab remains available alongside the catalogue tabs. Legacy names include archived defects; the archiveMissing checkbox resets the preview and requires choosing the file again.
- [x] Vitest components for role visibility, used-code locking, description editing, delete/archive/restore, server refusals and import-preview invalidation (53 admin tests in total).
- [x] Playwright: a Super Admin edits a defect description, deletes an unused CTQ (gone) and a used defect (archived, still on the submission detail), restores it inactive; an admin sees no delete or role controls. Role creation/change also covered; all 38 admin scenarios pass.

### T10.6 Tablet Defect screen
Area buttons with counts and the Trefoil, the Upper modal, CTQ and FTW levels with description, code and category chip, breadcrumb; exports and the history with FTW code and description.
- [x] Vitest: drill-down skips the implicit sub-area and single-option levels (area 1400 records at once); counts per area and sub-area.
- [x] Playwright (`tablet-landscape`, 915 × 412, 800 × 1280): record a REWORK in 320 › 51.6 › 320.01 and a B-GRADE in 100 › 52.2 › 100.02; UNDO, BACK, reload; every target ≥ 44 × 44 px; a session with old-catalogue findings opened before the switch still shows and submits them.

As built: `AreaGrid` / `AreaButton` use the active sorted areas and token-coloured Trefoil; numeric catalogue sub-areas open in a modal. Single-defect CTQs record directly and leave their parent list ready; 1400 and 360 record without an extra choice. History and both export formats carry FTW code, description and CTQ. The bundled legacy lookup keeps pre-switch findings readable. Browser checks cover 1280 x 800, 915 x 412 and 800 x 1280, old-session submission, existing defect/export flows, and the PWA offline flow; SVG assets are now precached too.

### T10.7 Reports, regression and switch-over
- [x] Local regression: 1,686 tests passed (41 conditional skips), 88 tablet and 38 admin browser scenarios passed; typecheck and lint green. Linux release archive, SHA-256 and package verification produced from a clean commit. See `phase10-release-preparation.md` for evidence and the operator runbook.
- [x] On the server: `upgrade.sh`, then at a shift change `import-master --mapping defect-mapping-ctq.xlsx --archive-missing --dry-run`, then for real; a tablet records and submits on the new catalogue; old submissions still open in the admin app with their photos. Done with the Phase 11 release (30 Nov 2026): the dry run showed the CTQ / FTW catalogue already stored and the old one already archived (every catalogue table unchanged, nothing to archive).

## Phase 11 — Soiling area of contamination and over-cement findings (ADR-027) · Planned 28 Nov 2026

A change request of 28 Nov 2026 (ADR-027). Spec: ADR-027; PRD v0.12, doc 02 v2.6, doc 04 v2.6, doc 05 v0.8 are written in T11.1. One branch, one migration (`0010`), one release. Order: T11.0 → T11.1 → T11.2 → T11.3 → T11.4 / T11.5 → T11.6.

### T11.0 Green branch before the change
- [x] `pnpm typecheck`, `pnpm lint` green; unit tests green: shared 238, admin 53, deploy 28 (1 skipped), web 431, API 936 (40 skipped) on 28 Nov 2026.
- [x] `pnpm format:check` green after formatting `apps/api/src/admin/admin-accounts.db.spec.ts`.
- [ ] `pnpm e2e`.

### T11.1 Docs (ADR-027)
- [x] ADR-027 written and accepted; in the index.
- [x] PRD v0.12 (FR-07.7, AC-07.5–07.7, glossary), doc 02 v2.6 (§3.7, §4.2, §5.1a, §8), doc 03 (event), doc 04 v2.6 (§3.2, §4.2 rules 5 and 5a, §8.2), doc 05 v0.8 (§11.3a S6b, A5 Area Soiling, U25), `CLAUDE.md`.
- [x] `docs/02-data-design.md` repaired: an edit of T10.1 had copied the document's beginning three times into the §5.1a table (a `$` in a JavaScript replacement string); every later change is kept.

### T11.2 Database
Migration `0010`, schema only: `soiling_areas`, `soiling_area_map` (with archive columns and grants), `soiling_area_id` / `soiling_area_name` on both finding tables, the unique keys with `soiling_area_id` `NULLS NOT DISTINCT`, the views with the soiling columns. The first load of ADR-027 decision 2 comes with the catalogue import (sheet `Soiling Areas`, T11.3), not with the migration: its map rows refer to catalogue sub-areas and CTQ classifications that a fresh or not yet switched database does not hold. Layered delete covers `soiling-areas` and `soiling-map`. As built: the old unique keys (generated names) are found by their columns and replaced by `<table>_finding_key`; TypeORM entities `SoilingAreaEntity`, `SoilingMapEntity` and the admin table names are added for T11.4.
- [x] `0010` applies once; existing submission rows are byte-for-byte unchanged (the new columns are NULL); the triggers still refuse UPDATE.
- [x] Two findings of one defect differ by soiling area; a third with the same soiling area, or a second without one, is refused by the unique key.
- [x] A soiling area used by a finding or a map row is archived, an unused one deleted; a map row that findings use is archived, an unused one deleted.

### T11.3 Import and API
Sheet `Soiling Areas` in the catalogue workbook and `pnpm catalogue:workbook`; `/master-data` `soilingAreas` / `soilingMap`; `soilingAreaId` in the submission schema and the checks of doc 04 §4.2 rule 5a; snapshot of the name; admin detail, CSV and OpenAPI.
- [x] Jest: a submission with 340.01 at TOE CAP and at VAMP stores two findings; COLLAR OUT on 340.03 (over cement) is `422`; a finding without soiling area is accepted.

As built: the source of the list is `reference/mapping/soiling-areas.csv` (18 soiling areas, 28 map rows: 200 / 51.4 four, 340 / 51.4 nine, 340 / 51.5 six, 350 / 51.4 LACE, 400 / 51.4 five, 400 / 51.5 three); `pnpm catalogue:workbook` writes it as the third sheet of `defect-mapping-ctq.xlsx` and one example row into the template. The import upserts `soiling_areas` and `soiling_area_map` after the legacy map and, with `--archive-missing`, archives the soiling rows not in the sheet; a file without the sheet leaves soiling data alone (the report shows `null`). Rule 5a (`soilingFailureOf`) runs for tablet submissions and admin corrections alike, against soiling map rows active or not. The name is snapshot into `soiling_area_name`; the admin detail carries `soilingAreaId` / `soilingAreaName` (null without one), the tablet's `/submissions/corrections` carries them only on a finding with a soiling area, and a correction keeps `firstRecordedAt` per defect and soiling area. The CSV export stays one row per submission with the Top 5 per defect, so it has no soiling column. Not built: a catalogue given as CSV files holds the `Defects` sheet only; the second and third CSV files of doc 02 §5.1a (`*legacy*.csv`, `*soiling*.csv`) are not read, as for the legacy map since T10.2.

### T11.4 Admin app
A5 tab Area Soiling (Super Admin: add, edit, delete, archive, restore); soiling column in the submission detail.
- [x] Playwright: a Super Admin adds a soiling area to 500 ASSEMBLING / 51.5 and it reaches `/master-data`.

As built: `GET/POST/PATCH /admin/soiling-areas` and `/admin/soiling-map` (a map row is named by its number); delete, archive and restore use the routes of every master table. `GET /admin/area-map` also returns `soilingAreas` and `soilingMap`: the correction form already loads six lists and two more requests per load ran into the admin budget of 60 a minute (doc 03 §5.6) in the two-admin correction test. The tab Area Soiling shows two tables, Area soiling (code, name, sort, Aktif) and Peta soiling (number, sub-area, CTQ, soiling area, sort, Aktif), with search, Arsip and the Super Admin controls; an admin sees them read-only. The submission detail has the column "Area soiling" ("–" without one) and the history names the soiling area of an added, removed or changed finding. Correction form (A1c, owner's decision of 30 Nov 2026, option a): a finding read from the submission keeps its soiling area, so one defect at two soiling areas is no duplicate; a finding whose sub-area and CTQ offer soiling areas shows the select "Area soiling" with the active ones (and its own value), empty allowed as in the API; changing area, sub-area or defect clears it.

### T11.5 Tablet
S6b soiling modal, history and ALL DEFECT rows per soiling area, exports.
- [x] Vitest: grouping per defect and soiling area; the photo stays one per defect.
- [x] Playwright: tap 340.01, choose TOE CAP, tap again, choose VAMP: two history rows, defect count 2; BATAL records nothing; SUBMIT PO stores both.

As built: the event `DEFECT` carries an optional `soilingAreaId` (tablet only, no migration; an older session replays and submits without it, AC-07.7). `MappingIndex.soilingAreasOf(subAreaId, familyId)` lists the active soiling areas of the cached `/master-data` in `order` (the bundled mapping has none), `soilingArea(id)` names one, and a name the document no longer has shows its code. S6b is `SoilingDialog`; the back gesture closes it first and records nothing. ALL DEFECT and both exports use the shared `defectRows` (owner's decisions of 30 Nov 2026, option a for both): the defects in the AC-05.1 ranking by defect total, each split into one row per soiling area, the rows of a defect together by quantity, then first recorded; every row of a defect has its photo control, the missing-photo count and the photo rule stay per defect, and an export photo is numbered by its defect's first row. The export line reads "340.01 … CONTAMINATION (Stains, printing mark) — TOE CAP".

### T11.6 Regression and release
- [x] `pnpm test`, `pnpm e2e`, `pnpm typecheck`, `pnpm lint`; `pnpm release`. Commit `bed555f`: shared 243, admin 60, API 975 (40 conditional skips), web 436, deploy 28 (1 skip); 89 tablet and 40 admin browser scenarios. Release from a clean commit with SHA-256 and package checks (migrations 0001–0010, the workbook with `Soiling Areas`, no secrets, Linux argon2, LF scripts). Production has not received Phase 10 yet, so this one release carries Phase 10 and 11: operator runbook `phase11-release-preparation.md` (it replaces the server part of `phase10-release-preparation.md`).
- [x] On the server: `upgrade.sh` (migrations 0009 and 0010), then at a shift change `import-master --mapping defect-mapping-ctq.xlsx --archive-missing --dry-run` (18 soiling areas, 28 soiling map rows besides the catalogue counts of T10.7), then for real; the acceptance checks of T10.7 and of the runbook (340.01 at TOE CAP and VAMP, SUBMIT PO, admin detail, exports). Done 30 Nov 2026 with release `2026.11.30-77ba58c`: the import inserted 18 soiling areas and 28 soiling map rows (`master_version` 37 → 38), a second dry run changed nothing, and the test tablet passed the acceptance checks.

## Phase 12 — SHAS per PO on the tablet (ADR-028) · Planned 1 Dec 2026

A change request of 1 Dec 2026 (ADR-028). Spec: ADR-028; PRD v0.13 (FR-18, FR-14.9, AC-14.9–14.11, AC-18.1–18.6), doc 02 v2.7 (§3.8, §5.2, §7), doc 03 v0.9 (§4.2, §4.12, §5.1), doc 04 v2.7 (§3.5, §8.3, A21) and `04-openapi.yaml` 2.7.0, doc 05 v0.9 (§8.1, §14a S10, §20.7 A8, U26) are written in T12.1. One branch, one migration (`0013`), one release. Order: T12.0 → T12.1 → T12.2 → T12.3 → T12.4 / T12.5 → T12.6.

### T12.0 Green branch before the change
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm format:check` green on 1 Dec 2026 (commit 43cbcef). Unit tests: deploy 29 (1 skipped), shared 246, admin 60, API 985 (40 conditional skips), web 445. In the full `pnpm test` run, `multipart.spec.ts` (98 photos in a 100 MB body) failed once with `write ENOBUFS` (Windows socket buffers under the parallel Jest load) and passed 12 of 12 when run alone; the web suite was then run on its own.

### T12.1 Docs (ADR-028)
- [x] ADR-028 written and accepted; in the index.
- [x] PRD v0.13, doc 02 v2.7, doc 03 v0.9, doc 04 v2.7 and `04-openapi.yaml` 2.7.0 (the OpenAPI compile test passes), doc 05 v0.9, doc 00, `CLAUDE.md`.
- [x] `reference/mapping/Mapping_PO_SHAS.csv` committed as the first load (5,604 rows, 5,540 POs, 143 Service Identifiers).

### T12.2 Database and repository
Migration `0013`: `shas_documents`, `po_shas_map` (doc 02 §3.8) with checks and grants. `ShasRepository` + `PgShasRepository`: replace the mapping in one transaction, upload write, delete, list, PO lookup, tablet lookup.
- [x] `0013` applies once; a second run applies nothing; no submission table changes.
- [x] Jest (`*.db.spec.ts`): the upload columns are all null or all set; a document a PO uses cannot be deleted; replacing the mapping removes POs missing from the new list and keeps their documents.

As built: `db/migrations/0013_shas.sql` also checks the content-addressed `store_key` against `service_identifier` and `sha256`, the size (1 byte … 20 MB), the Service Identifier pattern, a trimmed `.pdf` file name and a trimmed, non-empty PO; `m100_report` gets no grant (doc 02 §3.8 corrected: it reads the views only, as `grants.db.spec.ts` requires). Deleting a used document is refused by `ON DELETE RESTRICT` with SQLSTATE `23001` (restrict_violation), which T12.3 answers as `409 IN_USE`. `PgShasRepository` (`apps/api/src/repositories/shas.repository.ts`): `diffMapping` (dry run), `replaceMapping` (table lock, documents upserted, missing POs deleted by an anti-join, POs upserted; an empty list empties the mapping, whether that is allowed is the service's rule), `findDocument`, `findByFileName` (case-insensitive, NFC), `listDocuments`, `totals`, `findPos` (`LIKE` wildcards escaped), `findForPo` (only with a PDF), `setPdf` (row lock, returns the previous PDF) and `deleteDocument`. Tests: `src/db/shas.db.spec.ts` (19), `src/repositories/shas.repository.db.spec.ts` (12); `grants.db.spec.ts` (4 more cases) and `migrations.db.spec.ts` list the two tables. API Jest 1,020 passed (40 conditional skips), typecheck, lint, format green.

### T12.3 API
`ShasModule`: the import parser (CSV with RFC 4180 quoting and BOM, XLSX first sheet), the dry run and real run (doc 02 §5.2), the PDF upload with matching by file name (≤ 10 files, ≤ 20 MB each, `%PDF-`), the content-addressed keys under `shas/` and removal of the old object, the admin endpoints (doc 04 §8.3), the tablet endpoints (doc 04 §3.5) with `ETag` / `304`, `SHAS_NOT_FOUND`, `audit_log` rows `shas.import`, `shas.upload`, `shas.delete`.
- [x] Jest: the dry run of `Mapping_PO_SHAS.csv` reports 5,604 read, 64 skipped, 11 without SHAS (`TIDAK ADA DI SHAS`, owner decision of 1 Dec 2026), 5,529 POs added, 141 documents, no errors; `4502535275-1` and `0903117961` keep their exact text; a file name with commas is read whole.
- [x] Jest: a PO with two Service Identifiers, or a Service Identifier with two file names, is an error and the real run writes nothing (AC-14.9).
- [x] Jest: `SHAS - 600000 - U.S.A.pdf` is matched; a JPEG renamed `.pdf`, a 21 MB PDF and an unknown name are refused per file while the other files of the request are stored (AC-14.10); the same bytes again is `unchanged`; a new version deletes the old object.
- [x] Jest: `GET /pos/{po}/shas` is `404 SHAS_NOT_FOUND` for an unmapped PO and for a document without PDF, `200` otherwise; `GET /shas/{id}` sends the bytes with the `ETag` and answers `304` to it; both need device key and token; an admin session cannot call them and a tablet cannot call `/admin/shas`.
- [x] `sweep-photos --dry-run` lists no key under `shas/`.

As built: `apps/api/src/shas/` holds `parse-shas-import.ts` (the rules of doc 02 §5.2 on the `Table` of the shared `tableFromUpload`, so CSV with BOM and quotes and XLSX are read as for the PO import), `shas-upload.ts` (busboy, up to 10 parts `file`, a file over 20 MB is kept as `tooLarge` so the others are still stored, an 11th file or more than 100 MB is `413` before anything is stored), `shas.service.ts` and `shas.controller.ts` (`ShasController` for the tablet, `ShasAdminController` for `/admin/shas`). `ShasModule` is imported before `AdminModule`, so `DELETE /admin/shas/{id}` is not taken by the generic `DELETE /admin/:entity/:id`. Owner decisions of 1 Dec 2026: `TIDAK ADA DI SHAS` in `File SHAS` (ignoring case) is valid and leaves the PO unmapped (`noShas` in the report; the marker on one row and a file on another for one Service Identifier is a conflict); a file without data rows is `422 IMPORT_INVALID`, also as a dry run. A Service Identifier must also be a safe store key segment (`CON`, `.x` are refused). A file is matched by its name (case-insensitive), else by `SHAS - <id> - …pdf` with the Service Identifier exactly as stored. A real import that changes nothing writes no audit row (doc 04 §8). `PhotoStore` cannot list one folder, so the old object of a replaced PDF is deleted by its key; a leftover after a crash stays (doc 02 §5.2 corrected). Tests: `parse-shas-import.spec.ts` (17), `shas-api.db.spec.ts` (19, OpenAPI checked for every JSON answer), the sweep test keeps a `shas/` key. API Jest 1,056 passed (40 conditional skips); typecheck, lint, format green.

### T12.4 Tablet
Dexie version 5 (`shasLinks`, `shasFiles`), the SHAS check (doc 03 §4.12), LIHAT SHAS and its states (doc 05 §8.1), S10 with `pdfjs-dist` (worker and standard fonts in the precache, no WebAssembly).
- [x] Vitest: the check stores one file for two POs of one Service Identifier, replaces it when the SHA-256 changes, removes it when no listed PO uses it, keeps everything after a failed request; the button state per row of the doc 05 §8.1 table.
- [x] Playwright (`tablet-landscape`): add a mapped PO, LIHAT SHAS opens S10 with "Halaman 1 dari {n}", BERIKUTNYA and PERBESAR work, the close button returns to Home with the session unchanged; a PO without SHAS shows the button disabled with "SHAS belum tersedia untuk PO ini."
- [x] Playwright (`pwa`): after the check, offline, LIHAT SHAS still opens the PDF (AC-18.2); no Content-Security-Policy error in the console.
- [x] Every new button measures ≥ 44 × 44 px in the three layouts (doc 05 §19).

As built: `pdfjs-dist` 6.5.438 (released 1 Nov 2026). `src/shas/shasChecker.ts` (`createShasChecker`: `check` of the listed POs, coalesced while one runs, `checkPo` for LIHAT SHAS; a PDF is stored only when its SHA-256 matches; links of POs in no PO list on the tablet and PDFs no remaining link uses are removed, so a PDF another PSI still lists stays), `src/shas/useShas.ts` (`ShasContext`, `useShasCheckLoop` at login, on every change of the PO list, every 30 minutes and on `online`; `useShasOfPo` reads IndexedDB only), `src/shas/pdfRenderer.ts` (pdf.js loaded on first use, `useWasm: false`, standard fonts from `/pdfjs/standard_fonts/`), `src/screens/ShasViewerDialog.tsx` (S10; the Android back gesture closes it), LIHAT SHAS and its reason under it in the Home info strip, `apiFetchBlob` with an `accept` type. pdf.js 6 has no `isEvalSupported` any more (it evaluates no code). The pdf.js worker is bundled as `.js` and the standard fonts are written to the build by the Vite plugin `pdfjsAssets`; both are precached (doc 03 §4.1). Playwright projects: `pwa` now runs `pwa*.spec.ts`. Tests: `shasChecker.test.ts` (8), `ShasViewerDialog.test.tsx` (9: the button states of doc 05 §8.1 and the viewer), `repo.test.ts` expects Dexie version 5, `e2e/shas.spec.ts` (3) and `e2e/pwa-shas.spec.ts` (1) with a generated two-page PDF seeded into the e2e store (`e2e/shas.ts`). Two findings of the full `pnpm --filter web e2e` run (1 Dec 2026): (1) LIHAT SHAS as a cell of its own made the info strip one row taller at 915 × 412, so ALL DEFECT covered a photo button; it now shares the cell of PO PARTIAL (doc 05 §8.1). (2) `getByRole('button', { name: 'REWORK' })` also matched Home's "Ubah INSPECTION REWORK QTY", so a click right after INSPECTION could hit Home before the Defect screen showed; the background SHAS download made that window wider. Every REWORK / B-GRADE locator in `e2e/` is now `exact`. Result: 95 passed, 1 failed: `photos.spec.ts` "PSI lv.1 has no photo control and no camera (AC-10.6)" expects no button in ALL DEFECT, but ALL DEFECT has had an edit button since commit 27e3456 (Edit finding quantity in All Defect); it fails the same way without the T12.4 changes and is left to that feature's owner.

### T12.5 Admin app
A8 SHAS (doc 05 §20.7): summary, IMPOR MAPPING (3-step flow), UPLOAD PDF (several files, 10 per request), the documents table with LIHAT, GANTI PDF, HAPUS, Cari PO.
- [x] Playwright: an admin (not Super Admin) imports a small mapping, uploads two PDFs, one replaced; a tablet `GET /pos/{po}/shas` then returns the new SHA-256; HAPUS of a used document is not offered, of an unused one deletes it; each step is in the audit log.

As built: `apps/admin/src/screens/Shas.tsx` (route `/admin/shas`, menu item SHAS after Defect & area map): the summary, the note on the 30 minutes, search and the filter "Hanya yang belum ada PDF", the documents table (LIHAT opens `/v1/admin/shas/{id}/file` in a new tab; GANTI PDF / UPLOAD PDF send one file for that Service Identifier; HAPUS only at 0 POs, through a confirmation), Cari PO, the 3-step mapping import with its own report (the counts of `ShasImportReport`, including Tanpa SHAS) and a confirmation naming the POs removed from the mapping, and UPLOAD PDF (several files, matched in the browser as the API matches, files over 20 MB or without a match not sent, 10 per request, the result per file). Endpoints and types in `src/api/`. Tests: `src/screens/shas.test.tsx` (8), `e2e/shas.spec.ts` (1: import with TIDAK ADA DI SHAS, upload of two PDFs, replacement read by a tablet, delete of an unused document, the audit rows). Admin Vitest 68, admin Playwright 42 passed.

### T12.6 Regression and release
- [x] `pnpm test`, `pnpm e2e`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (1 Dec 2026): unit tests deploy 29 (1 skip), shared 246, admin 68, API 1,056 (40 conditional skips), web 462; Playwright tablet 95 passed and 1 failed, admin 42 passed. The failure is `photos.spec.ts` AC-10.6, which expects no button in ALL DEFECT for PSI lv.1; ALL DEFECT has had an edit button since commit 27e3456, it fails the same without Phase 12, and the decision (test or feature) is left to that feature's owner before the release.
- [x] `pnpm release` from the clean commit `778dcad`: `release/m100-2026.12.01-778dcad.tar.gz` (13.4 MB, SHA-256 `f04812c3c7aca26c67df618a32135707bb6a0542f346203c3b498a3baa281ce5`, written to `.sha256` beside it) with migrations 0001–0013, `Mapping_PO_SHAS.csv`, `phase12-release-preparation.md` (now copied by `deploy/build-release.mjs`), the pdf.js worker and standard fonts, Linux argon2 only, LF scripts, no `.env` or secrets.
- [x] Operator runbook `phase12-release-preparation.md` written (Bahasa Indonesia). It names the commits after production release `2026.11.30-77ba58c` that the same package carries (migrations 0011 and 0012 among them).
- [ ] On the server (operator), per the runbook: `upgrade.sh` (migration 0013), then in the admin app A8 the import of `Mapping_PO_SHAS.csv` (dry run, then apply) and the upload of the 143 PDFs; acceptance on the test tablet (LIHAT SHAS online, then offline).

## Phase 13 — PSI lv.2: one defect per inspection (ADR-029) · Planned 1 Dec 2026

A change request of 1 Dec 2026 (ADR-029). Tablet only: no migration, no API change. Spec: ADR-029; PRD v0.14 (FR-06.6, FR-07.3, FR-08, AC-06.3, AC-06.4), doc 03 v0.10 (§4.2), doc 05 v0.10 (§8.1, §11.2, §11.4, §15, U27).

### T13.1 Docs
- [x] ADR-029, PRD v0.14, doc 03 v0.10, doc 05 v0.10, `CLAUDE.md`.

### T13.2 Counting engine (`packages/shared`)
- [x] Vitest: in `TAPPED` a defect tap ends the inspection (one event, the pair in Qty Inspection, `active` null); UNDO reopens it without the defect; a second UNDO cancels the start; a second defect in an inspection that already holds one is refused; a session stored before ADR-029 (several defects, END) replays to the same state; `ENTERED` is unchanged; `setFindingQty` in `TAPPED` adds pairs up to the maximum and is refused while an inspection is active.

### T13.3 Tablet
- [x] Vitest: the Defect screen of PSI lv.2 ends the inspection on the defect tap (also after the soiling modal), shows "Inspeksi selesai. 1 defect tercatat", the hint "Pilih 1 defect; inspeksi selesai otomatis."; UNDO reopens; PSI lv.1 unchanged. The QTY DEFECT number pad of PSI lv.2 stops at the maximum.
- [x] Playwright: the PSI lv.2 scenarios that recorded several defects per inspection record one per inspection; one scenario checks tap → ended → UNDO → reopened.

As built: `DEFECT{end: true}` from `recordDefect` in `TAPPED`; the reducer keeps the ended inspection as `ended` with `undo: 'DEFECT_END'` only until another event changes UNDO (a correction of that finding also clears it); `setFindingQty(state, seq, qty, po)` adds `START` / `DEFECT` / `END` per unit in `TAPPED` and `findingQtyMax` caps the QTY DEFECT number pad. The Defect screen keeps the area path when the defect tap ends the pair, so after UNDO the PSI picks again at once. The engine tests reproduce the ADR-021 tables with sessions stored as before ADR-029 (the test tablet's `legacy` mode) and test the new commands separately (8 new cases, 254 in all). Home tests seed PSI lv.2 sessions as an older app version stored them; general Defect-screen and repeated-tap tests run as PSI lv.1. Playwright: `defect.spec.ts` covers tap → ended → UNDO → reopened → reload and a PSI lv.1 scenario; `submission.spec.ts` (`inspect` makes one pair per defect for PSI lv.2: the five-photo PO now has 13 pairs, the seven-photo PO 9), `submit`, `export`, `layout` (QTY DEFECT +1 is a second B-GRADE pair, deleted one by one), `photos` and `pwa` follow.

### T13.4 Regression
- [x] `pnpm test`, `pnpm e2e`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (1 Dec 2026): deploy 29 (1 skip), shared 254, admin 68, API 1,056 (40 conditional skips; `sweep-photos.db.spec.ts` failed once in the full run on a Windows temp file and passed 3 of 3 alone, no API code changed), web 464; Playwright tablet 96 passed and 1 failed, admin 42 passed. The failure is the known `photos.spec.ts` AC-10.6 (ALL DEFECT edit button since commit 27e3456, see T12.6), unchanged by Phase 13.
- [x] `pnpm release` from the clean commit `7bbcf8d` (2 Dec 2026): `release/m100-2026.12.02-7bbcf8d.tar.gz` (13.4 MB, SHA-256 `24a20bbc3a6303daf25263a9a09e7e01542d7891e407d6302432541ff7b62006`, `.sha256` beside it) with Phase 12 and 13, migrations 0001–0013, `Mapping_PO_SHAS.csv` and `phase12-release-preparation.md` (now Phase 12 + 13); Linux argon2 only, LF scripts, no `.env` or secrets. It replaces `2026.12.01-778dcad`.

### T13.5 Unknown defect and the bundled catalogue (fix of 2 Dec 2026)
After the Phase 12 + 13 upgrade every tablet drew a blank screen: Home threw `Unknown defect 340.03` (the error boundary of branch fix/error-boundary showed it). The bundled mapping held only D001-D098 and the cached master data no longer listed 340.03.
- [x] `allDefects` and the exports show a defect the mapping does not know by its id and without category instead of throwing (shared and web tests).
- [x] `bundledMapping()`: the adidas catalogue (`reference/mapping/catalogue.json`, `pnpm catalogue:bundle`) as the live lists, the archived map for lookups; `mappingOf` falls back to it for area, sub-area, CTQ, defect and soiling area (`mapping.test.ts` of shared and web: 340.03 is named although the document dropped it, and what is offered still comes from the document). `catalogue-bundle.spec.ts` keeps the JSON equal to the importer's output from the workbook.
- [ ] Open: why the master data the tablets cached did not list 340.03 (inactive or archived on the server?): check `defects`, `active`, `archived_at` of 340.03 and 340.01 on the server.
