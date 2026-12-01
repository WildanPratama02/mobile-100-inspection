# Mobile 100% Inspection — Decision Log (ADRs)

Each entry records one decision: the situation, what was decided, and what it costs. Statuses: **Accepted** (decided by the product owner), **Proposed** (recommended, waiting for confirmation), **Superseded** (replaced by a later ADR, kept for history).

| ADR | Decision | Status | Date |
|---|---|---|---|
| 001 | The existing "100%INLINE IMPACTIVA" spreadsheet is the database | **Superseded by 018** | 15 Oct 2026 |
| 002 | Write DATA_INSPECTION in its existing format, plus a new detail sheet | **Superseded by 018** | 15 Oct 2026 |
| 003 | One Submit PO = one session = one DATA_INSPECTION row | Accepted | 15 Oct 2026 |
| 004 | Backend: NestJS API with the spreadsheet behind a repository layer | Accepted (NestJS and repository layer stay; the spreadsheet part is superseded by 018) | 15 Oct 2026 |
| 005 | Frontend: Progressive Web App (React + Vite) | Accepted | 15–16 Oct 2026 |
| 006 | Login by choosing the PSI's name; no NIK, no password | Accepted | 15 Oct 2026 |
| 007 | No admin role inside the app | **Superseded by 018** | 15 Oct 2026 |
| 008 | Inspection counting rules (Rework / B-Grade / No Defect) | **Superseded by 019** (defect and B-Grade rules stay) | 15 Oct 2026 |
| 009 | Defect identity and the area mapping database | Accepted | 15 Oct 2026 |
| 010 | Product name: Mobile 100% Inspection | Accepted | 15 Oct 2026 |
| 011 | Photos uploaded to Google Drive; links in LINK1–LINK75 | **Superseded by 018** (the photo rule stays) | 16 Oct 2026 |
| 012 | `STATUS PO` and `PIC ADM` are left empty | **Superseded by 018** (the columns no longer exist) | 16 Oct 2026 |
| 013 | `PARTIAL OF QTY PO` is captured when the PO is added | Accepted | 16 Oct 2026 |
| 014 | Per-tablet device key plus a 30-day user token | Accepted | 16 Oct 2026 |
| 015 | API hosted on an existing PWI server; HTTPS required | Accepted (HTTPS method: ADR-016) | 16 Oct 2026 |
| 016 | HTTPS through a domain of our own (`qdms.web.id`, Cloudflare DNS, Let's Encrypt via Caddy) | Accepted | 16 Oct 2026 |
| 017 | Server shape: Caddy + NestJS, no database, the tablet is the durable store | **Superseded by 018** | 16 Oct 2026 |
| 018 | PostgreSQL + object storage (MinIO or another S3-compatible store) replace Google Sheets and Drive | Accepted (photo store: plain folder for release 1; PostgreSQL version amended by 020) | 20 Oct 2026 |
| 019 | Qty Inspection is entered by the PSI; NO DEFECT removed; Qty Defect counts findings; Qty A-Grade = Qty Inspection − Qty Defect | Accepted (revised 28 Oct 2026) | 27–28 Oct 2026 |
| 020 | PostgreSQL 18 as the production version baseline (amends ADR-018 decision 1) | Approved in principle; in effect after its verification requirements pass | 29 Oct 2026 |
| 021 | PSI lv.2 counts Qty Inspection with taps (NO DEFECT, ADR-008 calculation); data per factory and cell; slimmer exports (amends 019; NO DEFECT amended by 023) | Accepted | 29 Oct 2026 |
| 022 | PSI Inspection Report: all-defect list and photos (PSI lv.2), Inspection Rework QTY and Rework and Approved, exports in the template layout (amends 010, 021; photo source amended by 023) | Accepted | 30 Oct 2026 |
| 023 | PSI lv.2 sets the NO DEFECT total with the number pad on the Defect screen; defect photos from the camera or the gallery (amends 021, 022) | Accepted | 10 Nov 2026 |
| 024 | Admins correct a submitted PO as a new revision; the original stays; the PSI sees the correction on the tablet (amends 018 decision 6, BR-07, AC-14.4) | Accepted | 19 Nov 2026 |
| 025 | Production server is Linux (CentOS Stream 10, Nginx, systemd); Windows server and Caddy superseded (amends 015, 016) | Accepted | 26 Nov 2026 |
| 027 | Soiling area of contamination and over-cement findings: master data per sub-area and CTQ, a required choice in a modal on the tablet, one finding per defect and soiling area, photo per defect (amends 026, FR-07) | Accepted | 28 Nov 2026 |
| 026 | adidas CTQ / FTW defect catalogue (10 areas, FTW codes, CTQ classifications, categories), legacy map D### → FTW, area buttons instead of the shoe map, layered delete of master data, Super Admin role (amends 009, FR-07, FR-14) | Accepted | 28 Nov 2026 |
| 029 | PSI lv.2: one defect per inspection; the defect tap ends the inspection, UNDO reopens it; QTY DEFECT in ALL DEFECT adds pairs (amends FR-06, FR-07, FR-08, AC-06.3, ADR-022 decision 8; tablet only) | Accepted | 1 Dec 2026 |
| 028 | SHAS per PO: mapping PO → Service Identifier → PDF kept by admins, PDFs in the photo store, the tablet caches the PDFs of its listed POs and shows them in an in-app viewer from the Home info strip (adds FR-18) | Accepted | 1 Dec 2026 |

---

## ADR-001 — The existing spreadsheet is the database

**Context.** Inspection data already lives in the Google Sheet "100%INLINE IMPACTIVA", which is the backend of a live AppSheet app (`100PERCENTINLINEIMPACTIVA`). `DATA_INSPECTION` held about 2,340 rows on 15 Oct 2026, growing by roughly 32 rows a day from PSI lv.1, PSI lv.2, T1QM 1–3 and AQL 3rd party. Existing reports and the `SUMMARY` sheet read from it. The master data Mobile 100% Inspection needs is in the same file: `USER_LIST`, `ALL_PO_MASTER`, `DB_CELL`, `DEFECT_LIST`.

**Decision.** Mobile 100% Inspection reads its master data from, and writes its results to, this spreadsheet. No separate database in release 1.

**Consequences.**
- Mobile 100% Inspection results appear next to existing data without a migration or new reports.
- Mobile 100% Inspection shares the file with a live app. Every write must follow AppSheet's row format (ADR-002) and must never edit or delete existing rows.
- The file already uses about 4M of Google Sheets' 10M-cell limit, and every DATA_INSPECTION row costs 276 cells. The app writes one row per Submit PO, never one per tap (ADR-003).
- There are no transactions, foreign keys or unique constraints. The backend enforces them (ADR-004).
- Moving to PostgreSQL later is possible through the repository layer in ADR-004, and would be recorded as a new ADR.

## ADR-002 — Existing DATA_INSPECTION format plus a detail sheet

**Context.** `DATA_INSPECTION` stores one inspection session per row: 18 header columns, 25 defect slots of 10 columns each (`DEFECTn`, `DEFECT NAMEn`, `DEFECT CLASSIFICATION n`, `QTY DEFECT n`, three `PHOTO`/`LINK` pairs), then `A-GRADE`, `B-GRADE`, `C-GRADE`, `TOTAL DEFECT`, `RFT`, `DEFECT RATE`, `STATUS PO`, `PIC ADM`: 276 columns. It has no place for the shoe area, sub-area, defect family or inspection type (Rework / B-Grade), all of which Mobile 100% Inspection captures.

**Options considered.** (a) Write only the existing format; area data is lost. (b) Write only new sheets; existing reports don't see Mobile 100% Inspection data. (c) Both.

**Decision.** (c). On Submit PO the backend writes:
1. one row in `DATA_INSPECTION`, in exactly the format AppSheet writes, so existing reports keep working;
2. one row per *area × sub-area × defect × inspection type* in a new sheet `M100_DEFECT_DETAIL`, keyed to the DATA_INSPECTION row by the same `ID`.

**Consequences.**
- Defects are summed by defect name into the 25 slots. A session with more than 25 distinct defects fills slots 1–25 by quantity and keeps the rest only in the detail sheet; the row is flagged (rule defined in doc 02).
- Each written row must include the per-row `LINK` formulas that AppSheet rows carry; the photos themselves are in Google Drive (ADR-011, doc 02 §7).
- The sheets must stay consistent. Amended 16 Oct 2026: a submission is one `values.append` of the row plus one `batchUpdate` (formats, LINK formulas, detail rows, submission log), both safe to retry (doc 02 §8).
- Exact column mapping is specified in [doc 02 (Data Design)](02-data-design.md).

## ADR-003 — One Submit PO = one session = one row

**Context.** Existing PSI rows each represent one inspector, one PO and one check round, with `QTY INSPECTION` between 28 and 925 pairs. The Mobile 100% Inspection prototype counts pairs one tap at a time.

**Decision.** The tablet keeps the running session for each PO in its own storage. When the PSI taps **SUBMIT PO**, the session is sent once, written as one DATA_INSPECTION row plus its detail rows, and the PO's counters on the tablet reset to zero. Inspecting the same PO again later starts a new session and produces a new row, as PSI rows do today.

**Consequences.**
- Taps, Undo and End Inspection never reach the server, so they cost no API quota and work without Wi-Fi.
- Data reaches the spreadsheet only at Submit PO. A tablet lost or reset before Submit PO loses that session.
- Every Submit PO carries a client-generated UUID so a retried request never creates a second row.

## ADR-004 — Backend: NestJS API, spreadsheet behind a repository layer

**Context.** Five stacks were compared (Apps Script, NestJS, Dart Frog, Firebase + sync, NestJS + PostgreSQL; see the "M100 Backend Options" artifact). The QIP Digital Team already builds QUDERA, Quality E2E and QCS on NestJS.

**Decision.** A NestJS API sits between the tablets and Google. It authenticates to Sheets and Drive with a service account. All spreadsheet access goes through repository interfaces, so storage can later move to PostgreSQL/Prisma without changing the API or the app.

**Consequences.**
- Google credentials never reach the tablets. Each tablet gets its own token from the API.
- The service account is one Sheets API user: 60 requests per minute (300 per project). Each Submit PO is two write requests (an append, then one `spreadsheets.batchUpdate`; amended 16 Oct 2026, ADR-002, doc 02 §8), and writes to DATA_INSPECTION go through a single-writer queue.
- A service account has no Drive storage of its own, so photo uploads use a separate OAuth user credential (ADR-011, doc 02 §7).
- Master data (users, cells, defects, PO index) is cached by the API and refreshed on a timer; tablets never read `ALL_PO_MASTER` directly.
- Hosting: decided 16 Oct 2026, an existing PWI server (ADR-015); shape in ADR-017.

## ADR-005 — Frontend: Progressive Web App

**Context.** The app runs on shop-floor devices in landscape, input is tap-only, and Wi-Fi may be weak. The team's web stack is React-based (Next.js, Zustand, Dexie in QUDERA).

**Decision.** Mobile 100% Inspection is an installable PWA. Framework confirmed by the product owner on 16 Oct 2026; the libraries are the proposal for doc 03: **React + TypeScript + Vite** with `vite-plugin-pwa` (Workbox) for the service worker, **Zustand** for state, **Dexie** (IndexedDB) for sessions and the outbox, and a camera file input for photos.

**Consequences.**
- One codebase, installed from a URL; updates ship without an app store.
- Sessions survive a reload or app restart because they live in IndexedDB, not memory.
- Camera access uses the browser's file input with `capture`, which opens the device camera on Android tablets.
- iOS limits PWA storage and background sync; release 1 targets Android tablets with Chrome. The device model is an open item.
- Why Vite over Next.js: the app is a static, offline-first client with no server rendering, so Next.js adds weight without benefit. Confirmed: React + Vite (16 Oct 2026).

## ADR-006 — Login by name, no NIK, no password

**Context.** `USER_LIST` has `ID`, `USERNAME` and `TYPE INSPECTION` only. There is no NIK column and no password.

**Decision.** At login the PSI picks their name from the users whose `TYPE INSPECTION` is `PSI lv.1` or `PSI lv.2`, then picks Factory and Cell from `DB_CELL`. Duplicate names with the same type are shown once.

**Consequences.**
- No new user data is needed and nothing is typed.
- **Known risk:** anyone holding a tablet can log in as any PSI. Results carry the chosen name, not a verified identity. Acceptable for release 1 by product-owner decision; options for later are a PIN per user or device-to-user assignment.
- `USER_LIST` contains the same name under different types (for example a name listed as both `CFA` and `PSI lv.1`). Only the PSI types are offered, so each name appears once with its PSI level.

## ADR-007 — No admin role inside the app

**Decision.** Release 1 has two roles, PSI lv.1 and PSI lv.2. Administration (users, cells, defect list, POs, correcting submitted data) is done directly in the spreadsheet by whoever maintains it today.

**Consequences.**
- There are no admin screens, user management or edit/delete of submitted rows in the app.
- A wrong submission is corrected in the spreadsheet, in both `DATA_INSPECTION` and `M100_DEFECT_DETAIL`.

## ADR-008 — Inspection counting rules

**Status: Superseded by ADR-019** (27 Oct 2026): Qty Inspection is entered by the PSI and NO DEFECT is removed; the two defect rows below still apply. Kept for history and for submissions marked `counting_rule = 'ADR-008'`. **Its calculation is used again for PSI lv.2 by ADR-021** (29 Oct 2026), with a pair counted at END INSPECTION and an upper limit.

**Decision.** Confirmed by the product owner on 15 Oct 2026:

| Event | Qty Inspection | Qty A-Grade | Qty Defect | Qty B-Grade |
|---|---|---|---|---|
| Tap REWORK (start) | +1 | | | |
| Tap B-GRADE (start) | +1 | | | |
| Tap NO DEFECT | +1 | +1 | | |
| Each defect tapped during a Rework inspection | | | +1 | |
| Each defect tapped during a B-Grade inspection | | | +1 | +1 |

Defect Rate = Qty Defect ÷ Qty Inspection. Pass Rate (RFT) = Qty A-Grade ÷ Qty Inspection.

**Consequences.**
- B-Grade is counted **per defect finding**, so one B-Grade pair with two defects adds 2 to Qty B-Grade. Qty A-Grade + Qty B-Grade can therefore exceed Qty Inspection.
- Existing PSI rows in DATA_INSPECTION were entered with A-Grade = Qty Inspection − Total Defect. Mobile 100% Inspection rows count A-Grade directly. The formulas for RFT and Defect Rate are the same, but reports mixing both sources should label the source (the detail sheet and `INSPECTION BY` value make this possible; defined in doc 02).

## ADR-009 — Defect identity and the area mapping database

**Context.** `DEFECT_LIST` holds 98 defects, row for row the same as the mapping database built by the QIP team. Its `CTQ DEFECT CODE` is not unique (52.2 is used three times; X-RAY is `0,01`). One name appears twice: "POOR TOUCH UP/PAINTING, MARKING LINE" (D049 upper, D071 bottom). DATA_INSPECTION stores defects by name only.

**Decision.**
- Mobile 100% Inspection identifies defects by `DEFECT_ID` D001–D098 from the mapping database (`Footwear_Defect_Mapping_Database_v2.xlsx`), whose order matches `DEFECT_LIST`.
- `DATA_INSPECTION` receives the defect name and classification, as today. `M100_DEFECT_DETAIL` also stores `DEFECT_ID`, so D049 and D071 stay distinguishable.
- The mapping is loaded into a new sheet `M100_AREA_MAP` so it can be maintained in the spreadsheet (ADR-007).
- Mapping corrections already applied in v2: Medial Quarter mirrors Lateral Quarter (35 rows added, confirmed); `MAP-098-01` (X-RAY under Inside) moved from sub-area SA12X to SA08L. Heel Counter / Back Tab keeps its 3 defects as in the database (confirmed).

**Consequences.**
- If `DEFECT_LIST` changes order or gains rows, `M100_AREA_MAP` must be updated in the same edit. Doc 02 defines the validation the API runs at startup.

**Amended by ADR-026 (28 Nov 2026).** D001–D098 identify the old catalogue only, which is archived and linked to the adidas FTW catalogue through `legacy_defect_map`. New defects are identified by their FTW code (`100.01`); areas by their area code (`100` … `1400`).

## ADR-010 — Product name: Mobile 100% Inspection

**Decision.** The product is named **Mobile 100% Inspection**, replacing the working name "Mobile PQI for CFA" (product owner, 15 Oct 2026).

**Consequences.**
- On screen the name is set as "MOBILE 100% INSPECTION" (login screen, PDF export header).
- Code identifier: `M100`. The design system's component namespace is `window.M100`, its CSS classes use the `m100-` prefix.
- New spreadsheet sheets use the same prefix: `M100_DEFECT_DETAIL` and `M100_AREA_MAP` (they were planned as `PQI_…`; nothing had been created yet).
- Export file names follow `M100_<PO>_<YYYYMMDD>.pdf` / `.xlsx`.
- Earlier artifacts keep their links; their titles and texts were updated to the new name.

## ADR-011 — Photos go to Google Drive; links in LINK1–LINK75

**Context.** OQ-01. Each of the 25 defect slots in `DATA_INSPECTION` has three photo pairs, so the row has 75 `LINK` columns (`LINK1` … `LINK75`).

**Decision** (product owner, 16 Oct 2026). Mobile 100% Inspection photos are uploaded to Google Drive, and each photo's link appears in the `LINK` column of the slot its defect occupies: photo *k* (1–3) of the defect in slot *n* (1–25) goes to `PHOTO(3(n−1)+k)` / `LINK(3(n−1)+k)`. Columns of photos that don't exist stay empty.

**Mechanism** (proposed after the sheet analysis, doc 02 §7; accepted by the product owner on 16 Oct 2026). Every existing row carries the same AppSheet formula in all 75 LINK cells, and AppSheet only keeps adding it to new rows while the column is consistent. So Mobile 100% Inspection does not write a bare URL into LINK. It uploads the photo into AppSheet's own Drive folder `DATA_INSPECTION_Images` as `<ID>.PHOTO<k>.<HHmmss>.jpg`, writes that path into `PHOTOk`, and writes the same LINK formula as every other row, which turns the path into the link. Alternative if a `drive.google.com` link is required: change the LINK formula in all ~178,000 existing cells to pass full URLs through, a one-time edit of live data.

**Photo rule** (product owner, 16 Oct 2026). PSI lv.2 attaches exactly one photo to each Top 5 defect; it goes to the first photo pair of the defect's slot. PSI lv.1 attaches no photos. So a Mobile 100% Inspection row fills at most `PHOTO1`, `PHOTO4`, `PHOTO7`, `PHOTO10`, `PHOTO13` (plus the first pair of a later slot for a photographed defect that dropped out of the Top 5), and a PSI lv.1 row fills none.

**Consequences.**
- AppSheet shows Mobile 100% Inspection photos, and `SUMMARY` gets the links as before.
- The spreadsheet's owner is a personal Google account, so there is no Shared Drive or domain-wide delegation, and a service account can't own files in that Drive. Photos are uploaded with the OAuth credentials of the sheet owner, `fnd.ahmad12@gmail.com` (decided 16 Oct 2026; doc 02 §7). Its refresh token is a server secret. Sheets access stays with the service account.
- Photos are uploaded before the row is written. File names derive from the submission, so a retry finds files already uploaded and never duplicates them.
- A defect beyond slot 25 (detail sheet only) is moved ahead so that no photographed defect overflows (doc 02 §6.3).
- ADR-002 amended: Mobile 100% Inspection rows carry the LINK formulas like AppSheet rows; the submission takes two Sheets requests instead of one (doc 02 §8).

## ADR-012 — `STATUS PO` and `PIC ADM` are left empty

**Decision** (product owner, 16 Oct 2026). Mobile 100% Inspection writes nothing into `STATUS PO` and `PIC ADM`. They stay empty for whoever fills them today, in the spreadsheet or AppSheet.

**Consequences.**
- The app never reads or shows these columns.
- Also decided on 16 Oct 2026: `INSPECTION BY`, `CFA NAME`, `HISTORYCAL PO` and `C-GRADE` stay empty and `CATEGORY` is always `SHOES` (doc 02 §5). `PARTIAL OF QTY PO`: ADR-013.

## ADR-013 — `PARTIAL OF QTY PO` is captured when the PO is added

**Context.** OQ-02. In existing rows `PARTIAL OF QTY PO` is free text typed in AppSheet, empty in 412 of 600 PSI rows and otherwise written in many styles (`1`, `1200`, `P1 1200`, `1.200 off 10.002`, `Partial 2 1.200 of 6.800`). The meaning is consistent: which partial delivery of the PO (P1, P2…), how many pairs, out of the order quantity.

**Decision** (product owner, 16 Oct 2026). The Add PO dialog gets a **PO PARTIAL** checkbox. When ticked, the PSI enters the partial for that PO, and every Submit PO for the PO writes it to `PARTIAL OF QTY PO`; unticked leaves the column empty.

**Implementation** (accepted 16 Oct 2026, doc 02 §12 Q7). Two structured inputs instead of free text, to keep the app keyboard-free: the partial number with − / + (P1, P2, …) and the partial quantity with an in-app number pad (1 to Qty Order). The API writes them as `P<n> <qty> OF <QTY ORDER>` with Indonesian number format (`P1 1.200 OF 10.002`), and also stores the two numbers in `M100_SUBMISSION`.

**Consequences.**
- FR-03 gains steps 4–6 and AC-03.6 / AC-03.7; NFR-02 allows the in-app number pad.
- The design system needs two more components: a checkbox row and a number pad (doc 06 follow-up).
- The value belongs to the PO entry on the tablet and can be changed with UBAH PARTIAL before any Submit PO.

## ADR-014 — Per-tablet device key plus a 30-day user token

**Context.** Login is by name only (ADR-006), so the login itself proves nothing. If the API were reachable without any other check, anyone who learned its URL could submit inspection data under any PSI's name.

**Decision** (product owner, 16 Oct 2026; details in doc 04 §2).
- Every tablet gets its own device key when the app is installed, sent as `X-Device-Key` on every call. Keys are kept on the API side as a list that can be revoked one by one.
- `POST /auth/login` returns a JWT that lives 30 days and is refreshed automatically when fewer than 7 days remain, so a PSI stays logged in until LOGOUT (AC-01.3).

**Consequences.**
- A lost or retired tablet is cut off by revoking its key; no PSI needs a new login elsewhere.
- Installing a tablet needs one extra step: entering or scanning its key (procedure in doc 03).
- Name-only login remains a known risk *between* PSI on registered tablets (ADR-006); the device key limits it to the factory's own devices.
- Also fixed on 16 Oct 2026: `POST /submissions` answers `202` after 20 s and finishes in the background; 60 requests per minute per tablet (doc 04 §4.4, §7).

## ADR-015 — API hosted on an existing PWI server; HTTPS required

**Context.** OQ-03. PWI has a server the tablets can reach over the factory Wi-Fi. It has no HTTPS today.

**Decision** (product owner, 16 Oct 2026). The NestJS API, and the PWA's static files, run on that PWI server, not on Cloud Run.

**Consequences.**
- **HTTPS is mandatory before the pilot.** Browsers only run service workers in a secure context (HTTPS, or `localhost` during development). Without a service worker the app can't be installed as a PWA and can't open or work offline (NFR-04, ADR-005). Serving the app over plain HTTP from the factory network would also send the device key and tokens (ADR-014) in clear text. How the server gets a certificate trusted by the tablets is open; options in doc 03.
- The server must reach `sheets.googleapis.com`, `www.googleapis.com` (Drive) and `oauth2.googleapis.com` over the internet; the tablets only ever talk to the PWI server.
- Running, backing up and patching the server, and keeping the secrets (service account, Drive OAuth token, device keys) on it, is PWI IT's responsibility; doc 03 lists what is needed.
- Development is unaffected: `http://localhost` counts as secure, so Phase 0–2 can start now.

## ADR-016 — HTTPS through a domain of our own

**Status: Accepted** (product owner, 16 Oct 2026): option 1 below, with the domain `qdms.web.id` that the product owner owns, DNS on Cloudflare, app at `https://m100.qdms.web.id`. The sub-domain name is confirmed before the pilot. Setup: doc 03 §7.2.1.

**Context.** ADR-015 requires HTTPS. On 16 Oct 2026 the product owner reported that PWI has no domain of its own and that the PWI server can reach the internet (Google APIs). Browsers will only run the service worker over HTTPS with a certificate the tablet trusts. Options and their costs are in doc 03 §7.2.

**Options considered.**
1. **Chosen: a domain of our own** (any `.id` or `.com`, in the company's name, roughly Rp 200–300 thousand a year) with a DNS provider that has an API. `m100.<domain>` points to the server's LAN IP and Caddy obtains a free Let's Encrypt certificate with the DNS challenge and renews it by itself. No setup on the tablets.
2. **Fallback: internal certificate authority.** Caddy or `step-ca` issues the certificate; its root certificate is installed once on every tablet; the app is opened by a fixed IP. Free and independent of the internet, but manual per tablet.
3. Not suitable: Cloudflare Tunnel (also needs a domain), the Chrome insecure-origin flag (test only).

**Consequences.**
- The address chosen is the app's *origin*. Changing the host name, or the IP in the fallback, gives tablets an empty local database and loses unsent sessions. It is decided once, before the pilot.
- The application code does not depend on the option; only the Caddyfile and the one-time setup differ.
- Option 1 adds the yearly domain renewal (a lapse stops the name and the certificate renewal) and a Cloudflare API token to the secrets; option 2 would have added a CA private key and a step per tablet.
- Moving the name servers of `qdms.web.id` to Cloudflare moves all of its DNS; anything already using the domain must be recreated first (doc 03 §7.2.1).

## ADR-017 — Server shape: Caddy and NestJS, no database

**Status: Proposed** (design in doc 03; reversible).

**Decision.** On the PWI server (Windows, operated by the QIP Digital Team; answers of 16 Oct 2026) run two processes as Windows services wrapped with WinSW, installed by PowerShell scripts: **Caddy** (HTTPS, static files of the PWA, forwarding `/v1/*`) and the **NestJS API**. The API has no database: its only durable local state is `secrets/` (including the hashed device keys). Its job queue is in memory. The **tablet is the durable store** of a sealed session until the API confirms it, and every write to Google is idempotent, so a lost queue (restart, upgrade) is repaired by the tablet resending.

**Consequences.**
- Fewer parts for PWI IT to run and back up; nothing to migrate.
- A restart during a write is safe but visible: the tablet polls, gets `404`, resends (doc 04 §5, added in v1.1).
- One server, no standby: during an outage submissions wait on the tablets (doc 03 R10).
- Docker is not used on the reference server (Windows); Docker Compose remains possible elsewhere (doc 03 §7.3, T2). Design target: 50 tablets (more than 30 are planned).
- A real database becomes necessary only if a read endpoint (OQ-08) or history needs it; the repository layer (ADR-004) allows it later.

---

## ADR-018 — PostgreSQL and an object store replace Google Sheets and Drive

**Status: Accepted** by the product owner on 20 Oct 2026 (photo store decided on 20 Oct 2026: a plain folder for release 1, see below). Supersedes ADR-001, ADR-002, ADR-007, ADR-011, ADR-012 and ADR-017, and the "spreadsheet" part of ADR-004.

**Situation.** The design wrote into the live "100%INLINE IMPACTIVA" spreadsheet through a Google service account and the owner's Drive OAuth. Setting up the Google Cloud project proved hard for the team (consent screen, scopes, token lifetime), the design needed a long write pipeline to fit the Sheets API (append, verify, batch, 429 back-off, single-writer queue, 202 and polling), and the team is more familiar with PostgreSQL and NestJS.

**Decision.**
1. **PostgreSQL 16** is the system of record. A submission is one transaction: one `submissions` row, its `submission_findings` rows and its `submission_photos` rows (doc 02 v2.0).
2. **Photos** are stored by an object store behind a `PhotoStore` interface that speaks the S3 API (MinIO as requested, or any S3-compatible store), with a plain-folder implementation as fallback (doc 03 §5.2).
3. The product is **separate from the old spreadsheet and AppSheet** (answer of 20 Oct 2026: "pisah total"). Mobile 100% Inspection no longer writes to `DATA_INSPECTION`, no longer needs the 276-column layout, the LINK formulas, the 25 slots or `M100_*` sheets, and uses no Google API at all.
4. **Master data** (PSI users, factories and cells, POs, defects, area map) is **imported once** from the existing sheets (exported as CSV/XLSX), then maintained through a small **admin web app** (answer of 20 Oct 2026). There is now an admin role; PSI keep name-only login (ADR-006).
5. The API answers a submission **synchronously** (`201` or `200`); the in-memory queue, `202` and `GET /submissions/{uuid}` disappear. Idempotency is the primary key (the tablet's UUID) plus a payload hash.
6. Submissions are immutable once written. Nothing is edited, deleted or voided through the app (owner decision 20 Oct 2026: the admin app covers master data, a read-only DataTable of inspections, admins and the audit log; tablets are registered with server commands). Replaces BR-07's "append only to sheets".
   **Amended 19 Nov 2026 (ADR-024):** admins correct a submission by adding a revision; the original rows stay unchanged and nothing is deleted or voided.
7. Results are read from PostgreSQL: the admin app (list, detail, photos, CSV export) and read-only database views for reporting tools.

**Consequences.**
- Much simpler write path and no external quota, consent or token to maintain. The Google Cloud tasks, the Drive consent trap, the 10M-cell limit and the AppSheet LINK formula constraints (doc 02 v1.0 D3) vanish.
- New things to run and back up on the Windows server: PostgreSQL (service), the photo store, nightly backups of both (doc 03 §7.6). The server is no longer stateless; losing its disks loses submissions that tablets already deleted (photos after 7 days), so backups and a restore test are mandatory.
- Leader Quality and anyone who read `DATA_INSPECTION` for Mobile 100% Inspection data lose that path. A reporting route must be agreed (PRD OQ-13). Historical AppSheet data stays where it is and is not migrated.
- New work: an admin web app and master-data import (PRD FR-14, doc 05 §20, plan Phase 2b).
- **Decision on the photo store (20 Oct 2026): a plain folder (`DiskPhotoStore`) for release 1.** The S3 implementation stays behind `PhotoStore` for a later move. Reporting (OQ-13): release 1 reads results through the admin app and CSV; the owner plans a separate central dashboard later, which will use the read-only views and role `m100_report`.
- **MinIO caveat (verified 20 Oct 2026).** MinIO Community Edition's repository was archived in 2026, community binaries and Docker images stopped in October 2025, and only source builds remain ([summary](https://glukhov.org/data-infrastructure/object-storage/minio-dead/)). It still works if built from source or if an existing binary is used, but it will not receive community updates or security fixes. Because the design uses only the S3 API behind `PhotoStore`, the product can be swapped later (for example SeaweedFS or Garage, whose Windows support must be checked) or replaced by a plain folder. At the expected volume (about 1,500 photos a month, roughly 2–3 GB a year) a plain folder on a backed-up disk is sufficient; the object store is a convenience, not a need. **Open decision:** which store to run in release 1.

## ADR-019 — Qty Inspection is entered by the PSI

**Status: Accepted** by the product owner on 27 Oct 2026, **revised 28 Oct 2026**, **amended by ADR-021 on 29 Oct 2026**: it now applies to **PSI lv.1 only**; PSI lv.2 counts Qty Inspection with taps again (ADR-021). The 28 Oct revision: Qty Defect counts defect findings, not defective pairs, and Qty A-Grade = Qty Inspection − Qty Defect. The pair-based calculation of the 27 Oct version (Qty A-Grade = Qty Inspection − REWORK pairs − B-GRADE pairs) is superseded and was never built. Supersedes ADR-008; its defect and B-Grade rules are carried over unchanged.

**Situation.** Under ADR-008, Qty Inspection is counted one tap per pair: every pair needs a REWORK, B-GRADE or NO DEFECT tap, so each pair that passes costs one NO DEFECT tap and the results are only right if every pair is tapped. The product owner asked to replace the automatic count with a QTY INSPECTION that the PSI enters, and to calculate every result (Qty A-Grade, Defect Rate, Pass Rate) from that number and the defect findings.

**Decision.**
1. **Entry.** The PSI enters QTY INSPECTION on Home: tapping the QTY INSPECTION row of the results box opens the app's own number pad (as for the partial quantity, ADR-013). It can be changed at any time until SUBMIT PO. It belongs to the session: after SUBMIT PO the next session starts with it empty.
2. **NO DEFECT is removed** from every new session. REWORK and B-GRADE stay: each starts the inspection of one pair with a defect and sets the type of its findings. END INSPECTION and UNDO stay (UNDO loses its NO DEFECT case).
3. **Counting** (replaces the ADR-008 table). **Qty Defect counts individual defect findings, not defective pairs**: one pair with three REWORK findings adds 3 to Qty Defect, not 1.

| Figure | Rule |
|---|---|
| Qty Inspection | Entered by the PSI |
| Qty Defect | REWORK findings + B-GRADE findings (+1 per defect tapped) |
| Qty B-Grade | B-GRADE findings (+1 per defect tapped in a B-GRADE inspection, as in ADR-008) |
| Qty A-Grade | Qty Inspection − Qty Defect |
| REWORK pairs, B-GRADE pairs | +1 per REWORK or B-GRADE inspection started. Recorded and submitted (`counts`), used to check that every finding's type was started and shown in the admin detail; **not used in any formula** |

Defect Rate = Qty Defect ÷ Qty Inspection. Pass Rate (RFT) = Qty A-Grade ÷ Qty Inspection.

4. **Metric definition.** Pass Rate (RFT) in this product is a **findings-based operational metric**: (Qty Inspection − Qty Defect) ÷ Qty Inspection. It is not a pair-based first-time yield: a pair with three findings lowers Qty A-Grade by 3, and a pair with no finding is not counted on its own. Defect Rate + Pass Rate = 100% for every valid session.
5. **Limits (valid Qty Inspection).** A whole number, at least 1, **at least Qty Defect** (so Qty A-Grade is never negative), and at most the PO's partial quantity when PO PARTIAL is set, otherwise its Qty Order. When Qty Defect is larger than that maximum, no value is valid (the PSI must correct the findings or the partial). SUBMIT PO is refused on the tablet while Qty Inspection is empty or not valid, and the API checks the same rules on its own, without trusting the tablet.
6. **No deadlock.** Recording a finding is always allowed, even when it makes the entered Qty Inspection invalid. The app never discards a finding and never raises Qty Inspection by itself; it marks Qty Inspection as invalid and the PSI corrects Qty Inspection or the findings (UNDO) before SUBMIT PO. Changing Qty Inspection never consumes or changes the UNDO history of the findings.
7. **Display while Qty Inspection is empty or invalid.** Qty Inspection shows "—" only while empty (otherwise the entered value); Qty Defect and Qty B-Grade show the recorded counts; Qty A-Grade shows `0`; Defect Rate and Pass Rate show `0,0%`. These are presentation fallbacks only: they are never calculated totals and never submitted.
8. **Existing data.** Submissions written under ADR-008 stay as they are (BR-07), are marked `counting_rule = 'ADR-008'` and keep the ADR-008 calculation; they are never recalculated with ADR-019. New ones are marked `'ADR-019'`. A session sealed by an older app version before the update keeps its ADR-008 counts (`noDefect`) and is still accepted and calculated with ADR-008, because a sealed payload never changes (doc 04 §4.3).
9. **Open sessions with NO DEFECT taps.** The tablet persists every tap as an event and rebuilds each open session by replaying its events (doc 03 §4.2), so a session open during the update may hold `NO_DEFECT` events. Compatibility strategy: the replay ignores them (they change no figure and no UNDO state); the PSI enters Qty Inspection before SUBMIT PO like in any other session. Nothing is migrated on the tablet.

**Consequences.**
- One number replaces one tap per passed pair. The results now depend on the PSI entering the right number; the tablet and the API can check only the limits above.
- Qty A-Grade + Qty B-Grade ≤ Qty Inspection, and Defect Rate + Pass Rate = 100%, for ADR-019 rows. This equals the convention of the old AppSheet rows (A-Grade = Qty Inspection − Total Defect) and differs from ADR-008 rows, where A-Grade was the NO DEFECT taps.
- Reports that mix rows must read `counting_rule`: in ADR-008 rows `qty_no_defect` is the tapped A-Grade count; in ADR-019 rows it is empty and `qty_a_grade` is derived from Qty Defect.
- Work: a database migration (`counting_rule`, `qty_no_defect` nullable, checks per rule), the API's `counts.qtyInspection` and validation, the shared counting engine, Home, the Defect screen, UNDO, exports and the admin detail (doc 08 Phase 5).

## ADR-020 — PostgreSQL 18 as the production version baseline

**Status: Approved in principle** by the product owner on 29 Oct 2026. Not yet in effect: it takes effect when every requirement below has executed evidence in `phase5-integration-review.md`. Amends ADR-018 decision 1 ("PostgreSQL 16"); everything else in ADR-018 stays.

**Situation.** ADR-018, doc 03 and the deployment scripts name PostgreSQL 16, but the M100 server was installed on PostgreSQL 18.1 (service `postgresql-x64-18`, port 5432) and its nightly backups are made with the PostgreSQL 18 tools. Evidence of 28–29 Oct 2026 (disposable clusters, `phase5-release-preparation.md` §1): the full API suite passes on both 16.15 and 18.1 (754 tests, 715 passed, 0 failed, 39 conditional skips); `pg_dump` 16 refuses an 18 server; `pg_restore` 16 cannot read an 18 archive ("unsupported version (1.16)"); an 18 dump fails to load into 16 (`SET transaction_timeout`). Moving production to 16 would therefore be a downgrade without supported tooling, and every existing backup would become unreadable for the 16 tools.

**Decision.**
1. The production baseline is **PostgreSQL 18** (18.1 or a later 18.x minor release). PostgreSQL 16 stays supported for development and tests until the scripts and docs are switched, but production, staging and every restore machine use 18.
2. **Matching tools.** `pg_dump`, `pg_restore` and `psql` used for backup and restore are always the same major version as the server (`PG_BIN` in `install.json` / `.env` points to the 18 `bin` folder). Backups are never restored with an older major version.
3. **Migrations.** `db/migrations/0001`–`0006` run unchanged on 18; no migration may use a feature that 18 lacks, and every new migration is tested on 18 before release.
4. **Restore testing.** A real production backup made with the 18 tools is restored on a second Windows machine with PostgreSQL 18 (`restore.ps1`), verified (dump SHA-256, row counts, every photo hash) and timed before release, and then quarterly.
5. **Full verification on 18.** Before release: the full API suite, the tablet/PWA and admin browser suites (`pnpm e2e`), the T3.7 load and fault test on staging, and the Windows acceptance checklist C0–C11 (`phase5-release-preparation.md` §4), all against PostgreSQL 18.
6. Minor upgrades (18.x) follow PostgreSQL's release notes; a minor upgrade is preceded by a backup and followed by C3 (readiness). A move to a later major version needs its own ADR.

**Consequences.**
- No data move; existing PG18 backups stay usable.
- Work before release (not done yet): switch `install.ps1`'s default service and installer name, the `restore.ps1` help, the recovery runbook's `PG_BIN` example, doc 03 §1 and §7 and the deployment test fixtures to 18; obtain PostgreSQL 18 binaries for restore machines.
- The running production database is not changed by this ADR.

## ADR-021 — PSI lv.2 counts Qty Inspection with taps; data per factory and cell; slimmer exports

**Status: Accepted** by the product owner on 29 Oct 2026. Amends ADR-019 (it now applies to PSI lv.1 only) and uses the ADR-008 calculation again for PSI lv.2.

**Situation.** After ADR-019 every PSI enters QTY INSPECTION by hand. The product owner asked (29 Oct 2026) for:
1. PSI lv.1: Qty Inspection entered by hand, without NO DEFECT (unchanged, ADR-019).
2. PSI lv.2: Qty Inspection counted automatically from the NO DEFECT and END INSPECTION taps, Qty A-Grade = NO DEFECT, and Defect Rate and Pass Rate calculated directly.
3. A login with another factory and cell starts with no inspection data and an empty PO list.
4. EXPORT PDF and EXPORT EXCEL without the Foto column of TOP 5 DEFECT and without the Daftar Defect table.
5. The admin app keeps working after a browser reload: it must not land on the tablet app.

**Decision.**
1. **Counting per PSI level.** PSI lv.1 keeps ADR-019 (`ENTERED`). PSI lv.2 counts with taps (`TAPPED`):

| Figure | PSI lv.2 rule |
|---|---|
| Qty Inspection | NO DEFECT taps + ended REWORK and B-GRADE inspections (a pair counts at END INSPECTION; the active one not yet) |
| Qty A-Grade | NO DEFECT taps (amended 10 Nov 2026, ADR-023: NO DEFECT pairs, tapped or set as a total on S6) |
| Qty Defect | REWORK findings + B-GRADE findings (+1 per defect tapped, as ADR-019) |
| Qty B-Grade | B-GRADE findings (as ADR-019) |

Defect Rate = Qty Defect ÷ Qty Inspection; Pass Rate (RFT) = Qty A-Grade ÷ Qty Inspection; both shown live, `0,0%` while Qty Inspection is 0. Defect Rate + Pass Rate need not be 100% (a pair with several findings), as under ADR-008.

2. **NO DEFECT** is back on the Defect screen (S6), for PSI lv.2 only, next to REWORK and B-GRADE: it records one A-Grade pair at once (no END INSPECTION), is disabled during an inspection, and UNDO right after it cancels that pair ("No Defect dibatalkan"). Amended 10 Nov 2026: UNDO repeats, one pair per UNDO, back through the latest consecutive NO DEFECT taps; a REWORK / B-GRADE start ends that run, so UNDO still never reaches an ended inspection (PRD FR-08). The QTY INSPECTION row on Home is not a button for PSI lv.2. **Amended 10 Nov 2026 (ADR-023):** the PSI can also set the NO DEFECT total with the number pad on the Defect screen; an edit is one step of the UNDO run.
3. **Upper limit (product owner's choice).** NO DEFECT, REWORK and B-GRADE are disabled once the pairs tapped (the active one included) reach the PO's partial quantity, otherwise its Qty Order; a notice says why. A defect tap inside an open inspection is never refused. SUBMIT PO is refused with no pair counted ("Belum ada pasang diinspeksi") and above the maximum (only possible after the partial was lowered). The API refuses tapped counts above the maximum on its own (`counts`, `INVALID`, doc 04 §4.2).
4. **Payload and storage.** A PSI lv.2 session submits `counts: { rework, bGrade, noDefect }`, which the API already calculates and stores with the ADR-008 rules (`counting_rule = 'ADR-008'`, `qty_no_defect` set). No database migration. The admin app labels these rows "Hitung per tap (NO DEFECT)"; `level` tells PSI lv.2 rows from rows sealed before ADR-019.
5. **Events of the other mode.** A PSI lv.2 session replays `NO_DEFECT` events and ignores `SET_QTY_INSPECTION` (a value entered under ADR-019 before the update; the PSI taps NO DEFECT for the pairs that passed). A PSI lv.1 session keeps ignoring `NO_DEFECT` (ADR-019 decision 9).
6. **Data per factory and cell (product owner's choice: keep, not delete).** The tablet keeps POs, sessions and the screen state per username + factory + cell. A login with another factory or cell starts with an empty PO list; the data of the first comes back on a later login there. Each session is submitted with the factory and cell it was recorded in. Nothing is deleted. Rows from before this change have no factory and cell; the PSI's next login takes them over (doc 03 §4.4). The outbox stays per author, as before.
7. **Exports.** TOP 5 DEFECT has no Foto column; the PDF table and the Excel sheet "Daftar Defect" are removed. The PDF keeps its photo section, and exporting still needs every Top 5 photo for PSI lv.2 (BR-04).
8. **Admin reload.** The tablet's service worker never answers navigations under `/admin` (Workbox `navigateFallbackDenylist`), so a reload in a browser that once opened the tablet app reaches the admin app that Caddy serves. The floating toast lets taps through, so NO DEFECT can be tapped in a row.

**Consequences.**
- One tap per passed pair again for PSI lv.2; PSI lv.1 enters one number. Reports read `level` and `counting_rule` as before.
- Risk accepted: a payload sealed before ADR-019 whose pairs exceed the partial quantity or Qty Order is now refused by the API (`422`) and stays Gagal on its tablet. None is expected.
- The tablet's IndexedDB goes to version 3 (tables `poList` and `views` replace `pos` and `view`); an older app version can't read the new tables, so the app is not downgraded after the update.
- Work: doc 08 Phase 6 (T6.1–T6.5).

## ADR-022 — PSI Inspection Report: all-defect list and photos, rework re-inspection, template exports

**Status: Accepted** on 30 Oct 2026 (change request `docs/change-psi-feature-export.md`, settled question by question on 30 Oct 2026). Amends ADR-010 (product name), ADR-021 decision 7 (exports) and the photo rule of FR-10 / BR-04 (Top 5 → every defect) for PSI lv.2; amends AC-06.3 (END INSPECTION with no defect).

**Situation.** The product owner asked (30 Oct 2026) for:
1. The title "PSI Inspection Report" instead of "Mobile 100% Inspection", in the app and in the exports.
2. Home: TOP 5 DEFECT replaced by all defects, each with a required photo; an "Inspection Rework QTY" figure; a new input "Rework and Approved".
3. Defect screen: END INSPECTION disabled until a defect is tapped; the defect list starts empty for each new inspection.
4. EXPORT EXCEL in the layout of `reference/excel-format/excel-template.xlsx` ("PSI - Daily Inspection Summary": Part I General Data, Part II KPI Summary, Part III Daily Inspection Summary, a findings list with quantity and severity); EXPORT PDF with the inspection date instead of DICETAK, all defects and all photos.

**Decision.**
1. **Name.** User-visible name "PSI Inspection Report" (`APP_NAME`): browser title, PWA manifest `name` (`short_name` "PSI Inspection"), login brand, PDF and Excel titles, PDF creator. The admin app is "PSI Inspection Admin". Repository, package names, the domain `m100.qdms.web.id`, cookie and database names stay. Export file name `PSI_<PO>_<yyyyMMdd>`, the date being the inspection date.
2. **ALL DEFECT.** Home lists every defect of the session (English label `ALL DEFECT`, replaces TOP 5 DEFECT), in the existing ranking order (quantity, then CRITICAL > MAJOR > MINOR, then first recorded; grouped by `DEFECT_ID`, ADR-009), scrolling inside its pane. Both PSI levels.
3. **Photos (PSI lv.2 only).** One photo is required for every defect with a finding, not only the Top 5. PSI lv.1 still takes no photos (ADR-019). SUBMIT PO and the exports are refused while a photo is missing. The tablet resizes photos to at most 500 KB (the API limit per photo stays 1 MB, never re-encoded); the API body limit rises from 8 MB to 100 MB (98 photos + the JSON part, 99 parts ≤ 100). **Amended 10 Nov 2026 (ADR-023):** the photo can come from the camera or from the tablet's gallery / files.
4. **Photo rule marker.** A new payload carries `photoRule: 'ALL'`; the API applies the every-defect rule only then and the Top 5 rule without it, so payloads sealed by an older app in an outbox are still accepted. Stored as `submissions.photo_rule` (`'TOP5'` / `'ALL'`, NULL for PSI lv.1), set at insert; existing PSI lv.2 rows are backfilled `'TOP5'`.
   **Amended 30 Oct 2026:** no backfill; existing rows keep NULL, read as the Top 5 rule for PSI lv.2 (hard rule 2).
   **Clarified 31 Oct 2026:** only PSI lv.2 payloads carry `photoRule: 'ALL'`; PSI lv.1 payloads carry none.
5. **Inspection Rework QTY** = the existing `counts.rework` (`submissions.qty_rework`): REWORK inspections started, UNDO of the start takes one off. Shown read-only on Home, in the exports and in the admin app. It still enters none of the ADR-019 / ADR-021 formulas for Qty Inspection, Qty Defect, Qty A-Grade or the rates.
6. **Rework and Approved** (new input): pairs that went to REWORK, were repaired, re-inspected and passed. Entered by the PSI on Home with the app's number pad (both levels); disabled while Inspection Rework QTY is 0; empty is sent as 0. Limit 0 ≤ value ≤ Inspection Rework QTY, checked by tablet, API and database independently. When UNDO lowers Inspection Rework QTY below the value, the app keeps the value, marks it not valid and refuses SUBMIT PO (as BR-10: the app never changes an entered number). Payload `counts.reworkApproved`, column `submissions.qty_rework_approved` (NULL for rows sealed before this ADR), immutable like every submission field (BR-07).
   **Amended 30 Oct 2026:** while the entered value is not valid, the row stays tappable, also when Inspection Rework QTY is 0, so the PSI can correct it (to 0 at 0 rework); otherwise SUBMIT PO could never be unblocked.
7. **Report figures** (exports, Home where listed):

| Figure | Rule |
|---|---|
| Date | Inspection date of the session (WIB); `inspection_date` once sealed |
| PSI Name | username (+ level) |
| Inspected Qty | QTY INSPECTION |
| Inspected Qty (Including Rework) | PSI lv.1: QTY INSPECTION + Inspection Rework QTY (the PSI enters QTY INSPECTION without rework pairs); PSI lv.2: QTY INSPECTION (already includes ended REWORK pairs, ADR-021) |
| Rejected Qty | QTY INSPECTION − Qty A-Grade |
| RFT % | Pass Rate (RFT) |
| Defect % | Defect Rate |
| Not Reworkable Defect Qty | Qty B-Grade (findings-based for PSI lv.1, ADR-019) |
| Not Reworkable Defect % | Qty B-Grade ÷ QTY INSPECTION (`0,0%` while QTY INSPECTION is empty or 0) |
| Approved Qty | Qty A-Grade |
| Total Approved Qty | Qty A-Grade + Rework and Approved |
| Offered Lot Qty | the partial quantity, else Qty Order (as BR-10) |
| Balance Qty | Offered Lot Qty − QTY INSPECTION |
| Balance Rework | Inspection Rework QTY − Rework and Approved |

**Amended 30 Oct 2026 (decision 7, Date):** For an open session, use the WIB date of its first recorded event; with no event yet, use the WIB date the session was created. For a sealed submission, use its stored `inspection_date`. This date supplies Excel Part I Date, PDF DATE INSPECTION and the file name, never the export time.

Submissions sealed before this ADR show "–" for Rework and Approved and the figures that need it, and only the photos they have; their stored counts are never recalculated.

**Clarified 2 Nov 2026:** older rows show '—' (em dash, doc 05 G5) for REWORK AND APPROVED, the photo rule and the figures that need them.

8. **Defect screen.** END INSPECTION is disabled until the current inspection has at least one defect; UNDO of its last defect disables it again; a REWORK / B-GRADE started by mistake is removed with UNDO of the start (no new button). The defect list on the Defect screen shows only the current inspection and starts empty at each REWORK / B-GRADE start; session totals stay on Home.
9. **Exports** stay on the tablet, one PO session per file (a multi-PO daily report would be a later change).
   - **Excel**, one sheet, values only (`write-excel-file`, no formulas): title, Part I (Date, PSI Name), Part II (KPI Summary), Part III (one row: PO No., Model Name, Qty Order, Destination, Offered Lot Qty, Inspected Qty, Inspected Qty (Including Rework), Approved Qty, Reject Qty, Rework and Approved, Pairs Not Reworkable & Not Shippable (B&C Grade), Balance Qty, Balance Rework), then the Defect Findings List (No / Defect / Severity MINOR, MAJOR, CRITICAL / Qty / % of QTY INSPECTION). Labels and order follow the template; no defect code (the old `ctq_code` is not unique and not on the tablet).
   **Amended 30 Oct 2026:** Part III is the template's vertical label/value block (rows 25–37; labels in column A, values in B), template labels and order: PO No., Model Name, Qty Order, Destination, Offered Lot Qty, Inspected Qty, Inspected Qty (Including Rework), Approved Qty, Rejected Qty, Rework and Approved, Pairs Not Reworkable & Not Shippable (B&C Grade), Balance Rework, Balance Qty; Part II label Rejected Order Qty.
   **Clarified 2 Nov 2026:** the first Part III label is 'PO NO', exactly as the template cell A25.
   - **PDF**: title "PSI INSPECTION REPORT", "DATE INSPECTION" instead of "DICETAK", the results with Inspection Rework QTY and Rework and Approved, an all-defect table (No / Defect / Severity / Area / Qty / %), all photos.
   - Supersedes ADR-021 decision 7.

**Consequences.**
- One database migration (`qty_rework_approved`, `photo_rule`, CHECK 0 ≤ approved ≤ `qty_rework`) and an API contract change (doc 04 v2.3); docs 01, 02, 03, 04, 05 and the UI label list in `CLAUDE.md` / `AGENTS.md` (`ALL DEFECT` replaces `TOP 5 DEFECT`) are updated before code.
- PSI lv.2 takes more photos per PO; submissions grow (about 11 photos for a typical PO). The T3.7 load test is rerun with 15 photos per PSI lv.2 submission.
- AC-06.3 (an inspection may end with no defect) no longer holds for new sessions.
- Work: doc 08 Phase 7 (T7.1–T7.8).

## ADR-023 — PSI lv.2 sets the NO DEFECT total on the Defect screen; defect photos from the camera or the gallery

**Status: Accepted** by the product owner on 10 Nov 2026 (settled question by question on 10 Nov 2026). Amends ADR-021 decisions 1 and 2 (NO DEFECT no longer only by tapping) and ADR-022 decision 3 / FR-10 (photo source). PSI lv.1 is not affected.

**Situation.** The product owner asked (10 Nov 2026) for:
1. The NO DEFECT (A-Grade) quantity can be changed on the Defect screen. Today a PSI lv.2 taps NO DEFECT once per passed pair, which is slow for a large lot and needs many UNDOs after a miscount.
2. The defect photo can be taken from the tablet's gallery or files, not only with the camera.

**Decision.**
1. **Scope.** PSI lv.2 only. A PSI lv.1 has no NO DEFECT; its Qty A-Grade follows from the QTY INSPECTION it already enters on Home (ADR-019).
2. **Where.** On the Defect screen (S6), while no REWORK / B-GRADE inspection is running, the history row "NO DEFECT · A-Grade" is always shown, also with Qty `0`, and is always tappable, also when the maximum is reached. Tapping it opens the NO DEFECT dialog (doc 05 §11.6, S6a) with the app's number pad. The empty text "Belum ada data tercatat." is no longer used.
3. **What the number means.** The value entered is the **new total** of NO DEFECT pairs in the session, not an amount to add. SIMPAN writes one event `SET_NO_DEFECT{qty}` before the dialog closes (NFR-05). On replay it replaces the NO DEFECT count so far; later NO DEFECT taps add one pair each on top of it. An unchanged value writes nothing. The `ENTERED` mode (PSI lv.1) ignores the event, as it ignores `NO_DEFECT`.
4. **Limit.** An integer with 0 ≤ value ≤ (the partial quantity, else Qty Order) − the REWORK and B-GRADE pairs counted, so Qty Inspection stays within the maximum of ADR-021 decision 3. Empty saves 0. Lowering is always allowed, which also clears the ABOVE state after the partial quantity was lowered.
5. **Formulas unchanged.** Qty Inspection = NO DEFECT + ended REWORK / B-GRADE inspections; Qty A-Grade = NO DEFECT; Defect Rate and Pass Rate follow (ADR-021 decision 1). A set total moves all of them at once.
6. **UNDO.** A `SET_NO_DEFECT` is one step of the NO DEFECT run (ADR-021 decision 2 as amended 10 Nov 2026). UNDO takes back the latest step: a tap (one pair, "No Defect dibatalkan") or a set total (back to the total before it, "Perubahan No Defect dibatalkan"), then the steps before it. A REWORK / B-GRADE start still ends the run, so UNDO never reaches an ended inspection.
7. **Payload and storage unchanged.** The session still submits `counts.noDefect` (ADR-008 calculation, `counting_rule = 'ADR-008'`); the API keeps checking it against the maximum. Nothing records whether the pairs were tapped or set (product owner's choice); the tablet's event list still shows it until SUBMIT PO.
8. **Photo source (PSI lv.2).** The photo button of an ALL DEFECT row and GANTI FOTO open a small menu: "Ambil Foto" (camera, `capture="environment"`) and "Pilih dari Galeri" (gallery or files, no `capture`), plus BATAL. Both accept `image/*` only. Cancelling changes nothing.
9. **No provenance check.** A gallery photo is accepted without a date or EXIF check (the canvas re-encode drops EXIF; a gallery file's date is unreliable). Every photo goes through the same pipeline: at most 960 px, JPEG at most 500 KB, SHA-256 (AC-10.1). An image the browser can't decode gets the toast "Foto tidak bisa dibaca. Pilih foto JPG atau PNG.". The API limits stay as they are.

**Consequences.**
- Tablet-only change: no database migration, no API or contract change (doc 02 and doc 04 unchanged), exports and admin app unchanged.
- A new event type `SET_NO_DEFECT` in IndexedDB. An older app version would ignore it and show other totals, so the tablet app is not downgraded after the update (as ADR-021).
- A report can't tell tapped NO DEFECT pairs from a set total (accepted risk).
- A PSI could attach an old or unrelated gallery photo (accepted risk; the reviewer sees every photo in the admin app).
- The design-system `HistoryRow` gets an optional `onClick` (doc 05 §11.1).
- Risk R8 (doc 03): the gallery is now a feature, not a fallback; the device checklist (T4.2) checks both paths on the Redmi Pad 2.
- Work: doc 08 Phase 8 (T8.1–T8.5).

## ADR-024 — Admin corrections of submissions

**Status: Accepted** on 19 Nov 2026 (product owner, answers of 19 Nov 2026). Amends ADR-018 decision 6, PRD BR-07 and AC-14.4, doc 02 Q4 and doc 05 U18. Everything else in ADR-018, ADR-019, ADR-021 and ADR-022 stays.

**Situation.** A PSI sometimes submits a PO with wrong data (a wrong PO number, a wrong QTY INSPECTION, a finding in the wrong area, a wrong photo). Submissions are immutable (BR-07), so today only the database owner can repair one, outside the app and without a record in the app. The product owner asked (19 Nov 2026) that administrators correct such a submission in the admin app, and answered:
1. Correction only: no delete and no void.
2. Every part of the submission can be corrected and replaced: header, counts, findings and photos.
3. Every active admin may correct; there is no new role.
4. A reason is required.
5. There is no time limit.
6. The PSI sees the correction on the tablet.
7. The PSI level cannot be corrected.
8. A changed PO number takes article, model, destination, Qty Order, PODD and CRD from the PO master.
9. The tablet marks the corrected submission and makes its exports from the corrected data, photos included (option a).

**Why not UPDATE or DELETE.** A deleted row would be written again by a tablet resend of the same UUID (`INSERT … ON CONFLICT (id) DO NOTHING` finds no conflict), and the tablet keeps sent items for 7 days. An edited row would no longer match its `payload_sha256`, and the data the PSI actually sent would be lost. Reports and exports given out earlier could then not be explained.

**Decision.**
1. **Revisions, append only.** A correction is a new **revision** of the submission: a complete copy of every correctable field, findings and photos, numbered 1, 2, … per submission, with the admin, the time and the reason. The original rows in `submissions`, `submission_findings` and `submission_photos` are never changed and keep their trigger and grants. The new tables `submission_revisions`, `submission_revision_findings` and `submission_revision_photos` get the same trigger: no UPDATE and no DELETE (doc 02 §4.4). Revision 0 is the original.
2. **No delete, no void.** A submission stays in every report once written.
3. **The effective version** of a submission is its newest revision, or the original when there is none. The admin list, detail and CSV, the reporting views (`v_submissions`, `v_findings`, `v_defect_totals`, `v_top5`) and the tablet show the effective version. `display_no`, `id`, `payload_sha256`, `received_at`, `device_id` and `app_version` never change.
4. **What can be corrected:** PSI name (`username`, a `psi_users` row of the same level, active or not), factory and cell (an existing cell of that factory, active or not), PO (an existing `pos` row, active or not), PO PARTIAL (none, or number 1–99 and quantity 1 … Qty Order), the inspection time (`sealed_at`, and so `inspection_date`; not in the future), the counts (`rework`, `bGrade`, `reworkApproved`, and `qtyInspection` for `ADR-019` or `noDefect` for `ADR-008`), the findings (add, remove, change type, area, sub-area, defect or quantity) and the photos (keep, replace, add).
5. **What cannot be corrected:** the PSI level, and with it the counting rule (`counting_rule`) and the photo rule (`photo_rule`) of the original. A submission entered at the wrong level is noted in the reason.
6. **PO snapshot.** When the PO number changes, article, model, destination, Qty Order, PODD and CRD are copied from the current `pos` row. When it does not change, the snapshot of the previous version is kept, so a later edit of the PO master does not alter history.
7. **Same rules as a submission.** The API checks a revision with the shared functions of `packages/shared` and the rules of doc 04 §4.2 for its counting rule: BR-01, BR-10 (including the PSI lv.2 maximum), BR-11, the finding rules and the photo rule of the original (`ALL`: one photo per defect with a finding; `TOP5` or NULL on PSI lv.2: the Top 5; PSI lv.1: none). The API computes every total itself; the database checks them again with the CHECKs of `submissions`. A correction that breaks a rule is refused with `422` and nothing is written.
8. **Reason.** Required, 10 to 500 characters after trimming. It is shown to admins and to the PSI.
9. **Concurrency and repeats.** The request names the revision it was made from (`baseRevisionNo`); if another admin saved a revision meanwhile, the answer is `409 REVISION_CONFLICT` and nothing is written. The admin app creates the revision's UUID; a repeat with the same UUID and bytes answers `200`, with other bytes `409`.
10. **Photos.** A kept photo is a new revision photo row pointing to the same object. A new photo is stored under `submissions/<yyyy>/<MM>/<uuid>/r<n>/<defectId>.jpg`, with the year and month of the original's key, before the transaction (as doc 02 §6.1). The photos of earlier versions are kept, so every version can still be shown.
11. **Audit.** Every revision writes one `audit_log` row (`admin:<username>`, action `submission.revise`, entity `submissions`, the submission UUID) with the revision number, the reason and the old and new values, in the same transaction.
12. **Tablet resend.** A resend of the original UUID with the original bytes still answers `200` with the original's stored result; a correction never makes a tablet's item Gagal.
13. **The PSI on the tablet.** The tablet asks the API for corrections of its own sent submissions while they are on the tablet (7 days after sending), with the author's token. A corrected item shows "Dikoreksi admin" with the time and the reason in Pengaturan → Pengiriman, and EXPORT PDF / EXPORT EXCEL of that PO use the effective version, its photos included, with the revision named in the file. Corrections made after the item has left the tablet are visible only in the admin app. Home and the open session are never changed by a correction.
14. **Release 1 limits stay:** tablets still never change a sent submission; admins can still not create a submission from nothing.

**Consequences.**
- One migration (`0008`: three tables, triggers, grants, views that read the effective version); an API contract change (doc 04 v2.4: two admin endpoints, two tablet endpoints, one error code); the admin detail screen gets a correction form and a history; the tablet gets a `corrections` store, a check in the sender loop, a mark in Pengaturan and exports from the effective version.
- Reports can change after the fact. Every change is recorded with a reason and the earlier versions stay readable, so a figure given out earlier can always be traced.
- Doc 02 §7 "tablets never read photos back" no longer holds: a tablet reads the photos of its own corrected submissions.
- Work: doc 08 Phase 9 (T9.1–T9.6).

## ADR-025 — Production server is Linux (CentOS Stream 10, Nginx, systemd)

**Status:** accepted, 26 Nov 2026. Supersedes the server parts of ADR-015 and ADR-016, the Windows-only rules of doc 03 §7 and the CLAUDE.md rules "the server is Windows" and "no bash scripts in `deploy/`" (for `deploy/linux/` only). Application code, schema, API contract, the address `https://m100.qdms.web.id`, ADR-018 and ADR-020 stay.

**Context.** Production moves to `192.168.40.193`: CentOS Stream 10, PostgreSQL 18.4, nginx 1.26.3, Node.js v26.13.0, SELinux Enforcing, certbot 5.10.0, outbound access to the Cloudflare API and Lets Encrypt. Releases are built on the developer laptop (Windows) with `pnpm release`, uploaded with FileZilla (SFTP) and installed on the server.

**Decision.**
1. **Web server and TLS:** Nginx serves the PWA (`/`), the admin app (`/admin/`) and proxies `/v1/` to the API on `127.0.0.1:3110`. Certificates come from certbot with the `dns-cloudflare` plugin (no inbound port from the internet). Headers and cache rules equal `deploy/security-headers.json` and `deploy/cache-control.json`; `deploy/test/nginx.spec.ts` enforces it.
2. **API process:** systemd unit `m100-api` as system user `m100`; nightly backup and weekly photo sweep as systemd timers; logs in journald.
3. **Layout:** `/opt/m100/{.env, secrets/, photos/, releases/<version>/, current}`. An upgrade switches the `current` symlink; a rollback switches it back.
4. **Release:** `pnpm release` builds a Linux x64 (glibc) `tar.gz` on Windows. `supportedArchitectures` in `pnpm-workspace.yaml` installs `@node-rs/argon2-linux-x64-gnu`; the release keeps only that binary. `pnpm release -- --target windows` still builds the old zip.
5. **Bash only in `deploy/linux/`** (`install.sh`, `upgrade.sh`, `m100.sh`), with LF line endings. The "no bash" rule stays for `scripts/` and `deploy/windows/`.
6. **SELinux stays Enforcing:** `httpd_can_network_connect` on; `httpd_sys_content_t` on `/opt/m100/releases` and the `current` link. firewalld opens http and https.
7. **Node.js:** the project is tested on Node 22 LTS, the server runs Node 26. Accepted only after the checks in `docs/deploy-centos-nginx.md` section 0 pass on the server (admin login, Submit PO with photos, backup and restore). No code changes for Node 26.
8. **Hostname and data:** `m100.qdms.web.id` stays so tablets keep their IndexedDB. Moving existing production data follows `docs/deploy-centos-nginx.md` section 10.

**Consequences.** `docs/deploy-centos-nginx.md` is the runbook for this server; doc 03 section 7 and `phase5-recovery-runbook.md` are updated once this ADR is accepted. The Windows scripts and the Caddyfile stay until the Windows server is retired.

## ADR-026 — adidas CTQ / FTW defect catalogue, area buttons, layered delete and the Super Admin role

**Status:** accepted, 28 Nov 2026. Amends ADR-009 (defect identity and area map), FR-07, FR-14, AC-14.2, doc 02 §3.4, §3.5, §5, doc 04 §3.2, §4.2, §8, doc 05 §11 and §20.5–20.6, and the `CLAUDE.md` rule on `ShoeMap`. Work: doc 08 Phase 10.

**Context.** The QIP team maintains the defect list as the adidas footwear (FTW) defect catalogue with CTQ codes (`reference/mapping/defect-ctq.md`, 28 Nov 2026). It differs from the catalogue of ADR-009 in shape, not in content: the 98 defects D001–D098 are the same adidas defects in the same order, but the new list is organised by **area code** (100 … 1400), uses the **FTW defect code** (`100.01`, `320.04`, …) as the defect's identity, groups defects by **CTQ classification** (`52.1 Outer carton`, `51.6 Stitch / Seam appearance`, …) instead of the QIP "families", adds 12 defects (Cleats and Spikes, Slides/Sandals, two Other Defects) and has three defects without a category. Its areas are inspection areas (Packing, Inside the Shoe, Upper, Bottom, …), not places on the shoe photo, so the 12 shoe-map pills of doc 05 §11 no longer fit. The owner also wants a Super Admin who can change and delete every master row, while submissions (BR-07) and their reports must stay intact.

**Decision.**

1. **The catalogue.** `reference/mapping/defect-ctq.md` is the source of the first load. It has:
   - **10 areas**, identified by their code: 100 PACKING AND LABELING, 200 INSIDE THE SHOE, 300 UPPER, 400 BOTTOM AND STOCKFITTING, 500 ASSEMBLING, 600 CLEATS AND SPIKES, 1100 SLIDES/SANDALS, 1200 KNITTING UPPER, 1300 NO SEW, 1400 OTHER DEFECTS. Names are stored as in the file without the explanatory text in brackets ("attaching midsole and components to outsole"); a Super Admin may edit them.
   - **6 sub-areas, all under 300 UPPER**: 310 UPPER MATERIALS, 320 UPPER STITCHING, 330 UPPER TREATMENTS, 340 UPPER APPEARANCE, 350 LACES / VELCROS / SPEED LACE, 360 OTHER DEFECTS. Every other area has exactly one **implicit sub-area** with the area's own code (sub-area `100` of area `100`), which keeps the keys of `submission_findings` unchanged and which the tablet never shows (BR-08 skips a level with one option).
   - **34 CTQ classifications** (CTQ Defect Code and CTQ Defect Classification). 41.1 is "Main material durability" and 42.1 "Material Degradation / Aging" (owner, 28 Nov 2026). A CTQ code has exactly one name.
   - **109 FTW defects** (FTW Defect Code, FTW Defect Classification, Description, Defect Category). The FTW code is unique. It starts with its sub-area code, or with its area code for areas without sub-areas (`320.04` is in 320; `100.01` in 100). Two codes are both a defect and the code of its container: defect `360` in sub-area 360 and defect `1400` in area 1400. Each defect belongs to exactly one area, one sub-area and one CTQ classification.
   - **Defect Category**: MINOR (AQL 2.5), MAJOR (AQL 1.5), CRITICAL (AQL 0). The three Other Defects (200.18, 360, 1400) have **no category** (owner, 28 Nov 2026): they are recorded and counted in Qty Defect like any defect, but belong to no category. The AQL levels are reference text shown in the admin app; the app does not sample by AQL.
   - Defect names are stored exactly as in the file (case, brackets and typos kept, doc 06). Many defects share a name and differ only by **Description** (`<2 dots, <2mm` against `>2 dots, >=2mm`): the description is shown wherever the name is shown.

2. **Storage: the existing tables, a new meaning.** No submission table changes.
   - `areas.id` = area code (`'100'` … `'1400'`); `sub_areas.id` = sub-area code (`'310'` … `'360'`, or the area code for the implicit sub-area); `families` holds the **CTQ classifications** (`id` = CTQ code `'52.1'`, `name` = classification); `defects.id` = FTW code, with a new nullable `description`, `severity` = category (nullable for the new catalogue only), `ctq_code` / `ctq_category` = its CTQ; `area_map` has one row per FTW defect.
   - The ID checks accept both forms: `defects.id` `D###` or `^[0-9]{3,4}(\.[0-9]{2})?$`; areas `A##` or `^[0-9]{3,4}$`; sub-areas the old form or `^[0-9]{3,4}$`; families `F##` or a CTQ code `^[0-9]{2}\.[0-9]{1,2}$`.
   - Photo keys keep their form with the new ID: `submissions/<yyyy>/<MM>/<uuid>/320.04.jpg` (doc 02 §7).
   - **Old catalogue.** A01–A12, their sub-areas, F01–F17, D001–D098 and their 437 map rows are **archived** (decision 5), never deleted: existing submissions point to them. Old findings keep their snapshot (`defect_name`, `severity`) and old payloads are still accepted (doc 04 §4.2 already accepts inactive map rows).

3. **Legacy map.** A new table `legacy_defect_map` (`legacy_defect_id` PK → `defects`, `defect_id` → `defects`) links each D### to one FTW defect, loaded from `reference/mapping/legacy-defect-map.csv` (98 rows; owner decisions 28 Nov 2026: D026 OTHER DEFECT → 1400, D098 X-RAY → 340.11; D055 also maps to 340.11). The reporting views add **catalogue columns** (`catalog_defect_id` and its name, description, category, CTQ, area and sub-area) = the finding's own defect for new findings and the mapped FTW defect for old ones, so one report covers both. The snapshot columns are unchanged. The map is maintained by a Super Admin and by the import (decision 7).

4. **Tablet Defect screen** (doc 05 §11). The shoe photo and its 12 pills are replaced by **10 area buttons** (≥ 44 × 44 px, count badge of the active inspection) under the grey **adidas Trefoil** logo (`design-system/assets/Logo Trefoil Adidas.svg`, decorative, coloured through a token). **UPPER** opens a **modal** with its 6 sub-areas (with counts); the chosen sub-area closes the modal. The right panel then lists the **CTQ classifications** of the area / sub-area, then the **FTW defects** of the chosen CTQ: the name exactly as stored, the description as a second line, the FTW code and the category chip (none for the Other Defects). A level with one option is skipped (BR-08): area 1400 records defect 1400 at once. The breadcrumb reads `UPPER › UPPER STITCHING › 51.6 Stitch / Seam appearance`. Everything else on the screen (commands, history, UNDO, END INSPECTION, NO DEFECT) is unchanged. `ShoeMap` and its anchor coordinates leave the Defect screen; the component stays in `apps/web/src/ui` for the UI kit only.

5. **Layered delete** (owner, 28 Nov 2026). For every master table (PSI users, factories, cells, POs, areas, sub-areas, CTQ classifications, defects, map rows, legacy map rows):
   - **Delete** removes the row when nothing refers to it: no submission, revision or finding (by foreign key or by snapshot key: username + level, factory, cell, PO, area, sub-area, CTQ, defect) and no other master row (an area with sub-areas, a CTQ or defect with map rows).
   - Otherwise delete **archives** the row: `archived_at` and `archived_by` are set and `active` is false. An archived row is not sent to tablets, is hidden from the admin lists unless the filter **Arsip** is on, and still shows on every submission, report and export that uses it. A Super Admin can **restore** it (it comes back inactive).
   - Before the action the admin app says which of the two will happen and why ("Dipakai oleh 12 submission: data akan diarsipkan, bukan dihapus").
   - Submissions, revisions, devices, the audit log and admins are not master data and are never deleted (BR-07, ADR-024; admins are deactivated as today).
   - Every delete, archive and restore writes one `audit_log` row with the old values and bumps `master_version` when tablets download the table.

6. **Super Admin.** `admins.role` is `admin` or `super_admin`. An **admin** keeps the rights of FR-14. A **super_admin** may also edit every field of every master row (defect names, codes, descriptions, categories, area / sub-area / CTQ names and codes, map rows, legacy map), delete and restore (decision 5), and give or remove the role. At least one active super_admin must remain, and nobody removes their own role. Created with `admin:create --role super_admin` or by another super_admin in A6. A request beyond the caller's role is `403 FORBIDDEN`. A code (an ID) can be changed only while the row is unused; a used row keeps its ID and only its texts change, so a submission never points to a changed ID.

7. **Import format** (doc 02 §5.1, admin A5). One workbook or CSV, sheet `Defects`, one row per FTW defect, header in this order: `Code Area`, `Area`, `Code Sub-Area`, `Sub-Area`, `CTQ Defect Code`, `CTQ Defect Classification`, `FTW Defect Code`, `FTW Defect Classification`, `Description`, `Defect Category`. Optional sheet `Legacy Map`: `Legacy Defect ID`, `FTW Defect Code`. `Code Sub-Area` and `Sub-Area` are empty for areas without sub-areas. `Defect Category` is `MINOR`, `MAJOR`, `CRITICAL` or empty. A template with the header and example rows ships in `reference/mapping/`. Validation (any error applies nothing, AC-14.3): unique FTW code; FTW code under its sub-area or area code; one name per area, sub-area and CTQ code; a sub-area in exactly one area; a known category; legacy map rows pointing to an existing D### and to a defect of the file. The import upserts by code, writes the audit log, bumps `master_version` and supports the dry run. Rows missing from the file are left as they are, unless the option **Arsipkan yang tidak ada di file** (CLI `--archive-missing`) is chosen: the dry-run report then lists every row that will be archived. The first load of the CTQ catalogue uses this option to archive the old catalogue.

8. **Switch-over.** The new catalogue reaches tablets with the next master refresh (≤ 30 minutes, AC-13.2). It is loaded at a shift change with every outbox empty and no inspection open. A session started on the old catalogue can still be submitted, because the API accepts archived map rows (doc 04 §4.2), and the tablet still shows its recorded findings with their stored names (tested in T10.6).

9. **Reports and exports** show for each finding the FTW code, the name with the description, the CTQ code and classification and the category. Top 5 ranking orders categories CRITICAL > MAJOR > MINOR > none, then as before. Old findings show their stored name and, in the catalogue columns, the mapped FTW defect.

**Consequences.**
- One migration (`0009`): ID checks widened, `defects.description`, nullable `severity` for non-legacy rows, `archived_at` / `archived_by` on the master tables, `legacy_defect_map`, `admins.role`, the catalogue columns of the reporting views. No submission row is updated.
- The admin app grows into full master editing for Super Admins; A5 becomes an editor with the import as one of its tools.
- The tablet Defect screen changes layout; the counting engine, BR-01 … BR-11 and the payload format do not change (a finding still carries area, sub-area, family and defect IDs).
- ADR-009's rule "defects are D001–D098" holds for the old catalogue only; the FTW code is the identity of every new defect, and `areas` is no longer fixed to A01–A12.

## ADR-027 — Soiling area of contamination and over-cement findings

**Status:** accepted, 28 Nov 2026. Amends FR-07, ADR-026 decision 4 (Defect screen) and decision 7 (import format), doc 02 §3, §4.2, §4.4, §5.1a, §8, doc 04 §3.2, §4.1, §4.2, doc 05 §11 and §20.5. Work: doc 08 Phase 11.

**Context.** Contamination and over-cement defects are found on many parts of the shoe, and the QIP team needs to know where: "UPPER APPEARANCE : CONTAMINATION" on the toe cap is a different problem from the same defect on the heel. The adidas catalogue (ADR-026) has 13 such defects, all in CTQ **51.4 Soiling** (contamination) or **51.5 Over Cementing / Priming / Buffing** (over cement): 200.01, 200.02, 340.01–340.04, 350.06, 400.01–400.04, 500.05 and 1300.02. The owner defined the **soiling areas** each may be found on (28 Nov 2026).

**Decision.**

1. **Soiling areas** are master data: an id, a name (upper case, as listed below), a sort order, `active` and the archive columns of ADR-026. Ids are `S01` … in the order below. A name that appears in two catalogue areas (LACE) is one soiling area.

2. **Which soiling areas a finding may have** is master data too, per catalogue sub-area (the implicit sub-area for an area without sub-areas) and CTQ classification: a soiling map row (`sub_area_id`, `family_id`, `soiling_area_id`, sort, active). The first load (owner, 28 Nov 2026):

   | Catalogue sub-area | CTQ 51.4 Soiling (contamination) | CTQ 51.5 Over cement |
   |---|---|---|
   | 200 INSIDE THE SHOE | COLLAR LINING, QUARTER LINING, TONGUE LINING, SOCKLINER | — (no such defect) |
   | 340 UPPER APPEARANCE | TOE CAP, VAMP, EYESTAY, 3 STRIPE, TONGUE, COLLAR OUT, HEEL, QUARTER OUT, LACE | TOE CAP, VAMP, EYESTAY, 3 STRIPE, TONGUE, HEEL |
   | 350 LACES / VELCROS / SPEED LACE | LACE | — |
   | 400 BOTTOM AND STOCKFITTING | SIDE WALL, ARIANCE STITCHING, IP, RUBBER, CAPSOLE | SIDE WALL, IP, RUBBER |
   | 500 ASSEMBLING, 1300 NO SEW | — (none yet) | — (none yet) |

   COLLAR OUT, QUARTER OUT, LACE, ARIANCE STITCHING and CAPSOLE are "contamination only". 500.05 (over buffing) and 1300.02 (overflowing cement) have no soiling area yet: they are recorded without one until a Super Admin adds rows.

3. **On the tablet** (doc 05 §11.3), tapping a defect whose sub-area and CTQ have active soiling map rows opens a **modal** with those soiling areas (buttons ≥ 44 × 44 px, each with its count in the active inspection). Choosing one records the finding with that soiling area; **BATAL records nothing**. Choosing is required. A defect without soiling map rows is recorded at once, as before.

4. **A finding carries its soiling area.** The same defect on two soiling areas is **two findings** (two history rows, two ALL DEFECT rows, two export and report rows). The event is `DEFECT{areaId, subAreaId, familyId, defectId, soilingAreaId?}`; UNDO is unchanged. Counting does not change: each tap is one finding (BR-01). **Photos stay one per defect** (ADR-022): the two rows of one defect share its photo.

5. **Storage.** `submission_findings` and `submission_revision_findings` get nullable `soiling_area_id` and the snapshot `soiling_area_name`; the unique key of a finding becomes (`submission_id` / `revision_id`, `inspection_type`, `area_id`, `sub_area_id`, `defect_id`, `soiling_area_id`) with `NULLS NOT DISTINCT`. Existing rows keep NULL; no row is updated (migration 0010).

6. **API** (doc 04 §4.2). A finding may carry `soilingAreaId`. When present it must be a soiling area mapped to the finding's sub-area and CTQ (an archived or inactive row is still accepted, as for map rows). When absent the finding is accepted: tablets of an older version and sessions recorded before a soiling list existed send none. Requiring the choice is the tablet's rule (decision 3), so no submission is ever lost for want of it.

7. **Import and admin.** The catalogue workbook gets an optional sheet `Soiling Areas` (`Code Area`, `Code Sub-Area`, `CTQ Defect Code`, `Soiling Area Code`, `Soiling Area`, `Sort`); `--archive-missing` covers soiling areas and soiling map rows too. A Super Admin edits both in a new A5 tab **Area Soiling**; the layered delete of ADR-026 applies (a soiling area used by a finding is archived).

8. **Reports and exports** show the soiling area next to the defect: the history and ALL DEFECT on the tablet ("UPPER APPEARANCE · TOE CAP"), EXPORT PDF / EXCEL, the admin submission detail and CSV, and `v_findings` (`soiling_area_id`, `soiling_area_name`). Top 5 ranking and photo coverage stay per defect.

**Consequences.**
- Migration 0010: `soiling_areas`, `soiling_area_map`, finding columns and the wider unique key; the views gain the soiling columns.
- `/master-data` carries `soilingAreas` and `soilingMap`; the master version changes when they do.
- The tablet changes on the Defect screen (modal), the history, ALL DEFECT and the exports; the payload format gains one optional field, so older tablets keep working.

## ADR-028 — SHAS per PO, viewable on the tablet

**Status:** accepted, 1 Dec 2026 (product owner: upload through the admin app, PDFs cached when a PO is added, both PSI levels; PDF limit 20 MB, upload by Admin and Super Admin, a mapping import replaces the whole mapping). Adds FR-18 and AC-14.9–14.11; amends doc 02 §5.2, §7, §11, doc 03 §4.2, §4.7, §5.1, doc 04 §3, §6, §7, §8, doc 05 §8.1 and §20. Work: doc 08 Phase 12.

**Context.** Each PO belongs to a customer (its **Service Identifier**), and each customer has a **SHAS** document, a PDF. The PSI needs to read it at the line while inspecting the PO, also when the Wi-Fi drops. QIP keeps a list that links every PO to the customer's **Service Identifier** and that to the PDF's file name (`reference/mapping/Mapping_PO_SHAS.csv`, 1 Dec 2026: 5,604 rows, 5,540 distinct POs, 143 Service Identifiers, one file per Service Identifier, two of them (11 POs) marked TIDAK ADA DI SHAS; 64 rows repeat an earlier row exactly; 118 POs carry a suffix such as `4502535275-1`; Service Identifiers are numbers such as `600000` or codes such as `IT33`). The PDFs themselves are not in the repository.

**Decision.**

1. **Two tables, outside the inspection master data.** `shas_documents` (one row per Service Identifier: the file name from the list and, once uploaded, the PDF's store key, size and SHA-256) and `po_shas_map` (one row per PO: its Service Identifier). `po_shas_map.po` is **not** a foreign key to `pos`: the list may name POs the PO master does not hold yet, and a PO may be in the master without a SHAS. SHAS changes do **not** raise `master_version` and are not part of `/master-data`; the tablet asks per PO (decision 5).

2. **The mapping is imported in the admin app** (CSV or XLSX, columns `PO`, `Service Identifier`, `File SHAS`) with the dry run of the other imports (AC-14.3). PO numbers are kept as text exactly as written (AC-03.5). Rows that repeat an earlier row exactly are merged; one PO with two Service Identifiers, or one Service Identifier with two file names, is an error. `File SHAS` = `TIDAK ADA DI SHAS` marks a customer without SHAS: the row is accepted and its PO is not mapped (owner, 1 Dec 2026; 11 POs of Service Identifiers 512122 and 512123 in the first list). A file without data rows is refused. **The real run replaces the whole mapping:** POs not in the file lose their SHAS. Documents no longer used by any PO are kept with their PDF and listed with 0 POs, so a later list can use them again; an admin can delete an unused one.

3. **PDFs are uploaded in the admin app** by Admin and Super Admin, up to 10 files per request. A file is matched to its Service Identifier by its file name (the `File SHAS` of the list, ignoring case), else by the pattern `SHAS - <Service Identifier> - ….pdf`; a single file can also be uploaded for a chosen Service Identifier. A file must start with `%PDF-` and be at most **20 MB**. The PDF goes to the photo store (the same `PhotoStore`, release 1 a folder) under `shas/<Service Identifier>/<sha256>.pdf`: a new version gets a new key, the row then points to it and the old object is deleted. Uploading the same bytes again changes nothing. A mapping import must come first: a file whose Service Identifier is not in `shas_documents` is refused.

4. **Who.** Admin and Super Admin import, upload, replace and delete. Every change writes an `audit_log` row (`shas.import`, `shas.upload`, `shas.delete`).

5. **On the tablet** (both PSI levels). When a PO is added to the PO list while online, and on every master-data check (at launch, every 30 minutes, when the connection returns), the app asks the API for the SHAS of each PO in the logged-in PSI's list (`GET /pos/{po}/shas`) and downloads a PDF it does not hold with that SHA-256 (`GET /shas/{serviceIdentifier}`) into IndexedDB. A PDF is stored once per Service Identifier, however many POs share it, and is removed when no PO in any PO list on the tablet uses it. This runs in the background, outside the tap queue; a failure is retried at the next check and never shows an error on Home.

6. **Viewing.** The Home info strip gets **LIHAT SHAS** next to PO PARTIAL. It opens S10, a full-screen viewer that renders the PDF in the app with pdf.js (`pdfjs-dist`): Chrome on Android does not show a PDF inside the page, and a download would leave the app. Page and zoom are changed with buttons, no keyboard. The cached copy is shown offline; online, a PO without a cached copy is fetched when the button is tapped. A PO without SHAS shows the button disabled with the reason (G8). Viewing records nothing in the session.

7. **Nothing else changes.** SHAS is reference material: Submit PO, the counting rules, exports, reports and the readiness checks do not depend on it. The sweep (`sweep-photos`) looks only at `submissions/` and `_probe/`, so it never removes a SHAS file; the nightly backup copies the store folder, `shas/` included (keys never change content, as for photos).

**Consequences.**
- Migration 0013: `shas_documents`, `po_shas_map`, grants to `m100_app`; no submission table changes.
- New API endpoints for the tablet (two reads) and the admin app (list, PO lookup, import, upload, view, delete); a new error code `SHAS_NOT_FOUND`.
- The tablet stores PDFs: with 20 MB per file and the few customers of one PO list, typically a few MB to some tens of MB. The new dependency `pdfjs-dist` (6.5.438) adds about 2.4 MB to the precached app (pdf.js, its worker and its standard fonts, so the viewer works offline). Its WebAssembly image decoders stay off, because they would need a weaker Content-Security-Policy.
- `reference/mapping/Mapping_PO_SHAS.csv` is committed as the first load; it holds customer company names, no personal names.

## ADR-029 — PSI lv.2: one defect per inspection

**Status:** accepted, 1 Dec 2026 (product owner). Amends FR-06, FR-07.3, FR-08, AC-06.3, AC-07.2, ADR-022 decision 8 (END INSPECTION needs a finding) for PSI lv.2, and the QTY DEFECT edit in ALL DEFECT of commit 27e3456 for PSI lv.2. Tablet only: no migration, no API or payload change. Work: doc 08 Phase 13.

**Context.** A PSI lv.2 inspection (REWORK or B-GRADE) is one pair. Until now the PSI could record several defects on it and ended it with END INSPECTION. The owner wants one defect per pair for PSI lv.2: the pair's defect is the reason it is reworked or downgraded, and one tap less per pair speeds the line.

**Decision.**

1. **PSI lv.2 only** (counting mode `TAPPED`, ADR-021). PSI lv.1 (`ENTERED`) keeps several defects per inspection and END INSPECTION as before.
2. **The defect tap ends the inspection.** In an active REWORK / B-GRADE inspection without a defect, tapping a defect (after choosing the soiling area, ADR-027, where the defect has a soiling list) records the finding and ends the inspection in the same tap: one event `DEFECT{…, end: true}`, one IndexedDB write (NFR-05). The pair counts in Qty Inspection at once, as after END INSPECTION (ADR-021). The screen returns to "no active inspection"; toast "Inspeksi selesai. 1 defect tercatat".
3. **UNDO** right after that tap reopens the inspection without its defect ("Defect terakhir dibatalkan"), so the PSI can tap the right defect; a second UNDO cancels the start, as before (FR-08). This is the one case where UNDO reaches an ended inspection.
4. **A second defect in one inspection is refused** for PSI lv.2. An inspection that already holds defects (recorded by an older app version in a session open during the update) keeps them, takes no new one and is ended with END INSPECTION as before. Its findings stay valid and are submitted as they are (owner, 1 Dec 2026).
5. **END INSPECTION** stays on the screen for both levels; for PSI lv.2 it is enabled only in the case of decision 4. The PSI lv.2 hint of an inspection without a defect becomes "Pilih 1 defect; inspeksi selesai otomatis."
6. **QTY DEFECT in ALL DEFECT** (PSI lv.2, owner option a): raising the number adds **pairs**, each a completed inspection of the row's type with that one defect, up to the PO's maximum (partial quantity, else Qty Order, ADR-021), as the INSPECTION REWORK QTY / Qty B-Grade editors on Home do; refused while an inspection is active. Lowering it removes the newest matching findings and a pair whose last finding goes, as before.
7. **Tablet only.** The API and the database do not check the number of defects per inspection: a submission carries aggregated findings, older sessions and queued submissions must still be accepted, and an admin correction (ADR-024) may still record what really happened.

**Consequences.**
- `packages/shared`: the `DEFECT` event gains an optional `end`; `recordDefect` sets it and refuses a second defect in `TAPPED`; the reducer ends the inspection and remembers it so UNDO can reopen it; `setFindingQty` adds pairs in `TAPPED`. Sessions without the flag replay exactly as before.
- Playwright scenarios of PSI lv.2 that recorded several defects per inspection record one per inspection instead.
