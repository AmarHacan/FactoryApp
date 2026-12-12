# 45 · Edit process records (EDT-001)

**Status:** approved by the owner on 11 Dec 2026 ("approve"), with G1–G8 as written.
- Design: `User Flow Design/process-edit/process-edit-flow.html` (https://claude.ai/artifact/MfcgRLrAUEeNBgMPkb37Ma), steps 1–15.
- Owner, 11 Dec: "the edit delete we did for hr coil we need same for all other processes".
- This is the HR coil pattern (REC-001, FR-REC-025–031, live) applied to Big slitting, Acid washing, Cold rolling, Small slitting and Pipe making.

**Replaces / changes (DR-19):**
- **FR-DEL-002:** delete was a swipe only. It is now also a button on the record screen; the swipe stays.
- **FR-DEL-013:** Activity "Changed" now also lists edits.
- **Live Pipe making bundle correction** (`pipe_making.correct_bundle`, `pipe_bundle_corrections`): it becomes this Edit, under the Edit key and with a required reason (G7).
- **Each process's Check before saving note**, "Saved records can't be changed": reword it to say they can be changed with the Edit tick, with a reason.
- **Live screens:**
  - Inventory and History rows of each of the five processes: tapping a row opens the record, and an edited record shows an Edited tag.
  - Each process's Activity.
  - Settings › Roles: a new Edit tick per process card.

## Decisions (approved)
| # | Decision |
|---|---|
| G1 | A new **Edit** operation on each process card: `big_slitting.edit`, `washing.edit`, `cold_rolling.edit`, `small_slitting.edit`, `pipe_making.edit`. It is off by default with no back-fill, and Admin always has it. |
| G2 | Tapping a row on the process's Inventory or History tab opens the record screen, with **Edit** and **Delete**. Delete keeps the live rule and reason, and the swipe stays. |
| G3 | The values that process saved can change (see the table below). A line already used by the next process is locked, with a note saying what to delete first. Date, reference and remarks can always change. |
| G4 | Edit changes values only. Adding or removing a line means deleting the record and entering it again. |
| G5 | Every edit needs a reason. Who, when, the reason and each value old → new are kept forever. They show on the record's history, as an **Edited** tag on the row, and in Activity › Changed. |
| G6 | Stock, waste, loss, the dashboard and the production report move by the difference. A date change moves the entry to that day. |
| G7 | Pipe making: the live bundle correction becomes this Edit. Old corrections show in the bundle's history. |
| G8 | Opening stock, Sales and Dispatch are not included. |

## What each process can edit
| Process · record | Can change | Locked when | What follows the edit |
|---|---|---|---|
| Big slitting · one slitting (`big_slitting_operations` + `big_slitting_children`) | Per line: `child_code`, `width_mm`, `weight_kg`, for coil and waste lines. Also `operation_date`, `reference`, `remarks`. | A child that is washed or used later locks that line. | Stock moves by the difference. The difference against the parent is recomputed (SLT-003). |
| Acid washing · one washed coil (`washing_run_coils`, `washing_runs`) | `weight_after_kg`, `out_at`. The run's `reference` and `remarks`. | Once the coil is rolled, `weight_after_kg` is locked. | Loss = before − after. Stock moves by the difference. |
| Cold rolling · one rolled coil (`rolling_runs`) | `actual_thickness_mm`, `width_out_mm`, `weight_out_kg`, `started_at`, `finished_at`, `reference`, `remarks`. | Once the coil is small slit, the sizes and kg are locked. | `waste_kg` = in − out. Stock moves by the difference. |
| Small slitting · one small slitting (`small_slitting_operations` + `small_slitting_outputs`) | Per strip and waste line: `code`, `width_mm`, `weight_kg`. Also `operation_date`, `reference`, `remarks`. | A strip loaded on a pipe machine locks that strip. | Strip stock moves by the difference. |
| Pipe making · one bundle (`pipe_bundles`) | `pipes_qty`, `weight_kg` (`per_pipe_kg` follows). | A pipe locked to an order or dispatched locks the bundle. | The difference goes back to the machine's strips or waste, as the live correction does. |

kg in always comes from the step before and is edited there. Codes stay unique forever, including deleted ones (DEL decision 7).

## Requirements
| ID | Requirement | Priority |
|---|---|---|
| FR-EDT-001 | **Keys.** Add five Edit operations to the catalog list (SAL-001's catalog migration switches off missing keys). They are off by default, and Admin has all of them. Roles shows Edit next to Delete on each card. | P1 |
| FR-EDT-002 | **Record screen** (PE-BS-REC). Tapping an Inventory or History row opens the record: header, lines, history timeline, and the Edit and Delete buttons by key. Delete runs the live `delete_record` with its In use state. A clock icon opens Activity. | P1 |
| FR-EDT-003 | **Edit form** (PE-*-EDIT). The saved values open in the process's own layout. A changed field gets an amber border with "was …". Locked lines are dashed with a lock and a note naming what to delete first. A reason is required (1–200 characters). The button reads "Review {n} changes" and stays off until there is at least one change and a reason. | P1 |
| FR-EDT-004 | **Check** (PE-BS-CHECK). Shows only the changes, old struck through next to new, plus the reason and a note on what follows (stock difference, waste or difference recomputed). **Save changes** saves everything in one transaction; **Back to edit** keeps the edits. A toast confirms the save. | P1 |
| FR-EDT-005 | **One edit function per process.** It checks the key (or Admin) and locks the record. It re-checks the G3 locks and refuses with a reason (like `DEL01`) if they fail. It also refuses a duplicate code, including deleted codes. It writes the changes and ledger rows for the stock difference, recomputes the derived values, and is idempotent. Follow L-42/L-45 for new arguments. | P1 |
| FR-EDT-006 | **Edit log.** One row per changed field: card, record, line, field, old, new, reason, by, at. It is written in the same transaction, with no update, no delete and no client insert. It holds plain uuid ids with no foreign keys to wiped tables (P-24). Extend REC-001's log if it fits. | P1 |
| FR-EDT-007 | **History and Activity.** The record's timeline shows edits, newest first. Inventory and History rows of an edited record show an **Edited** tag. Activity › Changed lists edits next to deletes and corrections. | P1 |
| FR-EDT-008 | **Pipe making correction.** The live Correct action becomes Edit (needs `pipe_making.edit` and a reason), and `pipe_making.correct_bundle` is retired. Existing `pipe_bundle_corrections` rows show in the bundle's history. | P1 |
| FR-EDT-009 | **Reports.** Analytics, the production report (ANL-007), Home totals and the Excel export read the edited values, so totals move by the difference. Edited rows are not counted twice. | P1 |
| FR-EDT-010 | **Language and tests.** en and zh lines, which the PM word-checks. pgTAP per process covering: allowed, locked line refused, no key refused, duplicate code refused, stock before and after equal to the difference, log row written, idempotent retry. | P1 |

## Acceptance
1. Without the Edit tick there is no Edit button, and the database refuses the edit. Admin can always edit.
2. Big slitting: change CCC-B kg 4,060 → 3,940 while CCC-A is washed. CCC-A's line is locked. Stock goes down by 120 kg, the difference shows −65 kg under, and the history, Edited tag and Activity show the edit.
3. Washing: change kg out 2,955 → 2,975, and the loss becomes 35 kg. Once the coil is rolled, kg out is locked.
4. Cold rolling: change kg out 2,515 → 2,505, and the waste becomes 25 kg. Once the coil is small slit, the sizes and kg are locked.
5. Small slitting: a strip on a machine is locked, and the other strips can be edited.
6. Pipe making: change a bundle from 70 to 68 pipes and 963 to 935 kg. The strips get the difference back. A bundle with a dispatched pipe is locked. Old corrections show in its history.
7. Renaming a code to one that is already used, including a deleted one, is refused.
8. Owner device check, per process, with a role that has only the Edit tick.

## Build plan
One task, EDT-001, with **one PR per process** (P-14) in this order: Big slitting, Acid washing, Cold rolling, Small slitting, Pipe making. Each PR has its own migration and its own OTA. Numbers from the lead (11 Dec), with DEC-075 covering the whole feature:

| PR | Process | PROP | Migration version |
|---|---|---|---|
| 1 | Acid washing | PROP-050 | 20261213000000 |
| 2 | Big slitting (after SLT-003 merges) | PROP-049 | 20261213100000 |
| 3 | Cold rolling | PROP-051 | 20261213200000 |
| 4 | Small slitting | PROP-052 | 20261214300000 |
| 5 | Pipe making | PROP-053 | 20261214700000 |

Developer: Developer-2 (DR-15). *Versions swapped by the lead (11 Dec) to match ship order: Washing ships first as PROP-050 / 20261213000000; Big slitting is PROP-049 / 20261213100000.*

**Built (Washing, PROP-050):** the shared log `process_edit_log` (all five cards), `process_record_history(card, record)`, `process_edited_ids(card)`, the Activity branch for process edits, the `factoryapp.process_edit` guard flag, `edit_washed_coil(coil, changes, reason, edit id)` with ledger types `washing_correction_in` / `_out`, and the screens `washing-coil` (record) and `washing-edit` (form and check).

**Built (Big slitting, PROP-049):** `big_slitting.edit`; `edit_big_slitting(operation, changes, reason, edit id)` (per line ID, width and kg for coil and waste lines; the slitting's date, reference and remarks; a coil already washed or used later is locked, EDT01; IDs free everywhere, deleted records included; ledger types `slitting_output_correction_in` / `_out` for coil lines; the slitting's child total follows, so the difference against the parent (SLT-003) follows); `process_edited_ids` also returns edited lines; the record screen `big-slitting-operation` gains history, Edited tags, Edit and Delete slitting; the form `big-slitting-edit`. *Open (lead):* Big slitting reports count a line on the day it was saved (`big_slitting_children.created_at`), so editing the slitting date changes the date shown but does not move the entry to another report day (G6). *Lead, 11 Dec: leave it.*

**Built (Cold rolling, PROP-051):** `cold_rolling.edit`; `edit_rolled_coil(run, changes, reason, edit id)` (actual thickness, width out, kg out, start and finish while the coil is not small slit; reference and remarks always, EDT01; the finish's own checks: thinner than it went in, kg out at most kg in, finish after start and not in the future; `waste_kg` = kg in − kg out follows; ledger types `rolling_correction_in` / `_out`); `process_record_history` gains "rolled by"; the screens `rolling-coil` (record) and `rolling-edit` (form and check); Cold rolling › Inventory rows open the coil and show the Edited tag.

**Built (Small slitting, PROP-052):** `small_slitting.edit`; `edit_small_slitting(operation, changes, reason, edit id)` (per strip ID, width and kg, per waste line ID and kg (waste has no width); the slitting's date, reference and remarks; a strip on a pipe machine now, not available, with kg taken or pipes made from it is locked, EDT01 (one loaded and taken off unused stays editable); IDs unique over every process, deleted ones included; the save's weight rule holds after the edit: strips and waste at most the coil's kg in, anything left within the slitting's stored tolerance; a strip's kg left follows its kg and the kg becomes typed; ledger types `small_slitting_output_correction_in` / `_out`, strips only); `process_record_history` gains "small slit by"; the screens `small-slitting-operation` (record, now with history, Edit and Delete) and `small-slitting-edit` (form and check); Small slitting › Inventory strip rows open the slitting, and strip, slitting and line rows show the Edited tag.

**Built (Pipe making, PROP-053):** `pipe_making.edit` replaces `pipe_making.correct_bundle`: every role and user that held Correct bundle got Edit (lead, 12 Dec, unlike G1's no back-fill), then Correct bundle was removed. `edit_pipe_bundle(bundle, changes, reason, edit id)` (pipes and kg; a bundle with pipes on a dispatch, or whose size has fewer free pipes than the orders locked to it, is locked, EDT01, Delete's rule) runs the live correction (`correct_pipe_bundle`, now under the Edit key), so the kg moves as before: to or from what is left in a running process, or its waste after completion; each edit also leaves a `pipe_bundle_corrections` row, so the bundle's history shows both: rows from an edit as "Edited", corrections from before the edit as "Corrected" (G7). Activity lists an edit once (the correction row of an edit is left out). The screens: `pipe-bundle` (Edit in the record footer) and `pipe-bundle-edit` (was `pipe-correct`); the Inventory Corrected tag is now the Edited tag.
