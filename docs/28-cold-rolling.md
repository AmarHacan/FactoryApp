# Cold Rolling — Functional Requirements (V2)

**Status:**
- V1 designed 2026-11-21 (not built). V2 from the product owner 2026-11-24 (Washing V2 pattern, rolled once) and 2026-11-26 (Ready to roll first, Rolled renamed Inventory, no target thickness). Recorded as DEC-040.
- Database: migration `20261127120000_cold_rolling.sql` (PROP-012) with pgTAP `supabase/tests/rolling.test.sql`. Applied to the remote project 2026-11-27 14:54 PKT.
- App screens: implemented 2026-11-27 (section 9).
- This document mirrors the design FRD (`User Flow Design/23-11-2026-V2/cold-rolling-frd.md`).

**Visual reference:** `User Flow Design/23-11-2026-V2/cold-rolling-flow.html` (V2, 6 steps).

**Builds on:** [19-coil-to-pipe-production-workflow.md](19-coil-to-pipe-production-workflow.md) §6, [27-acid-pickling-washing.md](27-acid-pickling-washing.md) (FR-WSH-011, 020) and FR-PROD-012, 015, 016 in [03-functional-requirements-specification.md](03-functional-requirements-specification.md). For this stage DEC-040 overrides the target thickness (FR-PROD-012) and the output weight (FR-PROD-015, `docs/19` §6 and §9).

## What changed in V2

| Change | Requirements |
|---|---|
| Tabs **Ready to roll** (first, default) / **In rolling** / **Inventory** (was Rolled), counted in coils, flat coil rows; no All / Rolling / Finished filter | FR-ROL-001, FR-ROL-017 |
| Tap a coil in Ready to roll to start it; no top Start rolling button, no Choose coil screen | FR-ROL-003 |
| Tap a coil in In rolling to finish it; the "On the mill" screen is merged into Finish | FR-ROL-005, FR-ROL-006 |
| Several coils can be in rolling at once, each its own rolling | FR-ROL-014 |
| **Each coil is rolled once**; no rolling again (reverses V1 answer 10) | FR-ROL-009 (withdrawn), FR-ROL-015 (withdrawn), FR-ROL-016 |
| **No target thickness** (26 Nov): Start asks only for the time; only the actual thickness is recorded (reverses V1 answers 5 and 9) | FR-ROL-004, FR-ROL-005, FR-ROL-007, FR-ROL-010 |
| **Inventory** (26 Nov): rolled coils waiting for Small slitting; rows show the rolled date, no parent | FR-ROL-017 |

Unchanged from V1: one coil at a time, coil keeps its ID, thickness measured once, width prefilled, **weighed once at Finish (5 Dec)**, no machine / passes / length / QC / scrap.

## 1. Product-owner answers

| Date | # | Answer | Recorded as |
|---|---|---|---|
| 21 Nov | 1 | Keep the coil ID | FR-ROL-008 |
| 21 Nov | 2 | Always one coil out | FR-ROL-008 |
| 21 Nov | 3 | One coil at a time | FR-ROL-002 |
| 21 Nov | 4 | Two steps | FR-ROL-004, FR-ROL-006 |
| 21 Nov | 5 | Target thickness typed by the operator — **reversed 26 Nov** | FR-ROL-004 |
| 21 Nov | 6 | Thickness measured once | FR-ROL-006 |
| 21 Nov | 7 | Width measured, prefilled with the original | FR-ROL-006 |
| 21 Nov | 8 | "no weight record for this": no weighing; the weight after washing carries forward. Overrides `docs/19` §6/§9 and FR-PROD-015 for this stage. | FR-ROL-013 |
| 21 Nov | 9 | Thickness off target: show only — **no longer applies (no target, 26 Nov)** | FR-ROL-007 |
| 21 Nov | 10 | Can be rolled again — **reversed 24 Nov** | FR-ROL-009 withdrawn |
| 21 Nov | 11 | No machine or passes | FR-ROL-011 |
| 21 Nov | 13–15 | "just record rolling for the coil and rolled values": no length, QC status or scrap weight | FR-ROL-011 |
| 24 Nov | — | Build V2 with the Washing pattern ("yes") | FR-ROL-001, 003, 005, 014 |
| 24 Nov | — | "roll onced to target thickness no need of roll again" | FR-ROL-016 |
| 26 Nov | — | "move ready to roll at first and rename rolled to Inventory" | FR-ROL-001, FR-ROL-017 |
| 26 Nov | — | Inventory: "ONLY THE ONES WHICH ARE NOT SMALL SLITTED YET AND AVAILABLE FOR SMALL SLITTING" | FR-ROL-017 |
| 26 Nov | — | "REMOVE TARGET THICKNESS FIELD". Overrides `docs/19` §6 and FR-PROD-012 (target thickness) for this stage. | FR-ROL-004, 005, 007, 010 |
| 5 Dec | — | "NEED TO ADD ACTUAL WEIGHT IN COLD ROLLING END AND DIFFERENCE AS WASTE SHOW WHICH WILL APPEAR IN REPORT AND DASHBOARD LATER"; Small slitting starts from the weight after rolling; heavier than the weight in is blocked. Replaces 21 Nov answer 8. | FR-ROL-006, 008, 010, 013, 017, 018 |

## 2. Requirements

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-ROL-001 | The Cold rolling screen shall have three tabs, in this order, each with a count **in coils**: **Ready to roll** (first, opens by default), **In rolling**, **Inventory**. Every tab is a flat list of coil rows. Ready to roll: "From {parent} · {washed date}", thickness × width, kg; newest first. In rolling: "From {parent} · since {time}", thickness × width in, kg; oldest first. Inventory: FR-ROL-017. kg is always the weight after washing. Search matches coil IDs and references. | P1 | UI |
| FR-ROL-002 | A rolling record covers exactly one coil. | P0 | DB |
| FR-ROL-003 | **Ready to roll** shall list child coils with a finished wash, not in an open wash, and with no rolling record. Tapping a coil opens **Start rolling** for it. No Start button at the top and no Choose coil screen. | P0 | UI / API |
| FR-ROL-004 | Start rolling shall show the coil (ID, parent, thickness × width in, weight after washing) and ask only for the start time (defaults to now, not in the future) and optional reference and remarks. **No target thickness.** **Start rolling {coil}** returns to In rolling; **Back to Ready to roll** cancels. | P0 | UI / DB |
| FR-ROL-005 | Tapping a coil in **In rolling** opens **Finish {coil}**, with the thickness in large at the top and the width in and weight below it. There is no separate "On the mill" screen. | P1 | UI |
| FR-ROL-006 | Finish shall ask for end time (defaults to now, after the start, not in the future), actual thickness (once; above 0 and **below the thickness in**), width after rolling (prefilled with the width in, editable) and **actual weight** (kg, required, above 0, not more than the weight in). Numbers at most 3 decimals. Under the weight: "Waste {kg} kg ({pct}%) · {in} kg in", updated as it is typed. The button reads "Review {coil}", is disabled until all are valid, and names the first problem ("Enter actual weight", "Weight can't be more than {in} kg"). × closes without saving. | P0 | UI / DB |
| FR-ROL-007 | The thickness reduction is shown as the actual thickness is typed ("0.98 mm thinner (−39.2%)"), and before vs after for thickness and width in the review. Shown only; no approval, limit or loss classification. | P1 | UI |
| FR-ROL-008 | The coil keeps its child coil ID; one coil in is one coil out. After finishing, its latest thickness and width are the values after rolling, its weight is the **weight after rolling**, and it's ready for Small slitting, which starts from that weight. | P0 | DB / UI |
| FR-ROL-009 | ~~A rolled coil can be rolled again.~~ **Withdrawn 24 Nov (V2)**; see FR-ROL-016. | — | — |
| FR-ROL-010 | Check before finishing shall show before / after / change for thickness and width, the weight (before / after / change, %), the rolling waste, the time, the reference and "After finishing: Rolled · ready for Small slitting", with the warning "Measurements, weight and times can't be edited after finishing." **Finish {coil}** / **Back to edit**. After finishing, the screen returns to In rolling. | P0 | UI |
| FR-ROL-011 | The operator is the signed-in user. No machine number, passes, length, QC status or scrap weight is recorded. | P1 | DB |
| FR-ROL-012 | Start and Finish each send one idempotency key per attempt. A coil can't be in a wash and a rolling at once. A finished rolling is read-only. | P0 | DB / E2E |
| FR-ROL-013 | The coil is weighed once, at Finish. The weight in is the weight after washing; the weight after rolling is the weight Small slitting starts from. | P0 | DB / UI |
| FR-ROL-014 | Any number of coils can be in rolling at the same time, each its own rolling. | P0 | DB / UI |
| FR-ROL-015 | ~~Roll again from the rolled coil's screen.~~ **Withdrawn 24 Nov (V2)**; see FR-ROL-016. | — | — |
| FR-ROL-016 | **A coil is rolled once.** A coil with any rolling record (in rolling or rolled) never appears in Ready to roll, and `start_rolling` rejects it with "Coil {code} has already been rolled". | P0 | DB / UI |
| FR-ROL-017 | **Inventory** (renamed from Rolled, 26 Nov) lists **only** rolled coils **not yet small slit and available for Small slitting**: finished rolling, coil status `available`, and no small slitting operation (a slit coil is `consumed` and never listed). Newest first. Row: coil ID, "Rolled {date} · {thickness before} → {after} · waste {kg} kg" (no parent), thickness × width now, kg (weight after rolling); line "{n} coils · {kg} kg waiting for Small slitting" (kg = weight after rolling). Read-only. A coil leaves Inventory when it is slit. Until Small slitting (PROP-013) is built, Inventory shows every rolled coil whose child coil is still `available`. Same list as Small slitting's Available coils. Empty: "No rolled coils waiting for Small slitting." | P1 | UI / API |
| FR-ROL-018 | Rolling waste = weight in − weight after rolling, stored on the rolling record and never edited. Reports and the Analytics dashboard use it for Cold rolling waste and yield. | P1 | DB |
| FR-ROL-019 | Before the rolling weight (ROL-001) ships, all test process data is removed at every stage, so no finished rolling lacks a weight. Separate step DAT-001 (PROP-026, migration `20261207100000_remove_test_process_data.sql`); irreversible, no backup; runs only on the owner's "apply". Users, roles, access, molds, gauges and machines stay. | P0 | DB |

## 3. Flow

Opens on Ready to roll → tap a coil → Start rolling (time only) → In rolling → (coil comes off) tap the coil → Finish (measure) → Check and finish → back on In rolling; the coil is in Inventory until Small slitting uses it.

## 4. Messages

| Situation | Message |
|---|---|
| Nothing to roll | Ready to roll: "No washed coils are ready. Wash a coil first." |
| Nothing on the mill | In rolling: "No coils in rolling. Open Ready to roll to start one." |
| Nothing waiting | Inventory: "No rolled coils waiting for Small slitting." |
| Not thinner | "Actual thickness must be thinner than 2.5 mm" |
| Number invalid | "Use a number above 0, e.g. 1.52" |
| Thickness missing | Button: "Enter actual thickness" |
| Weight missing | Button: "Enter actual weight" |
| Heavier than in | Button: "Weight can't be more than 3,931 kg" |
| End before start | "End time must be after 12:30" |
| Coil already rolled | "Coil {code} has already been rolled" |
| Coil taken meanwhile | "CCC-A was just started by someone else." (back to Ready to roll) |
| Started | Toast: "Rolling started for CCC-A." |
| Finished | Toast: "CCC-A rolled to 1.52 mm, 3,878 kg (53 kg waste). Ready for Small slitting." |

## 5. Data (PROP-012, migration `20261127120000_cold_rolling.sql`)

| Item | Proposal |
|---|---|
| `rolling_runs` | id, child_id → `big_slitting_children`, thickness_in_mm, width_in_mm (copied at start), actual_thickness_mm (< thickness_in_mm), width_out_mm (null until finished); **no target column**; `weight_in_kg`, `weight_out_kg`, `waste_kg` NUMERIC(18,3), set at finish (PROP-025); status `rolling` / `finished`; started_at, finished_at, started_by, finished_by, reference, remarks, start and finish idempotency keys; **one rolling per coil, ever** (unique `child_id`) |
| `start_rolling(p_child_id, p_started_at, p_reference, p_remarks, p_idempotency_key)` | security definer, `search_path=''`; locks the coil; requires a finished wash and no open wash; rejects a coil with any rolling ("Coil {code} has already been rolled"); copies the measurements in |
| `finish_rolling(p_run_id, p_finished_at, p_actual_thickness_mm, p_width_mm, p_weight_out_kg, p_idempotency_key)` | End after start; values above 0; actual thickness below the thickness in; weight after rolling not more than the weight in (PROP-025) |
| `coil_movements` | New type `rolling`; quantity = weight after rolling (PROP-025) |

Thickness in = the parent's thickness; width in = the slitting width. After rolling, the coil's thickness and width are the rolling's actual values. Weight = the wash's weight after. Tabs: Ready to roll = washed, no `rolling_runs` row; In rolling = open `rolling_runs`; Inventory = `rolling_runs` row finished, coil `available`, no small slitting operation (once PROP-013 exists).

## 6. Nielsen's 10 heuristics

| # | Heuristic | Where it's met |
|---|---|---|
| 1 | Visibility of system status | Opens on the coils to start; "since 12:30"; live reduction on Finish; counts; "{n} coils · {kg} kg waiting for Small slitting"; toasts |
| 2 | Match with the real world | Gauge and tape values; no trip to the scale; coil keeps its tag ID |
| 3 | User control and freedom | Back to Ready to roll, × on Finish, Back to edit |
| 4 | Consistency and standards | Same tabs (work list first, Inventory last), flat rows, tap-to-start / tap-to-finish and review as Washing |
| 5 | Error prevention | Only washed, never-rolled coils listed; a coil can't be rolled twice; no double start; actual thickness must be thinner; width prefilled; review before a save that can't be changed |
| 6 | Recognition rather than recall | Measurements in shown at Start, Finish and review |
| 7 | Flexibility and efficiency | One tap to start (nothing to type), one to finish; times default to now |
| 8 | Minimalist design | No top button, chooser, "On the mill" screen or target field; one weight field; no machine, passes, length, QC or scrap |
| 9 | Recover from errors | Button names the missing value; messages say how to fix |
| 10 | Help and documentation | One-line hints: what kg means, where width comes from, tap the coil when it comes off |

## 7. Acceptance criteria

1. The screen opens on Ready to roll; tabs are Ready to roll, In rolling, Inventory, counted in coils.
2. Only washed coils not in an open wash and never rolled appear in Ready to roll; tapping one opens Start rolling.
3. Start rolling has no target field; starting needs only the start time.
4. Starting returns to In rolling, where the coil shows "since {time}"; two coils can be in rolling at once.
5. Tapping a coil in In rolling opens Finish with the thickness in at the top; width is prefilled.
6. Finish is blocked until actual thickness and width are entered, the actual thickness is below the thickness in, and the end time is after the start. the actual weight is entered and is not more than the weight in.
7. The reduction is shown and never blocks.
8. Finishing returns to In rolling; the coil keeps its ID and appears in Inventory with the new measurements and the weight after rolling and the waste.
9. Inventory lists only rolled coils not yet small slit and available (e.g. BBB-A and DDD-B, already slit, are not listed), with "Rolled {date} · {before} → {after}" and no parent.
10. A rolled coil never appears in Ready to roll again; `start_rolling` rejects it with "Coil {code} has already been rolled".
11. A double tap on Start or Finish creates one record. A finished rolling offers no edits.

## 8. Open items

- Large lists: paging once rollings pass a few hundred.

## 9. Implementation

### Database (2026-11-27, PROP-012)

| Part | Requirements | Where |
|---|---|---|
| `rolling_runs`: one row per coil, ever (unique `child_id`); thickness and width in copied at start; actual thickness (below the thickness in) and width out at finish; no target and no weight columns; status `rolling` / `finished`; start and finish idempotency keys | FR-ROL-002, 004, 006, 008, 011, 012, 016 | `supabase/migrations/20261127120000_cold_rolling.sql` |
| `start_rolling(child, started_at, reference, remarks, key)`: locks the coil; needs a finished wash and no open wash; refuses "Coil {code} is already in rolling" / "has already been rolled" | FR-ROL-003, 004, 012, 014, 016 | same; pgTAP 1–7, 18 |
| `finish_rolling(run, finished_at, actual_thickness, width, key)`: end after start and not in the future; values above 0 with at most 3 decimals; "Actual thickness must be thinner than {in} mm"; adds a `rolling` movement with the weight after washing | FR-ROL-006, 008, 010, 012, 013 | same; pgTAP 8–17 |
| Immutability trigger (no delete; start details fixed; finished is final); RLS select only; writes only through the two functions | FR-ROL-012 | same; pgTAP 20–21 |

### App (2026-11-27)

| Part | Requirements | Where |
|---|---|---|
| Tabs Ready to roll (default) / In rolling / Inventory, counted in coils; flat rows; search by coil ID, parent or reference; toasts after start and finish; Dashboard card | FR-ROL-001, 003, 014, 017 | `app/(app)/rolling.tsx`, `app/(app)/dashboard.tsx` |
| Ready to roll: available coils with a finished wash, no open wash, no rolling; weight after the latest wash | FR-ROL-003, 013, 016 | `RollingRepository.listCandidates()` (`src/features/rolling/repository.ts`) |
| Inventory: finished rollings whose child coil is still `available`, "Rolled {date} · {in} → {out}", "{n} coils · {kg} kg waiting for Small slitting" | FR-ROL-017 | `app/(app)/rolling.tsx` (from `listRuns()`) |
| Start rolling one coil: start date and time, reference, remarks; no target thickness | FR-ROL-004, 012 | `app/(app)/rolling-start.tsx` |
| Finish: thickness in at the top; end date and time (defaults to now); actual thickness with "0.98 mm thinner (−39.2%)"; width after rolling prefilled; Check before finishing (before / after / change, weight from washing, time, reference) | FR-ROL-005, 006, 007, 010 | `app/(app)/rolling-finish.tsx`; `firstFinishProblem`, `reductionText` in `src/features/rolling/rolling-math.ts` (unit tests `rolling.test.mjs`) |
| Other stages follow: Washing's Inventory drops coils with a rolling record (FR-WSH-020); Big Slitting History shows In rolling / Rolled (FR-SLT-024); start and finish refresh Washing and Big Slitting | FR-WSH-020, FR-SLT-024 | `src/features/washing/repository.ts`, `app/(app)/washing.tsx`; `coilStageOf` in `src/features/slitting/slitting-math.ts`; `src/features/rolling/hooks.ts` |
