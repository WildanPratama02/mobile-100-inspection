# PSI Inspection Report — Document Map

| | |
|---|---|
| Product | PSI Inspection Report (ADR-022; formerly Mobile 100% Inspection, working name until 15 Oct 2026: Mobile PQI for CFA) |
| Owner | QIP Digital Team, PT Parkland World Indonesia |
| Status | Planning — documents are written before implementation |
| Implementation | AI coding agent (Claude Code), driven by these documents |
| Last updated | 1 Dec 2026 (ADR-028: SHAS per PO on the tablet and in the admin app; before: 10 Nov 2026, ADR-023) |

This file lists every planning document for PSI Inspection Report, what each one decides, and the order an engineer or a coding agent should read them in. A document marked **Done** can be used as an implementation input. A document marked **Planned** must not be assumed; ask or wait for it.

## Document set

| # | Document | Answers the question | Status |
|---|---|---|---|
| 00 | Document Map (this file) | Which documents exist, and in what order to read them | Done |
| 01 | [PRD — Product Requirements](01-prd.md) | What the app must do, for whom, and how we know it works | Draft v0.13 (1 Dec 2026: FR-18 SHAS per PO, AC-14.9–14.11, ADR-028). v0.11 (28 Nov 2026: adidas CTQ / FTW catalogue, Super Admin, layered delete, ADR-026). v0.10 (19 Nov 2026: FR-17 admin corrections, ADR-024). v0.9.3 (10 Nov 2026, ADR-023: NO DEFECT total with the number pad, AC-09.3; photo from the camera or the gallery, AC-10.7. v0.9.2, 10 Nov 2026: INSPECTION button, repeatable UNDO of NO DEFECT, NO DEFECT history row; exports from the sealed submission, HAPUS DATA DEFECT AC-04.3; v0.9, 30 Oct 2026; ADR-022: ALL DEFECT, FR-16 rework approval, BR-11, guarded END INSPECTION and template exports; counting by level retained; OQ-05, 06, 09, 10 open) |
| 02 | [Data Design — PostgreSQL Schema](02-data-design.md) | Tables, constraints, import, the write sequence, photo storage, reporting views, backup | Done (v2.7, 1 Dec 2026: SHAS tables §3.8, SHAS import and upload §5.2, SHAS PDFs in the photo store §7, migration 0013, ADR-028; v2.5, 28 Nov 2026: CTQ / FTW catalogue, legacy map, archive, admin roles, catalogue import format, migration 0009, ADR-026; v2.4, 19 Nov 2026: submission revisions, migration 0008, ADR-024; v2.3, 30 Oct 2026: `qty_rework_approved`, `photo_rule`, migration 0007 without backfill, ADR-022) |
| 03 | [TDD — Technical Design](03-tdd.md) | NestJS modules, PWA architecture, outbox, synchronous Submit PO, PhotoStore, admin app, security, deployment, backup | Draft v0.9 (1 Dec 2026: SHAS cache and pdf.js viewer §4.12, ShasModule, ADR-028). v0.7 (19 Nov 2026: corrections on the tablet and in the API, ADR-024). v0.6.3 (10 Nov 2026, ADR-023: `SET_NO_DEFECT`, `setNoDefect`, two photo inputs. v0.6.2, 10 Nov 2026: `noDefectRun` for repeatable UNDO; sealed-submission exports §4.10, HAPUS DATA DEFECT; v0.6, 30 Oct 2026; rework approval event, photo limits, tablet template exports, ADR-022) |
| 04 | [API Contract](04-api-contract.md) + [`04-openapi.yaml`](04-openapi.yaml) | Every endpoint, request and response shape, error codes (OpenAPI 3.1) | Done (v2.7, 1 Dec 2026: SHAS endpoints §3.5 and §8.3, SHAS_NOT_FOUND, A21, OpenAPI 2.7.0, ADR-028; v2.5, 28 Nov 2026: catalogue IDs, `FORBIDDEN`, `IN_USE`, §8.2 Super Admin editing and layered delete, ADR-026; `04-openapi.yaml` follows in T10.4–T10.5. v2.4, 19 Nov 2026: correction endpoints for admin and tablet, ADR-024; v2.3, 30 Oct 2026: `counts.reworkApproved`, `photoRule`, 100 MB submission limit, admin detail and CSV fields, A19) |
| 05 | [UI/UX Flow and Screen Spec](05-ui-ux-spec.md) | Every screen, state and interaction (S0–S10, S5b, S5c, S6a), layouts, copy, traceability to FR/AC | Draft v0.9 (1 Dec 2026: LIHAT SHAS, S10 SHAS viewer, A8 SHAS, U26, ADR-028). v0.7 (28 Nov 2026: S6 area buttons and Trefoil, UPPER modal, CTQ / FTW levels, A5 editor, delete and archive dialogs, roles, U24, ADR-026). v0.6 (19 Nov 2026: A1c correction form, A1b history, "Dikoreksi admin" on the tablet, ADR-024). v0.5 (30 Oct 2026, amended 10 Nov 2026: ADR-023 S6a NO DEFECT dialog and photo menu; §8.5 sealed-submission exports, HAPUS DATA DEFECT, INSPECTION button, NO DEFECT history row and repeatable UNDO; ALL DEFECT, rework rows and S5c number pad, current-inspection list, guarded END INSPECTION, template exports, PSI Inspection Admin) |
| 06 | Design System — claude.ai artifact "Mobile 100% Inspection" (Design System, namespace `M100`) | Tokens (light and dark), type, 25 components with live previews (including `ShoeMap` for the Defect page), responsive and touch rules; accent `#1D4ED8` | Done (v2, 16 Oct 2026: added CheckboxRow, Stepper, NumberPad) |
| 07 | [Decision Log (ADRs)](07-decision-log.md) | Why each architectural choice was made, and what it costs | Done (ADR-001 to ADR-028; 028 Accepted 1 Dec 2026, SHAS per PO; 024 Accepted 19 Nov 2026, admin corrections as revisions; 023 Accepted 10 Nov 2026, NO DEFECT total with the number pad and photo from the gallery; 022 Accepted 30 Oct 2026, all defects/photos, rework approval and exports; decision 4 amended: no backfill; decision 6 amended: a not-valid REWORK AND APPROVED stays tappable at 0 rework; 018 Accepted, supersedes 001, 002, 007, 011, 012, 017; 019 Accepted 27 Oct 2026, supersedes 008; 020 approved in principle 29 Oct 2026, amends 018's PostgreSQL version; 021 Accepted 29 Oct 2026, PSI lv.2 counts with NO DEFECT again, data per factory and cell, amends 019) |
| 08 | [Implementation Plan and Task Breakdown](08-implementation-plan.md) | Phases, ordered tasks with acceptance checks; the repo `CLAUDE.md` and `.claude/rules/` live in the starter kit | Draft v0.6 (27 Oct 2026; Phase 12 for ADR-028 added 1 Dec 2026; Phase 8 for ADR-023 added 10 Nov 2026; Phase 9 for ADR-024 added 19 Nov 2026; Phase 5 for ADR-019 added; Phases 2, 3, 3b rewritten for PostgreSQL and the admin app) |

### Release runbooks (operator, Bahasa Indonesia)

| Document | Use |
|---|---|
| [`deploy-centos-nginx.md`](deploy-centos-nginx.md) | Linux server install, upgrade, backup (ADR-025) |
| [`phase5-recovery-runbook.md`](phase5-recovery-runbook.md) | Restore and recovery |
| [`phase10-release-preparation.md`](phase10-release-preparation.md) | Phase 10 package (ADR-026); its server part is replaced by the Phase 11 runbook |
| [`phase11-release-preparation.md`](phase11-release-preparation.md) | One release of Phase 10 + 11 (ADR-026, ADR-027): upgrade, catalogue and soiling import, acceptance checks |
| [`phase12-release-preparation.md`](phase12-release-preparation.md) | Phase 12 + 13 (ADR-028, ADR-029): upgrade with migration 0013, SHAS mapping import and PDF upload in A8, tablet checks for SHAS and one defect per inspection; names the earlier commits the same package carries |

### Reference material (inputs, not specs)

| Item | Where | Use |
|---|---|---|
| Clickable prototype | claude.ai artifact "Mobile 100% Inspection" (v4) | Layout and behavior reference only; doc 05 wins where they differ |
| Defect mapping database | `Footwear_Defect_Mapping_Database_v2.xlsx` | Area → sub-area → family → defect mapping (98 defects, 437 mapping rows) |
| Backend option comparison | claude.ai artifact "M100 Backend Options" | Historical (Google options); superseded by ADR-018 |
| Company logo | `assets/parkland.png` in the Design System artifact | Login screen and PDF export header |
| Shoe map photo | `assets/erasebg-transformed.avif` in the Design System artifact | Footwear picture for area mapping on the Defect page, used by `ShoeMap` (2000 × 2000 px, transparent background) |
| SHAS mapping | `reference/mapping/Mapping_PO_SHAS.csv` | First load of the PO → Service Identifier → SHAS file list (ADR-028); the PDFs are uploaded in the admin app, not kept in the repository |
| Old spreadsheet | Google Sheet "100%INLINE IMPACTIVA" | **Historical.** Source of the one-time master-data export (doc 02 §5.1); M100 never reads or writes it (ADR-018) |

## Reading order

**For a coding agent starting implementation:** 08 → 01 → 07 → 02 → 04 → 03 → 05 → 06. Doc 08 says which task to do; the others are looked up as the task needs them.

**For a reviewer approving scope:** 01 → 07 → 05.

**For the administrators (QIP Digital):** 05 §20 → 02 §5 → 03 §7.

## How these documents depend on each other

```mermaid
flowchart LR
  PRD[01 PRD] --> DATA[02 Data Design]
  PRD --> UX[05 UI/UX Spec]
  ADR[07 Decision Log] --> DATA
  ADR --> TDD[03 TDD]
  DATA --> TDD
  TDD --> API[04 API Contract]
  UX --> DS[06 Design System]
  API --> PLAN[08 Implementation Plan]
  DS --> PLAN
  TDD --> PLAN
```

## Conventions used in every document

- **Requirement IDs.** Functional requirements are `FR-xx`, non-functional `NFR-xx`, business rules `BR-xx`, acceptance criteria `AC-xx.y` (tied to their FR). IDs are never reused after deletion.
- **Must / Should / Could.** "Must" is required for release 1; "Should" is expected but can slip; "Could" is optional.
- **Table and column names** are written as in the database (`snake_case`: `submissions`, `psi_users`); values such as `PSI lv.2` are written exactly as stored.
- **Language.** Documents are in English. On-screen text is in Bahasa Indonesia, except fixed shop-floor labels the users already know in English (INSPECTION, REWORK, B-GRADE, END INSPECTION, BACK, HOME, UNDO, SUBMIT PO, QTY INSPECTION, ALL DEFECT, INSPECTION REWORK QTY, REWORK AND APPROVED). NO DEFECT is used by PSI lv.2 (ADR-021); the full label list is in `CLAUDE.md`.
- **Time.** All times are WIB (UTC+07:00). The database stores UTC timestamps and the inspection date in WIB.
- **Changes.** Any change to a decided item gets a new ADR in doc 07 that supersedes the old one; the old ADR stays with status "Superseded".

## Open items

| Blocks | Open item | Raised in |
|---|---|---|
| 03 → Phase 4 | Confirm the sub-domain `m100` (ADR-016); server pre-checks: Windows version, port 443 free, RAM, disk and backup target, PostgreSQL install, outbound reach to Cloudflare and Let's Encrypt, DHCP reservation (TQ-5) | doc 03 §7.3, §9 |
| 01 | PRD OQ-05 (parallel use with AppSheet), OQ-06 (which POs Add PO offers), OQ-09 (who maintains the area map), OQ-10 (CFA flow later) | PRD §10 |
