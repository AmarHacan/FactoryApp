# Opening stock — canonical requirements (docs/39)
Stage doc: the one home for the Opening stock requirement text (docs/00 §2a). Copied from the design FRD (User Flow Design/opening-stock/opening-stock-frd.md) as approved for build on 2026-11-30. Design page: User Flow Design/opening-stock/opening-stock-flow.html.

Design: `opening-stock-flow.html` (same folder): **one file, one row per process**, each row scrolling sideways through that process's screens (owner 29 Nov: "merge into single file new line for each process and horizontal shows single process flow"); the first row is the common start. Status: **design approved by the owner, 30 Nov 2026** ("dsigned finalized"). Revised 30 Nov: Data confirmed by the developer; bundle-ID rule (FR-OPN-007) added on the developer's question. Screens unchanged.

**Why:** the factory is already running. Coils, washed slits, rolled coils, small slits, strips half used on machines and finished bundles exist with no record and often no known source. They have to be entered once so that normal work can carry on in the app.

## Decisions

| Date | Question | Answer | Where |
|---|---|---|---|
| 29 Nov | Who enters it, and for which processes? | **Admin only, all processes, no complexity** (owner: "admin can only enter and for all process no complexity"). There is no separate access key and no import. | FR-OPN-001 |
| 29 Nov | Item with an unknown source | Allowed; it shows an **Opening** tag where the parent would be. | FR-OPN-004, 011 |
| 29 Nov | Half-used roll on a pipe machine | It is entered as the strip on that machine with the weight **left**. Bundles made before are entered as Pipe bundles. | FR-OPN-006, 007 |
| 29 Nov | One at a time? | **No: many lines at once** (owner: "we should design a flow to enter mutiple enteries instead one at a time"). The Add screen takes lines, saved together. | FR-OPN-004, 008 |
| 29 Nov | Is there a Finish step? | **No.** Each entry is saved straight into its process and is live at once (owner: "direct enteries save not finish process"). The screen stays open to the admin for stock found later. | FR-OPN-010 |
| 29 Nov | How is the stage chosen? | **Tapping a stage on the list opens its Add screen** (owner: "on click on process opens the add screen"). There is no stage picker. | FR-OPN-002, 004 |
| 29 Nov | Reports | Opening items have no loss or yield before the cut-over. | FR-OPN-011 |
| 30 Nov | A typed bundle ID that looks like the app's own (DDMMYY-n)? | **Refused when its date is today or later**: the app would give the same ID to a later bundle, and that save would fail. Past dates are allowed (old tags). PM decision on the developer's question, OPN-001 step 1 point 8. | FR-OPN-007 |
| 5 Dec | Correct bundle on an opening bundle? | **Allowed; only that bundle changes.** Pipes, weight and tolerance are judged against the mold and gauge copied onto it; the correction is booked to `opening` and writes no ledger entry (nothing before opening counts). The "where it goes" line reads "Opening stock: no process, only this bundle changes". PM decision on Developer-2's chunk 4 question. | FR-OPN-007, 011 |

## Screen IDs

Every screen in the flow has a unique ID, `OS-{process}-{stage}-{step}`, shown above its title and usable as a link (`opening-stock-flow.html#OS-CRL-ROLLED-LINES`). Owner 29 Nov: "attach unique descriptive id to the each process … for cold rolling it has multiple screen for sub operations".

- Process: ALL (common start), REC, BSL, WSH, CRL, SSL, PIP
- Stage: COIL, SLIT, TANK, WASHED, MILL, ROLLED, STRIP, MACHINE, BUNDLE
- Step: TAP, FIRST, LINES, SAVED, ERRORS, SEE, EDIT, DELETE, LIVE (common: SETTINGS, STAGES, COUNT)
- Example, Cold rolling: OS-CRL-MILL-TAP … OS-CRL-MILL-ERRORS, OS-CRL-ROLLED-TAP … OS-CRL-ROLLED-ERRORS, OS-CRL-MILL-SEE / EDIT / DELETE, OS-CRL-MILL-LIVE, OS-CRL-ROLLED-LIVE.
- The full list is at the bottom of the flow page (75 screens).

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| FR-OPN-001 | Settings → Admin group → **Opening stock**, shown to and allowed for the Admin role only (the database checks it too). | P0 |
| FR-OPN-002 | The Opening stock screen lists the nine stages by process in factory order. Each stage shows "Shows in {process} › {list}" and, once items exist, the count and kg. The header shows the totals ("212 items · 486,300 kg"). **Tapping a stage opens its Add screen** with that stage set; there is no Add item button and no stage picker. | P0 |
| FR-OPN-003 | The nine stages, with the list each one joins: coils not slit yet → Receiving › Available; slit coils not washed → Washing › Ready to wash; in the tank now → Washing › In washing; washed, not rolled → Cold rolling › Ready to roll; on the mill now → Cold rolling › In rolling; rolled, not small slit → Small slitting › Available coils; strips not piped → Pipe making › Ready strips; strip on a machine (part used) → Pipe making › On machine; pipe bundles → Pipe making › Inventory. | P0 |
| FR-OPN-004 | **Add screen with lines** (title = the stage; under it: "Joins {process} › {list} · {n} entered here · See {n}"). For the first seven stages each line has **ID** (required; what is written on the item; trimmed; must not exist anywhere in the app, nor twice in the lines), Thickness (mm), Width (mm) and **Weight now** (kg, > 0, at most 3 decimals), labelled for the stage so it is clear which weight it is: In the tank → "Before wash", Washed → "After wash" (owner 29 Nov: "this will be weight after wash right?" — yes), On the mill → "Before rolling", Rolled → "After rolling", others → "Weight now". No source field. It opens with one line; **Add line** adds a line that copies thickness and width from the line above and suggests the next ID when the last one ends in a number or a dash-letter (GGG-A3 → GGG-A4, CCC-A → CCC-B); the admin types over it. × removes a line. A total line shows "{n} lines · {kg} kg". At most 50 lines per save. | P0 |
| FR-OPN-005 | "In the tank" and "On the mill" items join the in-progress list, with their start time set to the save time. The operator then finishes them normally (Weigh out, Finish rolling), and the entered weight counts as the weight before. | P0 |
| FR-OPN-006 | **Strip on a machine:** one line per machine: Machine (only machines with a mold and gauge set; shows mold and strip width), ID, thickness, width and **weight left**. Width must equal the mold's strip width; a machine can appear once in the lines. At save, the strip is loaded on its machine: on a machine with no open run it shows **Loaded, waiting** and the operator taps **Start** (revised 3 Dec: only Start starts a process, FR-PIP-041); on a machine with a running process it is added to that process. A machine with a **waiting** run is refused for that line: "{machine} has strips waiting. Start or unload them first." Afterwards: normal Start, Add bundle, End & complete. | P0 |
| FR-OPN-007 | **Pipe bundles:** Mold (shown with its size, "RT-4060 · 40 × 60 mm"; owner 30 Nov: "show size with mold") and Gauge (with its range) once at the top for all lines; each line: **Bundle ID (optional)**, Pipes (whole number > 0), Weight (kg > 0). A typed ID must be unique; empty gets the next `DDMMYY-n` (FR-PIP-014). A typed ID in that form (six digits that make a valid date, a dash, a number) dated **today or later** is refused, since the app would give it to a later bundle; past dates are allowed. Bundles join Inventory with no process. | P0 |
| FR-OPN-008 | **Save** is labelled "Save {n} items" and saves **all lines in one transaction** (all or none). While a line is incomplete or wrong it is disabled and names the first problem ("Enter weight on line 3", "Fix line 2: ID already used"); each problem shows under its line. After saving: toast "{n} items saved in {stage}. They are live now." and a fresh single line. Closing with unsaved lines asks "Discard {n} lines?". Editing a saved item uses the single form (FR-OPN-009). | P1 |
| FR-OPN-009 | **See {n}** on a stage's Add screen lists its opening items (ID, size, kg). Tapping an item opens the same form, with **Delete** (confirm first). Change and delete are allowed until normal work uses the item ("CCC-A is already in use and can't be changed here."). | P1 |
| FR-OPN-010 | **No Finish and no lock** (owner 29 Nov). Every save is live in its process at once, and normal screens can use it straight away. Opening stock stays available to the admin for stock found later. | P0 |
| FR-OPN-011 | Every process list shows a grey **Opening** tag on opening items in place of the parent coil. Loss and yield exclude anything before an opening item. | P1 |
| FR-OPN-012 | Save is protected against double taps (one idempotency key per attempt). | P0 |

## Messages

| Case | Text |
|---|---|
| ID used | "Already used. Check the tag." (under the line) |
| Missing field | "Enter the {field}." |
| Width vs mold | "{Machine} takes {n} mm strips." |
| Machine without mold or gauge | Not listed; hint under the field: "Only machines with a mold and gauge set." |
| Item already used | "{ID} is already in use and can't be changed here." |
| Saved | "{n} items saved in {stage}. They are live now." |
| Unsaved lines on close | "Discard {n} lines?" |
| Bundle ID in the app's form, today or later | "IDs like 301126-4 are given by the app. Leave it empty to get one." (under the line) |
| Line problem (button) | "Enter {field} on line {n}" / "Fix line {n}: ID already used" |

## Data (confirmed by the developer 30 Nov, OPN-001 step 1; one migration, PROP-016)

- **Opening flag:** each opening item is a row in its stage's normal table with `is_opening boolean not null default false` and no parent. Normal screens use it with the normal rules.
- **One write path:** security definer `open_stock_save(stage, lines jsonb, idempotency_key)`. Admin only (`require_access` / Admin role, PROP-015). One transaction, at most 50 lines. Edit and delete use the same guard (FR-OPN-009).
- **IDs:** unique, ignoring case and trimmed, across `parent_coils.coil_code`, `big_slitting_children.child_code`, `small_slitting_outputs.code` and `pipe_bundles.bundle_code`. Checked in the function under one advisory lock.

| Stage | Rows written |
|---|---|
| Coils not slit | `parent_coils` (`source_receiving_draft_id` is already nullable) + `is_opening`. Receiving › Available must also list `parent_coils` where `is_opening` (it reads `receiving_drafts` today). |
| Slit, not washed | `big_slitting_children`: `operation_id` nullable, check `is_opening = (operation_id is null)`; new `thickness_mm`, required when opening; weight = the entered weight. Washing, rolling and small slitting fall back to it for thickness. |
| In the tank | Child as above + `washing_runs` status in_washing + `washing_run_coils` with weight before = the entered weight. Normal Weigh out finishes it. |
| Washed | Child + a finished washing run with weight after = the entered weight. |
| On the mill | As Washed (weight after = the entered "Before rolling") + `rolling_runs` status rolling, thickness and width in as entered. |
| Rolled | As Washed + a finished `rolling_runs` row with actual thickness = the entered thickness and thickness in = actual; the `rolling_runs_thinner` check allows `is_opening`. |
| Strips not piped | `small_slitting_outputs`: `operation_id` nullable, check `is_opening = (operation_id is null)`; status available (the trigger sets remaining kg). |
| Strip on a machine | A strip as above with weight = weight left, then it is loaded on the machine (`pipe_run_strips`, start kg = weight left, strip in_process): with no open run, a **waiting** run via `private.pipe_open_run` (the machine's leftovers first); with a running run, added to it; with a waiting run, the line is refused ("{machine} has strips waiting. Start or unload them first."). Revised 3 Dec for PROP-021. |
| Pipe bundles | `pipe_bundles.run_id` nullable + `mold_id`, `gauge_id` and the copied mold and gauge fields, required when `run_id` is null; no allocations. Empty ID → next `DDMMYY-n` from `pipe_bundle_day_counters`; typed IDs in that form dated today or later refused. |

- Run rows written for opening carry `is_opening`, started and finished by the admin, times = save time.
- **Ledger:** `coil_movements` gets movement type `opening` (one receipt-like row per coil or slit coil). Strips and bundles post what Pipe making already posts.
- **Edit / delete until used** (FR-OPN-009): only while the item is still in its opening state with no later run, operation or allocation row. Soft delete (`is_deleted`; added to `small_slitting_outputs` and `pipe_bundles`). Guard triggers get an opening bypass flag, like `private.pipe_write`.
- **Reports** (FR-OPN-011): `is_opening` rows have no parent, so nothing before them counts in loss or yield.
- **pgTAP:** non-admin refused; duplicate ID refused (each table, case and spaces ignored); more than 50 lines refused; width ≠ mold refused; same machine twice refused; app-form bundle ID dated today or later refused, past date accepted; edit and delete after use refused; same idempotency key saves once; each stage's item flows through its next normal step (Weigh out, Finish rolling, slitting, Load, Add bundle, Inventory).

## Shared parts

Reused from Users and Roles (`src/features/access/`): access hooks, admin list row, confirm dialog, and save footer. New: the **Opening tag**, in `src/features/opening/ui.tsx`. Nothing local.
