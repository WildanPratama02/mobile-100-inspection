# PSI Inspection Report — UI/UX Flow and Screen Spec

| | |
|---|---|
| Document | 05 — UI/UX Flow and Screen Spec |
| Version | v0.10 Draft, 1 Dec 2026 (ADR-029: PSI lv.2 one defect per inspection, §8.1 QTY DEFECT, §11.2, §11.4, §15, U27). v0.9 Draft, 1 Dec 2026 (ADR-028: LIHAT SHAS in the Home info strip §8.1, §14a S10 SHAS viewer, A8 SHAS §20.7, copy, U26). v0.8 Draft, 28 Nov 2026 (ADR-027: §11.3a S6b soiling area modal, soiling area in the history, ALL DEFECT and exports, A5 tab Area Soiling, U25). v0.7 Draft, 28 Nov 2026 (ADR-026: S6 area buttons with the adidas Trefoil instead of the shoe map, UPPER sub-area modal, direct FTW selection with description and category, CTQ in history and admin; A5 catalogue editor; Super Admin, layered delete, Arsip and restore in A2–A6; U13 retired, U24). v0.6 Draft, 19 Nov 2026 (ADR-024: admin corrections, A1c form and A1b history, "Dikoreksi admin" in S9, exports from a received correction, U18 amended, U23). v0.5 Draft, 30 Oct 2026; amended 10 Nov 2026 (§8.5: exports from the sealed submission, enabled only after SUBMIT PO, photo check at SUBMIT PO, Excel borders; §8.1, §8.4: HAPUS DATA DEFECT; Home button ADD DEFECT renamed INSPECTION; §11.1, §11.4: NO DEFECT history row and repeatable UNDO; ADR-023: §11.1, §11.2, §11.4, new §11.6 S6a NO DEFECT total with the number pad, §12.1, §12.2 photo from the camera or the gallery, §G copy) (ADR-022: PSI Inspection Report, ALL DEFECT and photos per defect, INSPECTION REWORK QTY, REWORK AND APPROVED number pad and BR-11 states, current-inspection list, guarded END INSPECTION, template exports). v0.4 Draft, 29 Oct 2026 (ADR-021: NO DEFECT back on S6 for PSI lv.2, Qty Inspection counted from taps for PSI lv.2 and not tappable on Home, upper limit with a notice, "Belum ada pasang diinspeksi" check, PO list per factory and cell, exports without Foto column and Daftar Defect, toast lets taps through). v0.3 Draft, 27–28 Oct 2026 (ADR-019: QTY INSPECTION entered on Home in the new S5b dialog, NO DEFECT removed from S6, U1 superseded, U20–U22; revised 28 Oct 2026: limits and A-Grade from Qty Defect, `0` / `0,0%` while not valid). v0.2, 20 Oct 2026: U1, U2, U10 confirmed; U13 compact shoe map; U14–U16 outbox and Submit PO; admin screens and U17–U19 added; synchronous submit, ADR-018 |
| Inputs | PRD v0.10 (FR-01…FR-17, AC, BR, NFR), the clickable prototype (`reference/prototype/app.html`, layout and behavior only), Design System v45 (namespace `M100`), doc 03 §4 (tablet design), doc 04 §5–6, §8 (outbox, error codes, admin API) |
| Used by | The coding agent in Phase 1 (offline PWA). Doc 06 gives the parts; this document says where each part goes and what it does. |

If this document and the prototype disagree, **this document wins**. The prototype predates Submit PO, the outbox, PO PARTIAL, device setup and the new design system; its black/grey styling is not to be copied.

## 1. How to read this document

- Screens are named `S0 … S9`. Each has: purpose, what is on it, states, interactions, copy, and the requirements it satisfies.
- Component names in `code` are from the Design System (`M100.*`). A component that is not listed in doc 06 is a layout container written in the app, using tokens only.
- Screen text is Bahasa Indonesia; fixed shop-floor labels stay English and uppercase (doc 00). Quoted copy in this document is the exact text to use.
- Decision IDs `U1…U22` (section 18) record the choices made here that the PRD left open. U1 (OQ-07), U2 (OQ-08) and U10 were confirmed by the owner on 20 Oct 2026; U1 is superseded by ADR-019 (27 Oct 2026).

## 2. Screen map and navigation

```mermaid
flowchart TD
  S0[S0 Setup: Tablet terdaftar] --> S1
  S1[S1 Start: loading master data] --> S2[S2 Login]
  S2 -->|LOGIN| S3[S3 Home]
  S3 -->|+ in PO list| S4[S4 Add PO dialog]
  S4 --> S3
  S3 -->|UBAH PARTIAL| S5[S5 Partial dialog]
  S5 --> S3
  S3 -->|tap QTY INSPECTION| S5b[S5b Qty Inspection dialog]
  S5b --> S3
  S3 -->|tap REWORK AND APPROVED| S5c[S5c Rework approval dialog]
  S5c --> S3
  S3 -->|INSPECTION| S6[S6 Defect screen]
  S6 -->|HOME or BACK at top level| S3
  S3 -->|Foto| S7[S7 Photo: camera and viewer]
  S7 --> S3
  S3 -->|SUBMIT PO| S8[S8 Submit PO dialogs]
  S8 --> S3
  S3 -->|Export| S3
  S3 -->|LIHAT SHAS| S10[S10 SHAS viewer]
  S10 --> S3
  S3 -->|Gear| S9[S9 Menu: account, outbox, logout]
  S9 -->|LOGOUT| S2
```

- There are three full screens: **Login (S2), Home (S3), Defect (S6)**. S0 and S1 are shown only at the very start. Everything else is a dialog over a full screen, one at a time (never stacked; a dialog is replaced by the next one).
- The app remembers the screen. After closing and reopening, a logged-in PSI lands on Home, or on the Defect screen if they were on it (AC-06.2). Not logged in: Login.
- The Android back gesture on Home or Login does nothing (the app is a PWA with its own navigation). On the Defect screen it behaves as BACK. On a dialog it closes the dialog.
- Dialogs close on the close button, the scrim tap and Escape, except the blocking ones in S8 and S9 that must be answered (marked "must answer").

## 3. Global rules

| ID | Rule |
|---|---|
| G1 | **Tap only.** No device keyboard anywhere except the PO search box in S4. NIK/name, factory, cell are pickers (`SelectField` opens a `Dialog`); the partial quantity (S4, S5), QTY INSPECTION (S5b) and REWORK AND APPROVED (S5c) use `NumberPad`. |
| G2 | **Touch sizes.** Every tappable thing ≥ 44 × 44 px; rows ≥ `row-min`; bars `bar-h`. No exceptions in Compact or Stacked layouts. |
| G3 | **Taps never wait for the network.** Every tap on S3 and S6 changes state on the tablet first (NFR-03, NFR-05). Feedback within 100 ms. |
| G4 | **Toast.** One `Toast` (floating) at a time, top centre, 1.4 s; errors 3.2 s with `tone="error"`. A new toast replaces the old. Toasts confirm; they never carry a decision. A toast never blocks a tap: taps go through it to what it covers (`pointer-events: none`, ADR-021). |
| G5 | **Numbers** use id-ID (`2.400`, `18,8%`); rates have one decimal; a rate that can't be computed shows "—", except the Home results, exports and the Submit PO summary, where Qty A-Grade shows `0` and both rates `0,0%` while Qty Inspection is empty or not valid (ADR-019 decision 7). Times are WIB `HH:mm`. |
| G6 | **Messages say what happened, then what to do.** No apology, no exclamation mark, no emoji. |
| G7 | **State is words plus colour.** Classification, inspection type and send status always carry a word (NFR-11). |
| G8 | **Disabled looks grey** (`disabled` fill), and the reason is visible on the same screen (a hint line, a `Notice`, or the dialog's checks). |
| G9 | **Haptics.** `navigator.vibrate(18)` on every recorded defect and on UNDO, where supported. |
| G10 | **Screen on.** While an inspection is active the app requests a screen wake lock so the tablet does not sleep mid-inspection; released when the inspection ends or the app is hidden. Failure is silent. |
| G11 | **Online indicator.** A small status word in the Home header: nothing when online and the outbox is empty; "Offline" (`Chip` neutral) when `navigator.onLine` is false; the outbox count when something is waiting (S3 header, S9). The count covers the logged-in PSI's own submissions (U14) in Menunggu or Mengirim (U15). |
| G13 | **Logo.** The company mark `assets/parkland.png` is the app's logo (the product has no mark of its own). It appears on S0, S1, S2 (above the form), the S3 header, the S9 menu, the PDF export header, and as the PWA icon. Rules in section 4a. |
| G12 | **No hidden gestures** except one: long press on a PO in the PO list to remove it (AC-03.4, Should). Everything else has a visible button. |

## 4. Layouts

The same screens run in three layouts, chosen by the viewport (doc 06 "Responsive layout"). Target: Redmi Pad 2, 11", about 1280 × 800 CSS px landscape.

| Layout | When | S3 Home | S6 Defect |
|---|---|---|---|
| **Regular** | landscape, height > 480 px | Header on top; below it a left PO column (≈ 22%) and a main area with ALL DEFECT and, on the right, the results box; the bottom row holds INSPECTION (wide), EXPORT PDF, EXPORT EXCEL, SUBMIT PO | Left: area pane (≈ 56%, ADR-026). Right: command row, breadcrumb, drill-down list, history, bottom bar BACK / HOME / UNDO |
| **Compact** | landscape, height ≤ 480 px | Same arrangement, smaller type and padding | Same arrangement; area buttons in a denser grid (U24) |
| **Stacked** | portrait or width ≤ 640 px | Info strip, PO list as a horizontal strip, results box, ALL DEFECT, then a bottom bar | Area buttons on top, then command row, list, history; bottom bar fixed to the screen edge with the safe-area inset |

The page never scrolls sideways. Long defect names wrap inside their row. Only the list areas scroll (PO list, ALL DEFECT with every defect, drill-down list, current-inspection history); the header, command row and bottom bars stay in place.

## 4a. Logo placement

The mark is the PT Parkland World Indonesia monogram (blue, transparent background). It is used as an image from `assets/parkland.png`, never redrawn, recoloured, stretched or placed on `accent` (doc 06 Logo). The file is stored once in `apps/web/src/assets/` and precached by the service worker so it shows offline.

| Where | Size and position |
|---|---|
| S0 Setup, S1 Start | Centred above the title, 72 px high, `space-4` below it |
| S2 Login | **Centred at the top of the form column, above the title "Login PSI", 64 px high (Regular/Compact) and 48 px (Stacked)**, `space-4` below. The brand block on the left keeps the wordmark text "PSI Inspection Report" without a second logo, so the mark never appears twice on one screen |
| S3 Home header | Left end of the header, 36 px high, on `surface`; it is not a button (the gear is the only header action). Hidden in Compact height ≤ 480 px to save space; the PO info strip keeps its width |
| S9 Menu | Top of the dialog, 32 px high, beside the account name |
| PDF export | Top-left of every page header, 32 px high (AC-12.1) |
| PWA | `manifest.webmanifest` icons 192 px and 512 px, the mark centred on a white square with 20% padding; `purpose: "any"` and a separate `"maskable"` with 40% padding; background colour `#FFFFFF`; theme colour `#1D4ED8`. The same file gives the favicon and the Android splash screen (name "PSI Inspection Report") |

Minimum size 32 px high with `space-3` clear space around it (doc 06). The login screen's `alt` text is "PT Parkland World Indonesia"; elsewhere the logo is decorative (`alt=""`).

## 5. S0 — Setup: "Tablet terdaftar"

**Purpose.** Store the device key on a new tablet. Used once per tablet by the administrator (doc 03 §4.9), never by a PSI. The link comes from the server command `device:add` (doc 03 §7.5). No field, no keyboard.

**Entry.** The administrator opens `https://m100.qdms.web.id/setup#k=<key>` in Chrome. The page reads the fragment, saves the key, removes the fragment from the address, and calls `GET /system/status`.

| State | Screen | Copy |
|---|---|---|
| Checking | Centred spinner-free text | "Memeriksa tablet…" |
| `200` | Check icon, tablet label if the API returns one | Title "Tablet terdaftar". Body "Pasang aplikasi ini dari menu Chrome (Install app), lalu buka dari layar utama." Button `Lanjut` → S1 |
| `401 DEVICE_KEY_INVALID` | `Notice` danger | "Kunci tablet tidak valid. Minta tautan setup yang baru dari admin." No button |
| No connection | `Notice` warning + `Coba lagi` button | "Tidak bisa terhubung ke server. Periksa Wi-Fi, lalu coba lagi." |
| Opened without a key and none stored | `Notice` warning | "Tablet ini belum terdaftar. Buka tautan setup dari admin." |

**Not a PSI path.** If the installed app starts with no stored key, it shows the last row's message on a plain screen (no Login). If the real-device check (risk R9) shows the key saved in Chrome is invisible to the installed app, S0 gains a one-time paste field inside the installed app; that is the only keyboard use besides S4, and is administrator-only.

**Satisfies.** doc 03 §4.9, NFR-08.

## 6. S1 — Start

**Purpose.** Open the app, load master data (users, cells, area map), then show Login or Home.

| State | Behaviour |
|---|---|
| Warm start (cache exists) | Go straight to S2 or S3 within 3 s (NFR-03). Master data refreshes in the background (AC-13.2). No spinner. |
| First launch, online | Full-screen "Menyiapkan data…" with the logo; on success go to S2. |
| First launch, offline or error, nothing cached | `Notice` danger "Data awal belum bisa diunduh. Periksa Wi-Fi, lalu tekan RETRY." and a `Button` RETRY (AC-01.4). Never an empty name list. |
| New app version waiting | Handled silently; applies only when no inspection is active (doc 03 §4.8). No dialog. |

## 7. S2 — Login

**Purpose.** Identify the PSI. Nothing is typed (FR-01).

**Layout.** Two columns in Regular/Compact: a left brand block ("PSI Inspection Report" in `brand` type, a one-line subtitle "Input defect tanpa keyboard", and the footer "QIP Digital Team"); a right form that starts with the logo (section 4a). Stacked: the logo, then the brand block, then the form.

**Form (top to bottom).**

| Element | Component | Behaviour |
|---|---|---|
| NAMA | `SelectField` (label "Nama", placeholder "Pilih nama") | Opens the name picker (below). After choosing: shows the name, and a `Chip tone="role"` "PSI lv.1" or "PSI lv.2" beside it |
| FACTORY | `SelectField` | Opens a grid picker of `F 1 … F 5` |
| CELL | `SelectField`, disabled until a factory is chosen | Opens a grid picker of the factory's cells (e.g. `F3-10`). If the factory has one cell it is selected automatically (FR-01.3) |
| LOGIN | `Button primary size="lg" block` | Disabled until all three are chosen. The hint line under the form says what is missing: "Pilih nama, factory, dan cell." |

**Pickers.** Each is a `Dialog` over a scrim.
- **Name picker.** A scrolling `List` of rows: name on the left, level `Chip` on the right, check icon on the selected one, A–Z. 14 names today, so no search box (G1). Row height ≥ 52 px.
- **Factory and Cell pickers.** A grid of large buttons (≥ 64 × 52 px), the selected one in `accent`.
- Choosing an item closes the picker. Changing the factory clears the cell.

**Returning user.** After a logout the form starts empty. After LOGIN the choice is remembered only as the session (AC-01.3); it is not pre-filled for the next login, because tablets are shared (BR-09).

**Errors.** `422 USER_NOT_FOUND` / `CELL_NOT_FOUND` from `POST /auth/login`: `Notice` danger above LOGIN with the API's `detail`. No connection and no cached master data: S1 handles it. No connection with cached master data: LOGIN needs the API (it issues the token), so the form shows `Notice` warning "Login butuh koneksi. Hubungkan Wi-Fi, lalu coba lagi." and LOGIN is disabled while offline. A PSI who is already logged in is unaffected (the 30-day token, doc 04 §2).

**Satisfies.** FR-01, AC-01.1…01.4, BR-09.

## 8. S3 — Home

**Purpose.** Pick a PO, see this session's results and ALL DEFECT, start defect input, take photos, export and submit.

### 8.1 Structure

Home and the Inspection screen show **BALANCE CHECKING** for the selected PO. The starting quantity is Qty Order. Each prior Submit PO reduces it by that submission's Qty Inspection, including quantities from other tablets. A tablet uses its last synced history and counts its queued submissions while offline.

```
┌ Header ───────────────────────────────────────────────────────────────┐
│ [PO INFO STRIP: PO Number · Artikel · Model · Destination · Factory/Cell · Partial]   [Nama + level] [outbox] [⚙] │
├ PO List ─────┬ ALL DEFECT ─────────────────────────┬ Results box ─────┤
│ PO rows      │ rows: no, name, chip, areas, qty, Foto │ Qty PO Order     │
│ …            │ (Foto warning Notice)                  │ Qty Inspection … │
│ [ + ]        │                                        │ Pass Rate (RFT)  │
├──────────────┴────────────────────────────────────────┴──────────────────┤
│ [ INSPECTION ]            [EXPORT PDF] [EXPORT EXCEL] [ SUBMIT PO ]       │
│ [                        HAPUS DATA DEFECT                              ] │
└───────────────────────────────────────────────────────────────────────────┘
```

| Region | Components | Content |
|---|---|---|
| Info strip | layout container; `Chip`; `Button size="sm"` | Labelled values (label in `caption`, value in `body`/`mono`): PO NUMBER (`mono`), ARTIKEL, MODEL, DESTINATION, FACTORY/CELL (`F3-10`). When PO PARTIAL is set, an extra value "PARTIAL" shows `P1 · 1.200 dari 10.002` followed by `UBAH PARTIAL` (`Button secondary size="sm"`). When it is not set, `UBAH PARTIAL` is replaced by a `Button secondary size="sm"` "PO PARTIAL" that opens S5 empty (U9). Beside it, in the same cell, **LIHAT SHAS** (`Button secondary size="sm"`, ADR-028) opens S10 (§14a); its states are below. Sharing the cell keeps the strip at its height in Compact (915 × 412). With no PO selected every value is "-" and neither button is shown. |
| Account area | text, `CountBadge`, `Icon gear` | PSI name and level `Chip`; the Offline chip (G11); a `CountBadge` with the number of waiting submissions beside the gear; the gear button (≥ 44 px, accessible label "Pengaturan") opens S9 |
| PO List | `Pane`, `POListItem`, `Button` | Title "PO LIST". One `POListItem` per PO (number, "model · destinasi", defect count badge, accent line "Inspeksi berjalan · REWORK" when active). The selected row is `accent`. A round + `Button` (accessible label "Tambah PO") is fixed at the bottom of the column and opens S4. The list scrolls above it. |
| ALL DEFECT | `Pane`, `Top5Row`, `Notice` | Title "ALL DEFECT". See 8.3 |
| Results box | `Pane`, `StatRow` ×9, `Notice` | Qty PO Order, Qty Inspection, Qty Defect, Qty A-Grade, Qty B-Grade, INSPECTION REWORK QTY, REWORK AND APPROVED, Defect Rate, Pass Rate (RFT). Labels exactly as in doc 00. Defect Rate uses `tone="bad"` above 5,0% (U3); Pass Rate has no tone. **PSI lv.2 (ADR-021):** QTY INSPECTION is counted from NO DEFECT and ended inspections; its `StatRow` is not tappable, shows the count from `0`, Qty A-Grade shows the NO DEFECT pairs (tapped or set in S6a, ADR-023) and the rates are calculated as soon as one pair is counted (`0,0%` before); the Qty Inspection `Notice warning` appears when the pairs exceed a partial lowered afterwards ("QTY INSPECTION melebihi partial {max} pasang. Ubah partial sebelum SUBMIT PO."). **PSI lv.1: QTY INSPECTION is entered by the PSI (FR-15, ADR-019):** its `StatRow` is tappable (`onClick`, U20) when a PO is selected and opens S5b; it shows "—" with the hint "Ketuk untuk isi" only while empty, otherwise the entered value (also when not valid, then with `tone="bad"`). Qty Defect and Qty B-Grade always show the recorded findings. While Qty Inspection is empty or not valid (BR-10), Qty A-Grade shows `0` and Defect Rate and Pass Rate show `0,0%` (display fallbacks, ADR-019 decision 7; Defect Rate then has no `bad` tone), a `Notice warning` under the rows says why (§15), and SUBMIT PO's check blocks (§13.1). |
| Bottom row | `Button` | INSPECTION (`secondary size="lg"`, the widest), EXPORT PDF and EXPORT EXCEL (`secondary`, `download` icon), SUBMIT PO (`primary size="lg"`). SUBMIT PO is the single `primary` on the screen. Under them, across the full width, HAPUS DATA DEFECT (`danger`, added 10 Nov 2026, §8.4); disabled while no PO is selected or its open session has no recorded event. |

Stacked: the info strip wraps to two rows; the PO list becomes a horizontal strip of `POListItem`s (each ≥ 44 px high) with the + at the end; the results box becomes a 2-column grid; the bottom row becomes a fixed `BottomBar` with INSPECTION and SUBMIT PO, and the two export buttons move into a row above the results. HAPUS DATA DEFECT stays a full-width row under INSPECTION and SUBMIT PO.

The Results box has **INSPECTION REWORK QTY** and **Qty B-Grade** editors for both levels before SUBMIT PO. End the active inspection to edit quantities. Choose an Area, Defect and Area Soiling where applicable, then enter the corrected count for that selection on the `NumberPad`. The dialog previews the new total. Each added unit records a completed pair with the chosen defect, up to the available quantity in the PO or partial. Reducing REWORK removes the latest matching pairs and all their findings. Reducing B-GRADE removes the latest matching findings and removes a pair when its final finding is removed. Any photo still used by another finding stays with the PO.

**REWORK AND APPROVED** opens S5c for both levels. The approval row is disabled while no PO is selected, or while rework is 0 and the entered value is valid (empty or 0); show "Belum ada inspeksi REWORK." then. A not-valid value keeps the row tappable, also at 0 rework, so the PSI can open the number pad and save 0 or empty (§8.2). Empty shows "—" / "Ketuk untuk isi" when enabled and is sent as 0. An entered value stays visible even when not valid, with `tone="bad"` and the warning in §15; never clamp it after UNDO or a REWORK quantity correction.

**LIHAT SHAS** (ADR-028, both levels). The button reads the SHAS stored on the tablet (doc 03 §4.12) and never waits for the network before it answers:

| State of the selected PO | LIHAT SHAS |
|---|---|
| PDF downloaded | Enabled; opens S10 at once, online or offline |
| Not downloaded yet, online, not known to be without SHAS | Enabled; opens S10, which shows "Memuat SHAS…" while it downloads |
| Known to be without SHAS (no mapping or no PDF yet) | Disabled; hint line under the info strip "SHAS belum tersedia untuk PO ini." |
| Not downloaded, offline | Disabled; hint line "SHAS belum diunduh. Sambungkan Wi-Fi." |

The hint line is `caption` text in the info strip, shown only while the button is disabled (G8).

### 8.2 States

| State | What shows |
|---|---|
| **No PO yet** | PO list empty. ALL DEFECT pane: title "Belum ada PO", hint "Tekan tombol + di PO List untuk menambahkan PO." Results box: values "—"/0 greyed; the QTY INSPECTION row is not tappable. INSPECTION, EXPORT PDF, EXPORT EXCEL, SUBMIT PO disabled (G8: the hint above explains). |
| **PO selected, empty session** | ALL DEFECT: "Belum ada defect" and "Tekan INSPECTION untuk mulai input." (AC-05.2). PSI lv.2: Qty Inspection `0` (counted, ADR-021). PSI lv.1: Qty Inspection "—" (tap to enter), Qty Defect and Qty B-Grade 0, Qty A-Grade 0, rates `0,0%`. SUBMIT PO is enabled (its check explains, see 8.6). EXPORT PDF and EXPORT EXCEL are enabled only once the PO has a sealed submission (8.5). |
| **Qty Inspection entered and valid (BR-10)** | The original results are calculated; Qty A-Grade = Qty Inspection − Qty Defect; Defect Rate + Pass Rate = 100%. A session with Qty Inspection and no defects is valid (Pass Rate 100,0%). |
| **Qty Inspection not valid** | Happens when more findings are recorded, or a smaller partial is saved, after the value was entered (AC-15.3); recording is never blocked. The entered value stays (`tone="bad"`), the app never raises it; Qty Defect and Qty B-Grade show the findings; Qty A-Grade `0`, rates `0,0%`; the `Notice warning` names the limit. |
| **No valid Qty Inspection possible** | Qty Defect is above the partial quantity / Qty Order. As the row above; the notice says the findings or the partial must be corrected. No finding is deleted by the app. |
| **REWORK AND APPROVED not valid** | UNDO has lowered INSPECTION REWORK QTY below the entered value. Keep the value with `tone="bad"`; show "REWORK AND APPROVED melebihi INSPECTION REWORK QTY. Ubah angkanya sebelum SUBMIT PO." SUBMIT PO's check refuses it (§13.1). The row stays tappable while the value is not valid, also when rework reaches 0: S5c then opens with max 0 so the PSI can save 0 or empty. |
| **Session with data** | Values and ALL DEFECT as in 8.3. |
| **Inspection active on this PO** | The PO row shows "Inspeksi berjalan · REWORK" or "… · B-GRADE". A `Notice warning` above the bottom row: "Inspeksi berjalan. Lanjutkan di INSPECTION atau selesaikan dengan END INSPECTION." INSPECTION label is unchanged. SUBMIT PO stays enabled but its check blocks it (8.6). |
| **Another PSI's data** | Never shown (BR-09, AC-02.3). Another user's POs and sessions are invisible. |
| **Another factory or cell** | A login with another factory or cell shows an empty PO list and no session; the POs and sessions of the first factory and cell come back on a later login there (AC-02.4, ADR-021). |
| **Offline** | Offline chip in the header. Nothing on Home is disabled; S4's PO search needs a connection (8.4). |

### 8.3 ALL DEFECT

Tap **QTY DEFECT** in the edit dialog to change the number of findings for the selected inspection type, mapped defect and soiling area. The number pad previews the updated row total. PSI lv.1: added findings stay on the selected pair. PSI lv.2 (ADR-029): each added finding is a new completed pair of the row's inspection type with that defect, up to the PO's maximum (the number pad stops there), and not while an inspection is active. Reductions remove the latest matching findings and remove a completed pair if its last finding is removed.

Each row offers an edit button for the open PO session. If a row contains several findings, select the finding to correct. The dialog can change the mapped defect, area, soiling area or inspection type, and confirms before removing the selected finding. Changing REWORK or B-GRADE changes the type of the whole pair. Removing the last finding of a completed pair also removes that pair from the inspection counts. PSI lv.1 keeps its manually entered Qty Inspection. The photo is discarded when its last finding is removed or changed to another defect.

One `Top5Row` per distinct DEFECT_ID (the reusable component name stays); no five-row limit, with scrolling inside the pane. Each row: number, defect name (exact), classification `Chip`, the areas it was found in (comma-separated, "VAMP, TOE BOX"), quantity, and for PSI lv.2 a photo control. Order and ties: AC-05.1 (quantity; ties by CRITICAL › MAJOR › MINOR, then first recorded).

| Photo control (`PhotoButton`) | When | Tap |
|---|---|---|
| none (column hidden, `photo` prop omitted) | PSI lv.1 | — (AC-10.6) |
| `state="required"` (dashed, danger, "Foto") with the word "Foto wajib" beside or under the name | PSI lv.2, no photo yet (AC-10.3) | Opens the camera (S7a) |
| `state="attached"` (thumbnail with check) | PSI lv.2, photo attached | Opens the photo viewer (S7b) |

A `Notice warning` under the table for PSI lv.2 when defect photos are missing: "N foto belum ada. PSI lv.2 wajib melampirkan foto pada setiap defect sebelum SUBMIT PO." Pluralisation: always "N foto".

A photo belongs to DEFECT_ID, not a rank. Every defect with a finding remains in this pane and keeps its photo when the ranking changes (AC-10.4). A defect whose findings are completely undone is left out of submission and export photos.

### 8.4 PO list interactions

- **Select** a PO: tap its row. The info strip, ALL DEFECT, results and Defect screen all follow the selection (AC-03.3). The selection is remembered across restarts.
- **Add**: + opens S4.
- **Remove** (Should, AC-03.4): long press (600 ms) on a PO with no open session → `Dialog` "Hapus PO dari list?" with the PO number, buttons BATAL and HAPUS (`danger`). A PO with an open session (any recorded defect, any started inspection, a Qty Inspection entered, a photo, or a partial set after data exists) does not respond to a long press; no dialog.
- After SUBMIT PO the PO stays in the list with an empty session (AC-04.2), so the PSI can keep inspecting it.
- **HAPUS DATA DEFECT** (PRD AC-04.3, added 10 Nov 2026): clears the selected PO's open session. Tap → `Dialog` "Hapus data Defect?" with the body "Semua data input inspeksi PO {PO} akan dihapus: data Defect, Rework/Grade B, dan QTY INSPECTION kembali kosong. Data yang sudah di-SUBMIT PO tidak terpengaruh.", buttons BATAL and HAPUS (`danger`). BATAL or the scrim closes it and changes nothing. HAPUS deletes every event of the open session (defect findings, REWORK / B-GRADE starts, NO DEFECT taps and set totals, QTY INSPECTION and REWORK AND APPROVED entries) and its photos; Home then shows the empty-session state of §8.2. The PO stays in the list with its partial; sealed submissions in the outbox, and so the exports, are untouched (BR-07). There is no UNDO for it.

### 8.5 Export

EXPORT PDF / EXPORT EXCEL create the file on the tablet from the selected PO's **sealed submission**: its newest item in the outbox, exactly the payload and photos SUBMIT PO stored (FR-12, doc 03 §4.6; changed 10 Nov 2026, before this the files came from the open session). Input made after SUBMIT PO goes into the new open session and is not in the file until the next SUBMIT PO. Both work offline, read the outbox only and change nothing: neither the outbox item nor the open session (AC-12.4). The outbox item stays on the tablet for 7 days after it was sent (doc 03 §4.6), so the export is possible while it is there.

| Case | Behaviour |
|---|---|
| No sealed submission for the PO (never submitted, or no PO selected) | EXPORT PDF and EXPORT EXCEL are disabled (`--disabled`); a tap does nothing. |
| Normal | The file is saved through the system save dialog (`showSaveFilePicker`) where the browser has one, otherwise downloaded to the download folder. Toast "File dibuat: PSI_0903359388_20261016.pdf". Sharing through the Android share sheet (`navigator.share`) is **deferred** (decided at T1.6, 19 Oct 2026): the PSI shares the downloaded file from the Downloads app. |
| PSI lv.2 defect photos | Checked at SUBMIT PO (§13.1, BR-04), not at export: a sealed submission always has its required photos, so export never opens "Foto belum lengkap". The file carries the photos stored with the submission. |
| Submission without defects | Allowed. The file shows its figures (zeros where nothing was counted) and "Belum ada defect." |
| Corrected by an admin, correction received (ADR-024, doc 03 §4.11) | The file is made from the correction: its figures, PO, PSI, Factory/Cell, findings, photos and inspection date (file name too). PDF: the line "DIKOREKSI ADMIN · REVISI {n} · {dd MMM yyyy HH:mm}" under the title. Excel: Part I gets a third row, label "Correction", value "Revisi {n}, {dd MMM yyyy HH:mm}". The reason is not printed. A correction not yet received: the file is the sealed submission, unmarked. |
| Export fails (storage full, write error) | Toast error "File gagal dibuat. Coba lagi." Closed save dialog: no toast. |

**Excel layout** (one sheet, values only; `write-excel-file`). Title "PSI Inspection Report". Follow `reference/excel-format/excel-template.xlsx` and the user-confirmed layout of 30 Oct 2026. As in the template, every table cell has a thin black border and the part headings and the Defect Findings List header row are bold on a light-gray fill (`#D9D9D9`, document styling, not a UI token); the title row has no border:

1. **Part I: General Data** — Date, PSI Name.
2. **Part II: KPI Summary** — Inspected Qty, Inspected Qty (Including Rework), Rejected Order Qty (ADR-022 decision 7's Rejected Qty), RFT %, Defect %, Not Reworkable Defect Qty, Not Reworkable Defect %, Total Approved Qty, in that order.
3. **Part III: Daily Inspection Summary** — the template's vertical label/value block (rows 25–37; labels in column A, values in B), for one PO session: PO NO, Model Name, Qty Order, Destination, Offered Lot Qty, Inspected Qty, Inspected Qty (Including Rework), Approved Qty, Rejected Qty, Rework and Approved, Pairs Not Reworkable & Not Shippable (B&C Grade), Balance Rework, Balance Qty, in that order. The template's wide legacy table (rows 20–23) and example numbers are not copied.
4. **Defect Findings List** — No / Defect / Severity (MINOR, MAJOR, CRITICAL) / Qty / % of QTY INSPECTION. Every defect in ranking order, grouped by DEFECT_ID; no defect code (`ctq_code` is not unique and is not on the tablet).

**PDF layout.** Company mark and title "PSI INSPECTION REPORT" on every page; "DATE INSPECTION" uses the submission's WIB inspection date instead of "DICETAK" or export time. Include PO info (PARTIAL as it was at SUBMIT PO), PSI name and level, Factory/Cell of the submission, results including INSPECTION REWORK QTY and REWORK AND APPROVED, then all defects (No / Defect / Severity / Area / Qty / % of QTY INSPECTION) and all photos of the submission's finding defects in ranking order, each once with its defect name. No Foto column; PSI lv.1 has no photos. The PDF creator is "PSI Inspection Report".

PDF shows **BALANCE CHECKING** in the PO information and Excel shows **Balance Checking** in Part III. This quantity is the PO balance before the exported submission minus that submission's Qty Inspection. Excel's **Balance Qty** reports the remaining quantity of the offered lot.

Both files use `PSI_<PO>_<yyyyMMdd>.pdf` / `.xlsx`, with the sealed submission's inspection date: the WIB date of its `sealedAt`, the same value the server stores as `inspection_date` (doc 02 §4.1, AC-12.3). This date supplies Excel Part I Date, PDF DATE INSPECTION and the file name, never the export time. One sealed submission per file, generated entirely on the tablet; its figures are calculated from the submitted counts and findings with the same rules as Home. Every figure follows PRD FR-12 / ADR-022 decision 7, including the level-specific Inspected Qty (Including Rework); no template sample values or formulas. A submission sealed before ADR-022 has no REWORK AND APPROVED; the files show it and the figures that depend on it as `0` / `0,0%` (decided 10 Nov 2026; the admin app keeps "—" for the stored NULL), and include only its stored photos; never recalculate stored counts.

### 8.6 SUBMIT PO

Described in S8 (section 13). Home only starts it.

**Satisfies.** FR-03 (list), FR-04, FR-05, FR-10, FR-11 (entry), FR-12, FR-02 (gear), AC-01.2, AC-03.2, AC-03.3, AC-04.1, AC-04.2, AC-04.3, AC-05.1, AC-05.2.

## 9. S4 — Add PO dialog (with PO PARTIAL)

**Purpose.** Add a PO to the list, optionally as a partial shipment (FR-03, ADR-013).

`Dialog title="Tambah PO"`, regular width on a tablet; the dialog body scrolls inside the viewport.

### 9.1 Parts, top to bottom

1. **PO NUMBER picker.** `SelectField mono` (placeholder "PO NUMBER"). Tapping opens the picker panel inside the dialog:
   - A search box (the only keyboard in the app, G1): `inputmode="numeric"` is **not** forced, because the search also matches article and model; use `type="search"`, placeholder "Cari PO, artikel, atau model". Autofocus when the panel opens.
   - Results appear after 3 characters, at most 20, from `GET /pos` (FR-03.2). Each result is a row: PO number in `mono`, and "model · destinasi" below. A PO already in the list is disabled with the suffix " · sudah di list" (AC-03.1).
   - States: fewer than 3 characters "Ketik minimal 3 karakter"; searching "Mencari…"; no result "PO tidak ditemukan"; offline `Notice warning` "Cari PO butuh koneksi. Hubungkan Wi-Fi, lalu coba lagi." (AC-13.3); error `Notice danger` with the API `detail`.
   - Choosing a result closes the panel and fills the PO NUMBER field.
2. **Details grid** (read-only, two columns): PO Number, Artikel, Model, Destination, Qty Order (id-ID), PODD, CRD (dates as `dd MMM yyyy`). Before a PO is chosen each value shows ":" in `ink-3`.
3. **PO PARTIAL** — `CheckboxRow label="PO PARTIAL" sub="Kirim sebagian dari Qty Order"`, off by default. Disabled until a PO is chosen.
4. **When ticked** the following appear directly below, in this order:
   - `Stepper label="Partial ke" format={v => 'P'+v} min=1 max=99`, starting at P1.
   - `NumberPad label="Qty partial" unit="PASANG" max={Qty Order}`, empty, hint "Masukkan jumlah pasang, 1 sampai {Qty Order}".
5. **ADD TO PO LIST** — `Button primary size="lg" block`. Disabled until a PO is chosen; with PO PARTIAL ticked, also disabled until the quantity is 1…Qty Order. The reason is visible: the NumberPad message ("Minimal 1 pasang", "Maksimum 10.002 pasang") or the hint (G8). Label is "ADD TO PO LIST".

In Regular layout the Stepper and NumberPad sit side by side (two columns) so the dialog does not need to scroll; in Stacked they stack.

### 9.2 Behaviour

- The quantity is a digit string; the NumberPad enforces: no leading zeros, at most 9 digits, readout formatted `1.200`. A value of 0 or above Qty Order turns the readout border to `danger` and shows the message; ADD TO PO LIST stays disabled (AC-03.6).
- Unticking PO PARTIAL hides the Stepper and NumberPad and discards their values.
- ADD TO PO LIST adds the PO at the top of the list, selects it, closes the dialog, and shows the toast "PO ditambahkan". With a partial, the Home info strip shows `P1 · 1.200 dari 10.002` (AC-03.7 happens later, at SUBMIT PO).
- A PO's details (Qty Order, article, model, destination, PODD, CRD) are stored on the tablet at this moment (AC-13.3).
- Closing the dialog before adding discards everything.

**Satisfies.** FR-03.1…03.5, AC-03.1, AC-03.5 (the PO number is shown and stored as text with its leading zero or prefix), AC-03.6, NFR-02, ADR-013.

## 10. S5 — Partial dialog (UBAH PARTIAL)

**Purpose.** Change or remove the partial of the selected PO before the next SUBMIT PO (FR-03.6).

`Dialog title="PO Partial"`. Same three parts as S4 steps 3–4: `CheckboxRow`, then `Stepper` and `NumberPad`, pre-filled with the current partial. Buttons: BATAL (`secondary`) and SIMPAN (`primary`).

- Unticking and SIMPAN removes the partial; the info strip returns to the "PO PARTIAL" button (U9).
- SIMPAN is disabled when the box is ticked and the quantity is invalid (same messages as S4).
- The partial can be changed at any time, also with data in the session; it is read at SUBMIT PO (AC-03.7).
- After a submit the partial **stays** for the PO's next session, because a partial shipment is usually inspected in several rounds (U10). The PSI changes it with UBAH PARTIAL when the next partial starts.

**Satisfies.** FR-03.6, AC-03.6, AC-03.7.

## 10b. S5b — Qty Inspection dialog (added 27 Oct 2026, ADR-019; PSI lv.1 only since ADR-021)

**Purpose.** Enter or change the number of pairs inspected in the selected PO's session (FR-15).

Opened by tapping the QTY INSPECTION row of the Home results box (§8.1), or by the button of a Qty Inspection check in S8 (§13.1). `Dialog title="QTY INSPECTION"`, regular width; the dialog is closable.

| Part | Content |
|---|---|
| Context line | "PO 0903359388" and, when set, the partial `P1 · 1.200 dari 10.002` |
| Pad | `NumberPad label="Qty inspection" unit="PASANG" min={min} max={max}`, pre-filled with the current value (empty the first time). `min` = the larger of 1 and the session's Qty Defect (findings); `max` = the partial quantity when PO PARTIAL is set, otherwise Qty Order (BR-10; `qtyInspectionLimits`, doc 03 §5.5) |
| Hint | "Jumlah pasang yang diinspeksi, {min} sampai {max}." With findings recorded, a second line "{n} defect sudah tercatat." When `min` > `max`, instead a `Notice danger` "Jumlah defect ({n}) melebihi {partial / Qty Order} {max} pasang. Perbaiki defect atau partial dulu." and SIMPAN stays disabled |
| Buttons | BATAL (`secondary`) and SIMPAN (`primary`) |

- SIMPAN is disabled while the value is empty or outside `min`…`max`; the NumberPad message says why ("Minimal {min} pasang" / "Maksimum {max} pasang", G8).
- SIMPAN writes one `SET_QTY_INSPECTION` event (doc 03 §4.2) **before** the dialog closes (NFR-05), closes the dialog, updates the results box and shows the toast "Qty Inspection disimpan".
- BATAL, the close button, the scrim or Escape close it and change nothing.
- The value can be changed any number of times until SUBMIT PO, also while an inspection is active. There is no way to clear it back to empty; it is cleared only by SUBMIT PO (AC-15.4).
- UNDO on the Defect screen never changes it (FR-08).

**Satisfies.** FR-15, AC-15.1…15.4, BR-10, NFR-02, NFR-05.

## 10c. S5c — REWORK AND APPROVED dialog (ADR-022, both levels)

Uses the same `Dialog` and `NumberPad` pattern as S5b. Open from the results row only with a selected PO and either INSPECTION REWORK QTY > 0 or a saved value that is not valid (BR-11; then max may be 0 and the PSI can save 0 or empty).

| Part | Content |
|---|---|
| Title | REWORK AND APPROVED |
| Helper | `Pasang rework yang sudah diperbaiki dan lolos inspeksi ulang (maks. <INSPECTION REWORK QTY>)`; replace the placeholder with the current count in id-ID format |
| Pad | `NumberPad`, unit `PASANG`, min 0, max INSPECTION REWORK QTY; pre-filled from the session (empty initially), no device keyboard |
| Actions | BATAL discards the draft; SIMPAN saves a whole number within 0…max or empty to the tablet before closing, including when max is 0 and the stored value is not valid. Empty represents 0 on submission. Out-of-range: SIMPAN disabled and "Maksimum {max} pasang" |
| Persistence | Last saved value survives reload and HOME. Saving changes no defect/inspection UNDO history. After SUBMIT PO the next session starts empty |

UNDO that cancels a REWORK start may lower the maximum below the saved value. Preserve that value, mark it not valid on Home and refuse SUBMIT PO (BR-11); never silently change an entered number.

## 11. S6 — Defect screen

**Purpose.** Record defects tap by tap: start an inspection, choose area → (sub-area for UPPER) → FTW Defect Classification, undo, finish (FR-06…FR-09, ADR-026).

Entered from Home with INSPECTION. Needs a selected PO.

### 11.1 Structure

Regular/Compact:

```
┌ Shoe pane (≈56%) ──────────────────┬ Side (≈44%) ───────────────────────┐
│ [REWORK] [B-GRADE] [NO DEFECT*]    │ Context line: [REWORK]  PO … · Artikel · Model │
│  ┌ Area pane: Trefoil + 10 areas ─┐│ Breadcrumb                           │
│  │ [100][200][300][400][500]      ││ Drill-down list (OptionRow)          │
│  └ [600][1100][1200][1300][1400] ┘│ History (HistoryRow, own header)     │
│ [ END INSPECTION ]                 │ [ BACK ] [ HOME ] [ UNDO ]           │
└────────────────────────────────────┴──────────────────────────────────────┘
```

| Region | Components | Notes |
|---|---|---|
| Command row (above the shoe) | `CommandButton` mode `rework`, `bgrade`, `nodefect` | REWORK and B-GRADE always visible. \*NO DEFECT (`nodefect`) only for PSI lv.2 (ADR-021); the three share the row's width. PSI lv.1 has no NO DEFECT (ADR-019). When the pairs tapped reach the partial quantity / Qty Order (PSI lv.2), a `Notice warning` under the row: "Qty Inspection sudah {max} pasang, maksimum PO ini. Tidak bisa menambah pasang lagi." |
| Area pane | `AreaGrid` (new, ADR-026) in a `Pane` | The grey adidas Trefoil (`design-system/assets/Logo Trefoil Adidas.svg`, decorative, `aria-hidden`, colour from a token, never a hex in the component) above a grid of the **active areas in `sort` order** (10 today), each an `AreaButton`: area code on the first line (mono), area name on the second, ≥ `--tap-min` both ways, `CountBadge` with the defects recorded in that area in the active inspection (FR-07.6). The selected area is `accent`. Disabled (grey) while no inspection is active. |
| END INSPECTION | `CommandButton mode="end"` | Full width under the area pane. |
| Context line | `Chip tone="rework"/"bgrade"`, text | Shows the active type chip, then "PO 0903359388 · Artikel · Model". |
| Breadcrumb | `Breadcrumb` | Path of the current level; the last crumb is current; earlier crumbs are tappable (FR-07.5). |
| Drill-down list | `List` of `OptionRow` | Level-dependent (11.3). |
| History | header row `HistoryRow head`, rows `HistoryRow` | One row per area + sub-area + defect + inspection type (AC-09.2); the row just changed is highlighted and scrolled into view (AC-09.1). The list belongs to the **current inspection** and starts empty at each REWORK / B-GRADE start (ADR-022). **PSI lv.2, no inspection running** (10 Nov 2026): one row No `1`, name "NO DEFECT", path "A-Grade", no classification chip, Qty = the session's NO DEFECT pairs (Qty A-Grade); it flashes on every NO DEFECT tap, every saved total and every UNDO of one, and is hidden while REWORK / B-GRADE runs. **Since ADR-023** the row is always shown for PSI lv.2 with no inspection running, also with Qty `0`, and is a button (`HistoryRow onClick`, a new optional prop: the row renders as a `button`, at least `--tap-min` high, accessible label "Ubah NO DEFECT"); tapping it opens S6a (§11.6), also when the maximum is reached. Empty text: "Belum ada defect tercatat untuk inspeksi ini." for an inspection with no defect yet (PSI lv.1 with no inspection running: the same text). Home keeps the session-wide totals and ALL DEFECT; submitted findings still include every inspection. |
| Bottom bar | `BottomBar` items BACK, HOME, UNDO | In Stacked the bar is fixed to the screen edge with the safe-area inset. |

Stacked: area pane on top (the grid wraps; Trefoil smaller), then command row, END INSPECTION, context, breadcrumb, list, history, bottom bar.

### 11.2 Command states

| Situation | REWORK | B-GRADE | NO DEFECT (PSI lv.2) | END INSPECTION | Area buttons and list |
|---|---|---|---|---|---|
| **No active inspection** | idle | idle | idle | disabled | Area buttons and rows disabled; Trefoil dimmed to half; right panel says "Mulai inspeksi" / PSI lv.1: "Pilih REWORK atau B-GRADE untuk mengaktifkan area dan defect. Pasang tanpa defect tidak perlu ditekan; isi QTY INSPECTION di Home." PSI lv.2: "Pilih REWORK atau B-GRADE untuk mengaktifkan area dan defect, atau NO DEFECT untuk pasang tanpa defect." |
| **REWORK active, no defect** | active | disabled | disabled | disabled | Enabled; hint PSI lv.1 "Catat minimal 1 defect sebelum END INSPECTION.", PSI lv.2 "Pilih 1 defect; inspeksi selesai otomatis." (ADR-029) |
| **REWORK active, at least one defect** | active | disabled | disabled | enabled | Enabled |
| **B-GRADE active, no defect** | disabled | active | disabled | disabled | Enabled; hint as for REWORK |
| **Defect tapped, PSI lv.2** (ADR-029) | idle | idle | idle | disabled | The finding is recorded and the inspection ends in the same tap: the state of "No active inspection"; toast "Inspeksi selesai. 1 defect tercatat" |
| **B-GRADE active, at least one defect** | disabled | active | disabled | enabled | Enabled |
| **NO DEFECT tapped** (PSI lv.2) | — | — | — | — | Records one pair at once (no END INSPECTION); the screen stays in "no active inspection"; toast "No Defect tercatat. A-Grade +1" |
| **Maximum reached** (PSI lv.2, no active inspection) | disabled | disabled | disabled | disabled | The notice of §11.1; defects of an inspection already open can still be recorded; the NO DEFECT history row stays tappable, so the total can be lowered (§11.6) |

BR-05: only one inspection at a time per PO. Starting one: toast "Inspeksi REWORK dimulai" / "Inspeksi B-GRADE dimulai". END INSPECTION: toast "Inspeksi selesai. N defect tercatat"; it is disabled until at least one finding exists in the current inspection (AC-06.3). UNDO of the last defect disables END again; UNDO of the empty start removes a mistaken inspection. Counting follows BR-01 and the shared engine in `packages/shared`; the UI never counts by itself. For PSI lv.2 an ended inspection adds one pair to Qty Inspection (ADR-021). Recording a defect never checks Qty Inspection (ADR-019 decision 6, ADR-021); if a new finding takes Qty Defect above it, Home shows the warning of §8.2.

### 11.3 Drill-down (ADR-026)

Level 0 (no area chosen): the right panel shows the hint "Pilih area" and "Sentuh salah satu area di sebelah kiri. Defect yang tercatat ditandai angka biru."

| Level | Where | Shows | Component |
|---|---|---|---|
| 1 Sub-areas | **Modal** (`Dialog`), for explicit sub-areas such as 300 UPPER | Code, name, number of defects and recorded count. Selecting a sub-area opens its FTW list. BATAL clears the selection. | `Dialog`, `OptionRow kind="nav"` |
| 2 FTW Defect Classification | Right panel | FTW defect name exactly as stored, **description as a second line** when present, FTW code (mono), category `Chip` (MINOR / MAJOR / CRITICAL; none for a defect without category), tap count in the active inspection (accent box) | `OptionRow kind="defect"` |

- An implicit sub-area (same code as its area, doc 02 §3.5) opens the FTW list directly.
- A finding is recorded by tapping its FTW row, including single-defect areas and sub-areas such as 1400 and 360.
- The breadcrumb shows the area and explicit sub-area. Tapping UPPER opens the sub-area modal again.
- The mapped CTQ code and name appear in the tablet history and in the CTQ / Family column of the admin submission detail.
- Tapping another area button replaces the path (and opens the modal for UPPER).
- Tapping a defect row records one finding, flashes the row (`flash`), updates the area count, the history and the Home values, vibrates (G9) and shows the toast "+1 Defect" (REWORK) or "+1 Defect dan B-Grade" (B-GRADE). The list stays open at the same scroll position (AC-07.3, FR-07.3).
- The category is shown, never chosen (BR-03). Defects with the same name are told apart by their description and code; both are always visible on the row and in the history.
- Rows and area buttons are disabled (grey) when no inspection is active.
- Old-catalogue findings of a session started before the switch (ADR-026 decision 8) stay in the history with their stored name and can be undone; their area is shown by its stored name.

### 11.3a S6b — Soiling area modal (ADR-027)

Opens when the PSI taps a defect whose sub-area and CTQ have soiling areas (`soilingMap` of the master document); any other defect is recorded at once as in §11.3.

| Part | Content |
|---|---|
| Title | The defect name and, on a second line, its description and FTW code ("UPPER APPEARANCE : CONTAMINATION (Stains, printing mark)" / "<2 dots, <2mm · 340.01") |
| Body | "Pilih area soiling" and a grid of the soiling areas in `order`, each a button ≥ `--tap-min` both ways with its name and, when > 0, a `CountBadge` of this defect on that soiling area in the active inspection |
| Footer | `BATAL` only |

- Tapping a soiling area records one finding with it, closes the modal and gives the feedback of §11.3 (flash on the defect row, toast "+1 Defect" / "+1 Defect dan B-Grade", vibration). The defect row's count is the sum over its soiling areas.
- `BATAL`, the back gesture or a tap outside close the modal and record nothing.
- The history row of such a finding shows the soiling area after the path: "UPPER › UPPER APPEARANCE · TOE CAP". UNDO removes the last finding, whatever its soiling area.
- Home ALL DEFECT (§8.3) and EXPORT PDF / EXCEL list one row per defect and soiling area ("… CONTAMINATION — TOE CAP"); the rows of one defect share its single photo (ADR-027 decision 4).

### 11.4 BACK, HOME, UNDO

| Button | Behaviour | Message |
|---|---|---|
| BACK | One level up (FTW list → explicit sub-area modal, or no area for an implicit sub-area) skipping levels that were skipped on the way in. At level 0, returns to Home (FR-08). | — |
| HOME | Returns to Home. An active inspection stays active (AC-06.2). | — |
| UNDO | Per FR-08: removes the last defect of the active inspection; right after a PSI lv.2 defect tap ended the inspection, removes that defect and reopens the inspection (ADR-029); with none, cancels the just-started inspection; after NO DEFECT (PSI lv.2), cancels one pair per UNDO, back through the latest consecutive NO DEFECT taps (a REWORK / B-GRADE start ends that run; repeatable since 10 Nov 2026); a NO DEFECT total saved in S6a is one step of that run and UNDO returns to the total before it (ADR-023); otherwise disabled. Never changes an entered Qty Inspection. | "Defect terakhir dibatalkan" / "Inspeksi dibatalkan" / "No Defect dibatalkan" / "Perubahan No Defect dibatalkan" (AC-08.1) |

UNDO is disabled (grey) when it has nothing to undo; the history list makes the reason visible. UNDO never reaches an inspection ended with END INSPECTION; only the PSI lv.2 inspection its own defect tap just ended (ADR-029).

### 11.5 Persistence

Every tap is written to the tablet's event list before the screen confirms (NFR-05, doc 03 §4.2). Reloading or closing the app returns to the Defect screen with the same inspection, area path and list position at the area level (AC-06.2).

### 11.6 S6a — NO DEFECT dialog (PSI lv.2, ADR-023)

**Purpose.** Set the session's NO DEFECT total (Qty A-Grade) at once instead of tapping NO DEFECT pair by pair (FR-09, AC-09.3).

Opened by tapping the NO DEFECT history row (§11.1) while no REWORK / B-GRADE inspection runs; never shown to PSI lv.1. Same `Dialog` and `NumberPad` pattern as S5b / S5c; the dialog is closable.

| Part | Content |
|---|---|
| Title | NO DEFECT (A-Grade) |
| Context line | "PO 0903359388" and, when set, the partial `P1 · 1.200 dari 10.002` |
| Pad | `NumberPad label="Jumlah pasang tanpa defect" unit="PASANG" min={0} max={max}`, pre-filled with the current total (`0` when none); `max` = the partial quantity when PO PARTIAL is set, otherwise Qty Order, minus the REWORK and B-GRADE pairs counted (doc 03 §4.2, `setNoDefect`); no device keyboard |
| Hint | "Maksimum {max} pasang" |
| Buttons | BATAL (`secondary`) and SIMPAN (`primary`) |

- Above `max`: the NumberPad message "Melebihi maksimum {max} pasang" and SIMPAN disabled. Empty is saved as 0.
- SIMPAN writes one `SET_NO_DEFECT` event (doc 03 §4.2) **before** the dialog closes (NFR-05), closes the dialog, flashes the NO DEFECT row, updates the Home figures and shows the toast "No Defect diubah menjadi {n}" (`n` in id-ID format). An unchanged value closes the dialog and writes nothing, with no toast.
- The value is the new total: later NO DEFECT taps add one each to it. UNDO takes the total back to its value before the save (§11.4).
- When the maximum is already exceeded (the partial was lowered), the pad still opens with the current total and the hint shows the maximum, so the PSI can lower it.
- BATAL, the close button, the scrim or Escape close it and change nothing.

**Satisfies.** FR-06, FR-07, FR-08, FR-09, AC-06.1…06.3, AC-07.1…07.3, AC-08.1, AC-09.1…09.3, BR-01, BR-03, BR-05, BR-08.

## 12. S7 — Photos (PSI lv.2)

### 12.1 S7a — Take a photo

Tap `PhotoButton` (required/add) on an ALL DEFECT row → `Dialog title="Foto defect"` (ADR-023) with the defect's classification `Chip` and name and two full-width buttons: **Ambil Foto** (`Button secondary block`, camera icon) opens the tablet camera through `<input type="file" accept="image/*" capture="environment">`; **Pilih dari Galeri** (`Button secondary block`, no icon: the icon set has no gallery icon) opens the gallery or file picker through `<input type="file" accept="image/*">` (no `capture`). BATAL, the close button, the scrim or Escape close the menu and change nothing. No custom camera or gallery UI (risk R8: verify both on the Redmi Pad 2).

After the photo returns:
1. The app resizes it to ≤ 960 px on the long edge and re-encodes as JPEG ≤ 500 KB (AC-10.1; API accepts ≤ 1 MB without re-encoding) and stores it with the session (AC-10.2). The `PhotoButton` becomes `attached`.
2. Toast "Foto tersimpan".
3. If the camera or the gallery is cancelled, nothing changes.
4. If the image can't be decoded (for example HEIC), toast error "Foto tidak bisa dibaca. Pilih foto JPG atau PNG." and the button stays as it was (AC-10.7).
5. If processing fails otherwise or storage is full, toast error "Foto gagal disimpan. Coba lagi." and the button stays as it was.

A gallery photo is not checked for its date (ADR-023 decision 9).

### 12.2 S7b — View a photo

`Dialog wide title="Foto defect"` showing the classification `Chip` and defect name, the photo, and two buttons: GANTI FOTO (`secondary`, camera icon; opens the same Ambil Foto / Pilih dari Galeri menu as §12.1 and replaces the photo, AC-10.5) and HAPUS (`danger`). HAPUS asks nothing more: it removes the photo and returns the row to "Foto wajib", toast "Foto dihapus". If removing fails, toast error "Foto gagal dihapus. Coba lagi." and the photo stays (confirmed 19 Oct 2026).

**Satisfies.** FR-10, AC-10.1…10.7, BR-04.

## 13. S8 — SUBMIT PO

**Purpose.** Seal the selected PO's session and send it (FR-11).

### 13.1 Step 1 — checks

Run on tap of SUBMIT PO, in this order; the first failure stops with a blocking `Dialog role="alertdialog"` (must answer, one button `Mengerti` or the action below):

| Check | Dialog title | Body | Button |
|---|---|---|---|
| No PO selected | (button disabled on Home) | — | — |
| An inspection is active | "Inspeksi masih berjalan" | "Selesaikan inspeksi dulu (END INSPECTION)." | `Ke INSPECTION` (goes to S6) |
| PSI lv.2: no pair counted (ADR-021) | "Belum ada pasang diinspeksi" | "Tekan NO DEFECT untuk pasang tanpa defect, atau REWORK / B-GRADE untuk pasang dengan defect, sebelum SUBMIT PO." | `Ke INSPECTION` (goes to S6) |
| PSI lv.2: pairs above a partial lowered afterwards (ADR-021) | "QTY INSPECTION terlalu besar" | "QTY INSPECTION {q} pasang melebihi partial {max} pasang. Ubah partial." | `Mengerti` |
| Qty Defect above the partial quantity / Qty Order (no valid Qty Inspection), whether Qty Inspection is empty or entered | "Defect melebihi jumlah pasang" | "{n} defect tercatat, melebihi partial {max} pasang. Perbaiki defect (UNDO) atau partial." (or "… melebihi Qty Order {max} pasang. Perbaiki defect (UNDO).") | `Mengerti` |
| Qty Inspection is empty (limits feasible) | "QTY INSPECTION belum diisi" | "Isi jumlah pasang yang diinspeksi sebelum SUBMIT PO." | `Isi QTY INSPECTION` (opens S5b) |
| Qty Inspection below Qty Defect | "QTY INSPECTION kurang" | "QTY INSPECTION {q} pasang, tetapi {n} defect sudah tercatat. Minimal {n} pasang." | `Ubah QTY INSPECTION` (opens S5b) |
| Qty Inspection above the partial quantity / Qty Order | "QTY INSPECTION terlalu besar" | "QTY INSPECTION {q} pasang melebihi partial {max} pasang." (PO PARTIAL set) or "QTY INSPECTION {q} pasang melebihi Qty Order {max} pasang." | `Ubah QTY INSPECTION` (opens S5b) |
| REWORK AND APPROVED above INSPECTION REWORK QTY | "REWORK AND APPROVED tidak valid" | "REWORK AND APPROVED melebihi INSPECTION REWORK QTY. Ubah angkanya sebelum SUBMIT PO." | `Ubah REWORK AND APPROVED` (opens S5c, also at 0 rework, to save 0 or empty) |
| PSI lv.2 and defect photos missing | "Foto belum lengkap" | "PSI lv.2 wajib menambahkan foto pada setiap defect. Belum ada foto untuk:" + the list of defect names | `Lengkapi foto` |

The four PSI lv.1 Qty Inspection rows follow one shared rule, `checkQtyInspection` (doc 03 §5.5), in the order IMPOSSIBLE → EMPTY → BELOW → ABOVE (decided 28 Oct 2026): when no value can be valid, asking the PSI to enter one would not help, so the impossible limits are reported first. The Home notice (§8.2) and S5b (§10b) use the same order. A blocked SUBMIT PO seals nothing, and no finding is deleted or changed by the app.

### 13.2 Step 2 — confirmation

`Dialog title="Submit PO"` with a summary (`StatRow` list): PO, Partial (if set, `P1 · 1.200 dari 10.002`), Qty Inspection, Qty Defect, Qty A-Grade, Qty B-Grade, INSPECTION REWORK QTY, REWORK AND APPROVED, Defect Rate, Pass Rate (RFT), and "Foto" with the number of photos (lv.2 only). Buttons: BATAL (`secondary`) and KIRIM (`primary`). The dialog is closable; BATAL closes it, nothing changes.

### 13.3 Step 3 — after KIRIM

The session is sealed in one transaction on the tablet (doc 03 §4.6) and the PO starts a new empty session at once; Home shows zeros (AC-04.2). The partial, if any, is kept (U10). Then the outbox sends in the background.

| Result | What the PSI sees |
|---|---|
| Sent immediately (`201`/`200`) | Toast "PO terkirim 14:32" |
| Offline, `429`, `503`, `5xx`, timeout (no answer within 60 s) | Toast "Tersimpan. Menunggu koneksi." The header shows the waiting count (G11). The tablet resends by itself (doc 04 §5). |
| Rejected (`409`, `413`, `422`) | The item stays in the outbox as "Gagal" with the reason in S9, and a toast error "Pengiriman PO {no} gagal. Lihat Pengaturan." (AC-11.4). No automatic resend. |

Home never blocks on the result. The PSI can start the next round on the same PO immediately. Online, the toast "Sedang dikirim." shows at once after KIRIM and is replaced by the result's toast when the first attempt ends; offline (`navigator.onLine` false) the toast is "Tersimpan. Menunggu koneksi." at once (decided 22 Oct 2026). The "gagal" toast also shows when a background attempt of the PSI's own submission is refused.

**Satisfies.** FR-11, AC-11.1…11.4, BR-04, BR-06.

## 14. S9 — Menu (gear)

`Dialog title="Pengaturan"` (anchored to the gear on Regular; centred otherwise). From top to bottom:

1. **Akun** — name, level `Chip`, "Factory/Cell F3-10".
2. **Pengiriman** — the outbox list: one `OutboxItem` per submission of the logged-in PSI (U14) (PO, time `HH:mm`, status Menunggu / Mengirim / Terkirim / Gagal, and the reason for Gagal; for Menunggu the last attempt, "Dicoba terakhir {HH:mm}", shown once the sender has recorded one). Newest first. "Terkirim" items stay for 7 days (doc 04 §5), then leave the list. Empty: "Tidak ada pengiriman." (AC-11.3). `Gagal` items also show the hint "Hubungi admin dengan nomor PO ini." A Terkirim item with a received correction (ADR-024) also shows a `Chip` "Dikoreksi admin" and the line "Dikoreksi admin {dd MMM HH:mm} · {reason}" (reason in full, wrapping); opening Pengaturan runs a correction check when online (doc 03 §4.11), and the list updates when it finishes.
3. **Data** — "Data master diperbarui {dd MMM HH:mm}" (AC-13.4).
4. **LOGOUT** — `Button danger block` at the bottom (FR-02).

LOGOUT: if the user has POs with an open session, a blocking `Dialog` (must answer) "Keluar?" says "{N} PO belum disubmit. Data tetap tersimpan di tablet ini untuk {name}." with BATAL and LOGOUT (`danger`) (AC-02.2). With none, LOGOUT acts at once. After logout: S2. Waiting submissions keep being sent with the author's token (doc 04 §2).

**Satisfies.** FR-02, AC-02.1…02.3, AC-11.3, AC-13.4.

## 14a. S10 — SHAS viewer (ADR-028)

`Dialog wide title="SHAS"`, sized by the app to the whole screen (a layout container, tokens only). From top to bottom:

1. **Head**: the PO number (`mono`), the Service Identifier and the file name (wrapping, never cut), and the close button (`Icon close`, accessible label "Tutup").
2. **Page**: the current page drawn to the width of the viewer; when zoomed it scrolls inside the viewer, never the screen.
3. **Bar** (`Button secondary size="sm"`, each ≥ 44 px): SEBELUMNYA, "Halaman {n} dari {total}", BERIKUTNYA, PERKECIL, "{zoom}%", PERBESAR. SEBELUMNYA is disabled on page 1, BERIKUTNYA on the last page; zoom steps 100 %, 150 %, 200 %, 300 %, PERKECIL disabled at 100 %, PERBESAR at 300 %. The viewer opens on page 1 at 100 %.

States: **loading** "Memuat SHAS…"; **failed** `Notice danger` "SHAS gagal dimuat. Periksa Wi-Fi, lalu coba lagi." with COBA LAGI (online download failed) or "File SHAS tidak bisa dibuka. Hubungi admin." (the stored PDF cannot be read); **no SHAS** (the API answered `SHAS_NOT_FOUND` during loading) "SHAS belum tersedia untuk PO ini." and the viewer stays open until closed. The close button, the scrim, Escape and the Android back gesture close it. Nothing is recorded in the session (AC-18.5). An admin's newer PDF replaces the shown one only the next time S10 opens.

**Satisfies.** FR-18, AC-18.1…18.6.

## 15. Copy catalogue

Exact texts beyond those quoted above, so that the coding agent does not invent them.

| Where | Text |
|---|---|
| Brand subtitle | Input defect tanpa keyboard |
| Login hint | Pilih nama, factory, dan cell. |
| Offline chip | Offline |
| Master data failure | Data awal belum bisa diunduh. Periksa Wi-Fi, lalu tekan RETRY. |
| Add PO — short query | Ketik minimal 3 karakter |
| Add PO — no result | PO tidak ditemukan |
| Partial number readout | P1, P2 … |
| Partial summary (Home, Submit) | P1 · 1.200 dari 10.002 |
| Number pad errors | Minimal {n} pasang / Maksimum {n} pasang |
| QTY INSPECTION row, not entered | — with the hint "Ketuk untuk isi" |
| QTY INSPECTION dialog hint (S5b) | Jumlah pasang yang diinspeksi, {min} sampai {max}. / {n} defect sudah tercatat. |
| QTY INSPECTION dialog, no valid value (S5b) | Jumlah defect ({n}) melebihi partial {max} pasang. Perbaiki defect atau partial dulu. / Jumlah defect ({n}) melebihi Qty Order {max} pasang. Perbaiki defect dulu. |
| QTY INSPECTION saved toast | Qty Inspection disimpan |
| Home notice, Qty Inspection empty | Isi QTY INSPECTION untuk menghitung A-Grade, Defect Rate, dan Pass Rate. |
| Home notice, below Qty Defect | QTY INSPECTION kurang dari {n} defect yang tercatat. Ubah sebelum SUBMIT PO. |
| Home notice, no valid value | {n} defect tercatat, melebihi partial {max} pasang. Perbaiki defect atau partial sebelum SUBMIT PO. / {n} defect tercatat, melebihi Qty Order {max} pasang. Perbaiki defect sebelum SUBMIT PO. |
| Home notice, above the limit | QTY INSPECTION melebihi partial {max} pasang. Ubah sebelum SUBMIT PO. / QTY INSPECTION melebihi Qty Order {max} pasang. Ubah sebelum SUBMIT PO. |
| Empty ALL DEFECT | Belum ada defect / Tekan INSPECTION untuk mulai input. |
| Empty current-inspection history | Belum ada defect tercatat untuk inspeksi ini. |
| NO DEFECT history row, PSI lv.2, no inspection running (always shown since ADR-023) | NO DEFECT · A-Grade · {n}; accessible label Ubah NO DEFECT |
| NO DEFECT dialog (S6a) | Title NO DEFECT (A-Grade) / Jumlah pasang tanpa defect / Maksimum {max} pasang / Melebihi maksimum {max} pasang / BATAL / SIMPAN |
| NO DEFECT total saved (toast) | No Defect diubah menjadi {n} |
| Photo required | Foto wajib |
| Rework count row | INSPECTION REWORK QTY |
| Rework approval row and dialog title | REWORK AND APPROVED |
| Rework approval helper | `Pasang rework yang sudah diperbaiki dan lolos inspeksi ulang (maks. <INSPECTION REWORK QTY>)` |
| Rework approval disabled at 0 rework (stored value empty or 0; invalid value keeps row and pad enabled) | Belum ada inspeksi REWORK. |
| Rework approval not valid after UNDO | REWORK AND APPROVED melebihi INSPECTION REWORK QTY. Ubah angkanya sebelum SUBMIT PO. |
| END INSPECTION disabled without a finding | Catat minimal 1 defect sebelum END INSPECTION. (PSI lv.1) / Pilih 1 defect; inspeksi selesai otomatis. (PSI lv.2, ADR-029) |
| Missing defect photos | PSI lv.2 wajib menambahkan foto pada setiap defect. Belum ada foto untuk: |
| Product / admin titles | PSI Inspection Report / PSI Inspection Admin |
| Defect toasts | +1 Defect / +1 Defect dan B-Grade |
| Inspection toasts | Inspeksi REWORK dimulai / Inspeksi B-GRADE dimulai / Inspeksi selesai. N defect tercatat (PSI lv.2 after its defect tap: Inspeksi selesai. 1 defect tercatat) |
| NO DEFECT toast (PSI lv.2, ADR-021) | No Defect tercatat. A-Grade +1 |
| UNDO toasts | Defect terakhir dibatalkan / Inspeksi dibatalkan / No Defect dibatalkan (PSI lv.2) / Perubahan No Defect dibatalkan (PSI lv.2, ADR-023) |
| Photo menu (PSI lv.2, ADR-023) | Foto defect / Ambil Foto / Pilih dari Galeri / BATAL |
| Photo not readable (toast error) | Foto tidak bisa dibaca. Pilih foto JPG atau PNG. |
| Maximum reached (PSI lv.2, S6 notice) | Qty Inspection sudah {max} pasang, maksimum PO ini. Tidak bisa menambah pasang lagi. |
| Submit toasts | PO terkirim {HH:mm} / Tersimpan. Menunggu koneksi. / Sedang dikirim. |
| Outbox, last attempt of a Menunggu item (decided 22 Oct 2026) | Dicoba terakhir {HH:mm} |
| Outbox, Gagal reason | the API's `detail`, then the messages of its `errors`, separated by " · " |
| Sealing failed on the tablet (KIRIM, toast error; nothing is sealed, the session stays as it was) | PO gagal disimpan. Coba lagi. (confirmed 20 Oct 2026) |
| Waiting count badge, accessible label | {n} pengiriman menunggu |
| Device not registered (401 DEVICE_KEY_INVALID) | Tablet belum terdaftar, hubungi admin |
| Server error | Terjadi kesalahan server. Data tetap tersimpan di tablet. |
| Outbox, corrected item (ADR-024) | Chip "Dikoreksi admin" / Dikoreksi admin {dd MMM HH:mm} · {reason} |
| SHAS button and hints (ADR-028) | LIHAT SHAS / SHAS belum tersedia untuk PO ini. / SHAS belum diunduh. Sambungkan Wi-Fi. |
| SHAS viewer (S10) | SHAS / Memuat SHAS… / Halaman {n} dari {total} / SEBELUMNYA / BERIKUTNYA / PERKECIL / PERBESAR / SHAS gagal dimuat. Periksa Wi-Fi, lalu coba lagi. / COBA LAGI / File SHAS tidak bisa dibuka. Hubungi admin. |
| Export mark of a correction (ADR-024) | PDF: DIKOREKSI ADMIN · REVISI {n} · {dd MMM yyyy HH:mm} / Excel Part I: Correction · Revisi {n}, {dd MMM yyyy HH:mm} |

Error `detail` texts come from the API as is (doc 04 §6).

## 16. Requirement traceability

| Requirement | Screen / section |
|---|---|
| FR-01, AC-01.1…01.4 | S2, S1 |
| FR-02, AC-02.1…02.3 | S9 (§14), S3 header |
| FR-03, AC-03.1…03.7 | S3 §8.1/§8.4, S4 §9, S5 §10 |
| FR-04, AC-04.1, 04.2 | S3 §8.1, §13.3 |
| FR-05, AC-05.1, 05.2 | S3 §8.3 |
| FR-06, AC-06.1…06.3 | S6 §11.2 |
| FR-07, AC-07.1…07.3 | S6 §11.3 |
| FR-08, AC-08.1 | S6 §11.4 |
| FR-09, AC-09.1, 09.2 | S6 §11.1 |
| FR-10, AC-10.1…10.6 | S7 §12, S3 §8.3 |
| FR-11, AC-11.1…11.4 | S8 §13, S9 §14 |
| FR-12, AC-12.1…12.4 | S3 §8.5 |
| FR-13, AC-13.1…13.4 | S1 §6, S4 §9, S9 §14 |
| FR-14, AC-14.1…14.5 | Admin app §20 |
| FR-16, AC-16.1…16.3, BR-11 | S3 §8.1/§8.2, S5c §10c, S8 §13.1 |
| FR-15, AC-15.1…15.4, BR-10 | S3 §8.1/§8.2, S5b §10b, S8 §13.1 |
| FR-18, AC-18.1…18.6 | S3 §8.1, S10 §14a |
| FR-14.9, AC-14.9…14.11 | Admin A8 §20.7 |
| NFR-02 (tap only, 44 px) | G1, G2, S4, S5b and S5c NumberPad |
| NFR-03, NFR-05 | G3, §11.5 |
| NFR-09 (language, numbers) | G5, §15 |
| NFR-11 (words with colour) | G7 |

## 17. Component use

| Component (doc 06) | Used in |
|---|---|
| `Button` | S0, S1, S2 (LOGIN), S3 (INSPECTION, exports, SUBMIT PO, + , UBAH PARTIAL), S4/S5 buttons, S8, S9 |
| `CommandButton` | S6 |
| `BottomBar` | S6 (BACK, HOME, UNDO), S3 Stacked |
| `SelectField` | S2, S4 |
| `Dialog` | pickers, S4, S5, S5b, S7b, S8, S9, S10 (`wide`, full screen), blocking messages |
| `CheckboxRow` (new) | S4, S5 |
| `Stepper` (new) | S4, S5 |
| `NumberPad` (new) | S4, S5, S5b (S5b needs the new optional prop `min`, U21) |
| `Chip` | level, classification, inspection type |
| `CountBadge` | PO rows, shoe pills, outbox count |
| `Toast`, `Notice` | G4, warnings and errors |
| `OutboxItem` | S9 |
| `POListItem`, `StatRow`, `Top5Row`, `PhotoButton` | S3 (the QTY INSPECTION `StatRow` uses the new optional prop `onClick`, U20); `StatRow` also in S8 |
| `AreaGrid`, `AreaButton` (new, ADR-026), `Breadcrumb`, `OptionRow`, `HistoryRow`, `Dialog` (UPPER sub-areas) | S6 (`ShoeMap`, `AreaPill`: UI kit only since ADR-026) |
| `Pane`, `List`, `Icon` | everywhere |

Layout containers written in the app (not in the design system): the Home grid, the Defect two-column split, the info strip, the Login two-column. They use tokens only.

## 18. Decisions taken in this document

| ID | Decision | Why |
|---|---|---|
| U1 | ~~**Confirmed 20 Oct 2026 (OQ-07).** NO DEFECT records the pair at once and needs no END INSPECTION; UNDO right after it cancels it.~~ **Superseded 27 Oct 2026 by ADR-019:** NO DEFECT is removed; pairs without a defect are counted through QTY INSPECTION (S5b). | It was the prototype's behavior and one pair needed one tap. |
| U2 | **Confirmed 20 Oct 2026 (OQ-08).** Home shows only the current session, not what was already submitted today. | The tablet API has no read endpoint for past submissions (doc 04 §3); Leader Quality reads through the admin app or database views (OQ-13). A later release can add it. |
| U3 | The Defect Rate figure turns `bad` (danger colour plus its number) above 5,0%. | The prototype did this; the threshold is a display aid only and is not a business rule. Change in one place if QIP wants another value. |
| U4 | Login is disabled while offline; an already logged-in PSI is unaffected. | `POST /auth/login` issues the token (doc 04 §3.1). |
| U5 | Login choices are not remembered between logins. | Shared tablets (BR-09). |
| U6 | **Superseded by ADR-022 (30 Oct 2026).** The Defect screen lists the current inspection only and starts empty at each REWORK / B-GRADE start. Home keeps session totals. | FR-09, AC-09.2 and AC-06.3. |
| U7 | A screen wake lock is requested while an inspection is active. | A tablet that sleeps mid-inspection breaks flow; failure is silent. |
| U8 | The camera is the system camera through a file input, no custom camera UI. | Fewer moving parts; verify on a real Redmi Pad 2. |
| U9 | PO PARTIAL can be added after a PO is added, through the "PO PARTIAL" button in the info strip (same dialog as UBAH PARTIAL). | A PSI who forgot the box should not have to remove and re-add the PO. |
| U10 | A partial stays on the PO after SUBMIT PO. | A partial shipment is inspected in several rounds; ADR-013 does not say to clear it. Confirmed by the owner on 20 Oct 2026. |
| U11 | HAPUS on a photo needs no confirmation. | The photo can be retaken at once; an extra dialog costs more than the mistake. |
| U12 | The gear menu holds account, outbox, master data time and LOGOUT; "Reset data demo" from the prototype does not exist. | Demo only. |
| U13 | **Retired for S6 by U24 (ADR-026, 28 Nov 2026); kept for the UI kit's `ShoeMap`.** **Decided 19 Oct 2026.** When the shoe map is drawn shorter than its pills need (about 473 px for the design-system docks), the app places the same 12 pills on a second set of docks spread over the whole height (`SHOE_AREAS_COMPACT`). Anchors, leader-line targets, labels and the image box stay as in the design system; the command row and END INSPECTION stay in place; nothing scrolls. | In Compact (a landscape screen 480 px or less tall) the design-system docks put 44 px pills 75/720 of the map apart, so they cover each other and the command buttons. Touch sizes must not shrink (G2). |
| U14 | **Decided 20 Oct 2026.** The outbox is shown per author: the header count and the S9 Pengiriman list hold only the logged-in PSI's submissions. Another PSI's waiting items stay on the tablet and are still sent with their author's token (doc 03 §4.4). | BR-09 and AC-02.3: a PSI never sees another PSI's data, and the outbox carries POs like the PO list does. |
| U15 | **Decided 20 Oct 2026.** The waiting count is Menunggu + Mengirim. Gagal and Terkirim are not counted. | Both are still on their way; a Gagal item waits for an admin, not for the connection, and shows in S9 with its reason (AC-11.4). |
| U16 | **Decided 20 Oct 2026.** In the Submit PO confirmation the summary takes two columns on a screen 480 px or less tall. | KIRIM stays on screen without scrolling in Compact. |
| U17 | The admin app is a separate web app at `/admin/`, online only, with keyboard input allowed; it reuses tokens and the basic components but adds no new design-system component in release 1. | Administrators sit at a laptop; the tap-only rule exists for the line, not for the back office. |
| U18 | Admin and Super Admin can correct a submission with KOREKSI or remove it with HAPUS SUBMISSION in the detail (§20.3). | BR-07 and AC-14.4. The original rows are retained. |
| U23 | **Decided 19 Nov 2026 (ADR-024).** The correction form is one page (A1c) with all parts, not a wizard; the reason is asked in the confirmation dialog, so it is written after the admin has seen every change. | One save per correction, one revision, one reason. |
| U24 | **Decided 28 Nov 2026 (ADR-026).** The Defect screen shows the areas as buttons (`AreaGrid`, `AreaButton`) under the grey adidas Trefoil, not on a shoe photo; UPPER opens its sub-areas in a modal; the right panel lists FTW defects directly with description, code and category. In Compact the grid has more columns and smaller type, never smaller targets. U13 (compact pill docks) no longer applies to S6. | The adidas areas (Packing, Inside, Upper, Bottom, …) are inspection areas, not places on a photo; the owner chose buttons and the Trefoil. |
| U25 | **Decided 28 Nov 2026 (ADR-027).** The soiling area is chosen in a modal after the defect tap, not as another level of the right panel: the defect list stays one tap deep for the defects without soiling areas, and the choice cannot be skipped by mistake (BATAL records nothing). | Only 13 of 109 defects need it; a panel level would slow every other tap. |
| U26 | **Decided 1 Dec 2026 (ADR-028).** LIHAT SHAS sits in the info strip next to PO PARTIAL and opens a full-screen viewer inside the app with word buttons for page and zoom; pinch zoom is not required. The design system has no left-arrow or minus icon, so the buttons carry words. | The SHAS belongs to the PO the strip shows; the PSI must return to Home with one tap, also offline. |
| U27 | **Decided 1 Dec 2026 (ADR-029).** PSI lv.2 records one defect per inspection and the defect tap ends it; END INSPECTION stays on the screen (disabled for PSI lv.2 unless an older inspection holds defects), so both levels see the same layout. | One tap less per pair; the pair's defect is the reason for its rework or downgrade. |
| U19 | Tablets are registered with server commands (`device:add`), not in the admin app; the audit log still records them. | Owner decision 20 Oct 2026; fewer screens in release 1. |
| U20 | **Decided 27 Oct 2026 (ADR-019).** QTY INSPECTION is edited by tapping its row in the results box. `StatRow` gets an optional `onClick`: the row then renders as a button (≥ 44 px, `row-min`), shows an edit `Icon` after the value and has the accessible label "Ubah Qty Inspection". The other six rows stay read-only. | The number sits where the PSI reads it; no extra button in the crowded bottom row. The owner chose "Home, editable until SUBMIT PO". |
| U21 | **Decided 27 Oct 2026 (ADR-019).** `NumberPad` gets an optional `min` (default 1); below it the readout turns `danger` with "Minimal {min} pasang". | The lower limit of Qty Inspection is Qty Defect (BR-10), not always 1. |
| U22 | **Decided 27 Oct 2026, confirmed 28 Oct 2026 (ADR-019 decisions 6, 7).** A Qty Inspection that goes out of BR-10 after it was entered is kept and flagged (Home notice, SUBMIT PO check), never changed by the app; findings are never blocked or deleted because of it. While it is empty or not valid, Qty A-Grade shows `0` and both rates `0,0%`. | The PSI knows the real number; the app must not guess it, and a PSI must never be stuck between a number and a finding. |

## 20. Admin web app (FR-14)

**Who and where.** Administrators (QIP Digital and designated maintainers) on a laptop or tablet browser at `https://m100.qdms.web.id/admin/`. Unlike the PSI app, a keyboard is expected here: NFR-02 (tap only) does not apply, but touch targets stay ≥ 44 px so the admin can also use a tablet. It is online only (no service worker caching of API data) and is not installable. Language: Bahasa Indonesia; the same tokens (`tokens.css`), fonts, `Button`, `Dialog`, `Notice`, `Toast`, `Chip`, `Icon` and `Pane` as the PSI app. Tables, text inputs, file pickers and filters are plain HTML styled with the tokens (no new design-system component is required for release 1; a `DataTable` can be promoted into the design system after use).

### 20.1 Layout

A left navigation rail (collapses to a top menu below 900 px) with: Submissions, PSI users, Factories & cells, POs, Defects & area map, SHAS (ADR-028), Admins, Audit log. The browser title and header identify "PSI Inspection Admin". The header shows the Parkland logo (32 px), the admin's username and LOGOUT. Content is one `Pane` per screen. Irreversible or impactful actions (deactivate, apply import) always go through a `Dialog` that names the target.

### 20.2 A0 — Login

Logo (64 px), title "PSI Inspection Admin", username, password, `MASUK`. Errors: wrong credentials "Username atau password salah."; locked "Akun dikunci 10 menit karena terlalu banyak percobaan." (`ADMIN_LOCKED`). No "remember me". Session ends after 8 hours with a `Notice` and the login screen.

### 20.3 A1 — Submissions (home of the admin app)

| Part | Content |
|---|---|
| Filters | Date from–to (default: today), Factory, Cell, PSI name, PO (text) |
| Table | No. (`displayNo`, with a `Chip` "Rev {n}" when corrected), Waktu (WIB), PSI + level, Factory/Cell, PO (with partial text), Qty Inspection, Qty Defect, A-Grade, B-Grade, RFT, Defect Rate, Foto. Every value is the effective version (ADR-024) |
| Actions | Row click → detail; `EXPORT CSV` for the current filter |
| Paging | 50 per page; total count shown |
| Empty | "Tidak ada submission untuk filter ini." |

**A1b — Detail.** Header with the same numbers as the table, plus the counts: INSPECTION REWORK QTY (`counts.rework`), REWORK AND APPROVED (`counts.reworkApproved`), B-GRADE pairs, the photo rule (`photoRule`: ALL / TOP5; "—" for PSI lv.1 and existing PSI lv.2 rows with NULL, read as the legacy Top 5 rule) and the counting rule ("Qty Inspection diisi PSI" for `ADR-019`; "Hitung per tap (NO DEFECT)" with the NO DEFECT count for `ADR-008`, doc 04 A17); the findings table (area, sub-area, family, defect, inspection type, classification text, quantity) sorted by first recorded across the submission; Top 5 block (the existing admin API field); a photo strip (thumbnails; click opens a large view) loaded through `GET /admin/photos/{id}`; the audit trail of this submission.  Older submissions show "—" for NULL REWORK AND APPROVED and any figures needing it, with only their stored photos; counts are never recalculated. CSV adds `qty_rework_approved` and `photo_rule` (doc 04 A19). On the latest version, Admin and Super Admin can use HAPUS SUBMISSION. The confirmation names the submission and PO and requires a reason. Success returns to the list and records the action in Audit log (AC-14.4).

**Corrections in A1b (ADR-024).** The header shows `KOREKSI` (`Button primary`) for every admin, and for a corrected submission a `Notice` "Dikoreksi {dd MMM yyyy HH:mm} oleh {admin} (revisi {n}): {reason}". A **Riwayat** section lists revision 0 ("Dikirim PSI {name}", time) and each correction (number, time, admin, reason, the changed fields as "field: old → new", findings and photos changed); a row opens that version read-only (`?revision=<n>`, header "Revisi {n}, bukan versi terbaru" with a link to the newest). KOREKSI is shown only on the newest version.

### 20.3a A1c — Correction form (ADR-024, FR-17)

Opened by KOREKSI at `/admin/submissions/{id}/koreksi`, filled with the effective version. One page, top to bottom:

| Part | Content |
|---|---|
| Data | PSI name (select of the PSI users of the **same level**, active and inactive, inactive marked "nonaktif"); the level shown read-only with "Level tidak bisa dikoreksi."; Factory and Cell (linked selects); PO (search box as A4; on a new PO, article, model, destination and Qty Order appear read-only from the PO master); PO PARTIAL (none, or number and quantity); inspection date and time (WIB): a date and an `HH:mm` input; untouched, the original moment is sent unchanged (to the millisecond), edited, the minute is sent with seconds 0 (decided 19 Nov 2026) |
| Hitungan | PSI lv.1 (`ADR-019`): QTY INSPECTION, INSPECTION REWORK QTY, B-GRADE pairs, REWORK AND APPROVED. PSI lv.2 (`ADR-008`): NO DEFECT, INSPECTION REWORK QTY, B-GRADE pairs, REWORK AND APPROVED, with QTY INSPECTION shown read-only as their sum. Number inputs (keyboard allowed, U17) |
| Findings | Table: inspection type, area, sub-area, family, defect (selects following the area map, the defect named exactly as in the mapping), quantity, remove. `TAMBAH FINDING` adds a row. The same (type, area, sub-area, defect) twice is an error on both rows |
| Foto | PSI lv.2 only: one row per defect the photo rule needs (`ALL`: every defect with a finding; `TOP5` / empty: the Top 5), with the current photo, `GANTI` (file picker, JPEG ≤ 1 MB) and, where none exists, "Foto wajib"; a photo of a defect no longer found is dropped |
| Hasil | Live totals with the shared engine: Qty Inspection, Qty Defect, A-Grade, B-Grade, Defect Rate, Pass Rate (RFT); the old value beside each changed one |
| Actions | `BATAL` (back to A1b, warns about unsaved changes) and `SIMPAN KOREKSI`, disabled while the form has an error or no change |

Errors are shown at the field with the API's messages (same rules and texts as doc 04 §4.2). `SIMPAN KOREKSI` opens a `Dialog` "Simpan koreksi?" with the list of changes, a required text area "Alasan koreksi" (10–500 characters, counter shown) and the buttons BATAL and SIMPAN (`primary`, disabled until the reason is valid). Saving: `Toast` "Koreksi disimpan (revisi {n}). Tablet PSI menerima koreksi saat online." and back to A1b. `409 REVISION_CONFLICT`: `Notice` danger with the API's `detail` and `MUAT ULANG`, which reopens the form from the newest version (the typed changes are lost; the dialog says so). `422` keeps the form and shows every problem.

### 20.4 A2 — PSI users, A3 — Factories & cells

Table with `Nama`, `Level`, `Aktif`, search box; `TAMBAH` opens a `Dialog` (name, level select). Edit toggles `Aktif` or corrects the name. Delete only for a Super Admin, layered (§20.5 delete dialog, ADR-026). A name may appear at both levels (separate rows). Duplicate name + level → `Notice` "Nama dan level ini sudah ada." (`CONFLICT`). Factories and cells: two linked tables (cells filter by the chosen factory), same add/edit/deactivate behaviour. A saved change shows `Toast` "Disimpan. Tablet menerima perubahan dalam 30 menit." (AC-14.1).

### 20.5 A4 — POs, A5 — Defects & area map

**POs.** Search box (PO / article / model), table of up to 50 hits (PO, article, model, destination, order qty, finished, active), edit dialog for one PO, `IMPOR CSV/XLSX`. **Import flow (3 steps, used by A4 and A5):**

1. Choose file → the file is uploaded with `dryRun=true`.
2. **Report**: counts (dibaca, baru, diubah, dilewati) and a table of errors by row; `Terapkan` is disabled while any error exists (AC-14.3).
3. `Terapkan` uploads with `dryRun=false` → `Toast` with the counts.

**Area Soiling** (ADR-027): a tab of A5 with the soiling areas (code, name, sort, Aktif) and, per catalogue sub-area and CTQ, the soiling areas offered (contamination / over cement), editable by a Super Admin with the same delete, archive and restore. **Defects & area map** (ADR-026). Tabs: **Defects** (FTW code, name exactly as stored, description, category with its AQL, CTQ code and classification, area / sub-area, Aktif), **Area & Sub-Area** (code, name, sort, Aktif), **CTQ** (code, classification, number of defects), **Legacy Map** (D###, old name, FTW code, FTW name) and **Import**. Every table has search and the filter **Arsip** (shows archived rows, marked with a grey `Chip` "Arsip"). An **admin** sees the tables and can toggle `Aktif` of a defect or a map row. A **Super Admin** also gets `TAMBAH`, `UBAH` (a `Dialog` with every field; the code field is read-only when the row is in use, with the hint "Kode tidak bisa diubah karena sudah dipakai submission."), `HAPUS` and, on archived rows, `PULIHKAN`. The import uses the 3-step flow with the checkbox **Arsipkan yang tidak ada di file** (off by default); its report lists the rows to be archived. `UNDUH TEMPLATE` downloads the import template (doc 02 §5.1a).

**Delete dialog** (A2–A5, Super Admin only). `HAPUS` first asks the server what will happen (`/usage`) and shows one of two `Dialog`s: unused — "Hapus {jenis} {kode/nama}? Data ini belum pernah dipakai dan akan dihapus permanen." with `HAPUS` (`danger`) and `BATAL`; used — "{Jenis} {kode/nama} dipakai oleh {n} submission. Data tidak dihapus, tetapi diarsipkan: tidak muncul di tablet dan daftar, tetap tampil di submission lama. Bisa dipulihkan." with `ARSIPKAN` and `BATAL`. Result toasts: "Dihapus." / "Diarsipkan." / "Dipulihkan (nonaktif).". The same `HAPUS` / `PULIHKAN` and the Arsip filter are on A2 (PSI users), A3 (factories, cells) and A4 (POs) for a Super Admin.

### 20.6 A6 — Admins, A7 — Audit log

Admins: username, **role** (`Admin` / `Super Admin` chip), last login, active; add (username + initial password ≥ 10 characters + role, role only for a Super Admin), reset password, deactivate; an admin cannot deactivate themselves or the last active admin. A Super Admin can change another admin's role; the last active Super Admin cannot lose the role ("Harus ada minimal satu Super Admin aktif."). An action beyond the role shows `Notice danger` "Hanya Super Admin yang dapat melakukan ini." (`FORBIDDEN`); buttons a role cannot use are not shown. Audit log: read-only table (time, admin, action, target, summary) with filters for date and admin; no edit, no export in release 1.

### 20.7 A8 — SHAS (ADR-028)

For Admin and Super Admin. One `Pane`, top to bottom:

| Part | Content |
|---|---|
| Summary | "{n} PO · {m} Service Identifier · {k} PDF tersedia · {m−k} PDF belum ada" |
| Import mapping | `IMPOR MAPPING` runs the 3-step import flow of §20.5 with a CSV/XLSX (`PO`, `Service Identifier`, `File SHAS`). The report shows dibaca, dilewati (baris ganda), tanpa SHAS (TIDAK ADA DI SHAS), PO baru, PO berubah, **PO dihapus dari mapping**, tidak berubah, Service Identifier baru, nama file berubah, and the errors by row. The `Terapkan` dialog says "Mapping SHAS akan diganti seluruhnya dengan isi file ini. {n} PO dihapus dari mapping." |
| Upload PDF | `UPLOAD PDF` (file picker, several PDFs). The app lists the chosen files with the Service Identifier each matches (by file name, doc 02 §5.2) or "Tidak cocok", then `KIRIM ({n})` sends them 10 at a time and shows the result per file: Terunggah, Sama (tidak berubah), or the error (bukan PDF, lebih dari 20 MB, tidak cocok); a file over 20 MB or without a match is not sent. After sending, BATAL becomes `SELESAI` (the dialog's close icon is already named "Tutup") |
| Documents | Search (Service Identifier or file name), filter "Hanya yang belum ada PDF"; table: Service Identifier (`mono`), Nama file, Jumlah PO, PDF ("Ada", size and upload time, or a grey `Chip` "Belum ada"), actions `LIHAT` (opens the PDF in a new browser tab), `GANTI PDF` / `UPLOAD PDF` (one file for this Service Identifier, whatever its name), `HAPUS` (only when Jumlah PO is 0: `Dialog` "Hapus SHAS {Service Identifier}? File PDF ikut dihapus." with `HAPUS` `danger` and `BATAL`) |
| Cari PO | Text box (≥ 3 characters): mapped POs with their Service Identifier, file name and PDF state |

Toasts: "Mapping SHAS diterapkan." / "{n} PDF terunggah." / "Dihapus.". Errors follow §20.8. Tablets receive a new mapping or PDF at their next check (≤ 30 minutes while open); the screen says so under the summary: "Tablet menerima perubahan SHAS dalam 30 menit."

### 20.8 Copy and states

All screens follow the copy rules of the design system README. Standard states: loading (text "Memuat…"), empty (one sentence and the action), error (`Notice` danger with the API `detail`), saved (`Toast`). A `409 CONFLICT` or `422 IMPORT_INVALID` shows the server's list of problems. Unsaved forms warn before navigation.

**Satisfies.** FR-14, AC-14.1…14.11, NFR-08, NFR-10.

## 19. Checks for the coding agent

Before calling a screen done (Phase 1 acceptance, doc 08), open it at 1280 × 800, 915 × 412 and 800 × 1280 and check:

- Every tappable element measures ≥ 44 × 44 px (a Playwright test measures all `button` and `[role]` elements).
- No horizontal page scroll; no text overflows its row.
- The state table of that screen is reproducible: each row has a fixture and a test.
- Tab/focus order is the reading order; every icon-only button has an accessible label.
- Light and dark themes both pass the contrast rules of doc 06.
- With `prefers-reduced-motion`, no animation runs.
- With Wi-Fi off the whole of S3, S6, S7, S8 and S10 (for a downloaded SHAS) still works; S2 shows its offline notice; S4's search shows its offline notice.
