# Acid Pickling / Washing — Functional Requirements (V2)

**Status:**
- V1 approved 2026-11-21 (DEC-031, PROP-007), implemented in PR #34 with migration `20261121170000_acid_pickling_washing.sql`.
- V2 approved by the product owner 2026-11-23 ("perfect"), updated 2026-11-24 (one coil per wash, several in washing at once) and 2026-11-25 (Ready to wash first, Washed renamed Inventory). Implemented 2026-11-26 (DEC-038); the wash-once migration `20261126170000_washing_once.sql` was applied to the remote project 2026-11-27 00:16 PKT.
- This document mirrors the design FRD (`User Flow Design/23-11-2026-V2/acid-pickling-frd.md`); section 9 is the implementation.
- **Requirement IDs:** V2 uses the design FRD's numbering FR-WSH-001–020, which replaces the V1 numbering of 2026-11-21 (some V1 IDs had other meanings, e.g. V1 FR-WSH-010 was the heavier warning, now FR-WSH-017). References to FR-WSH IDs dated before 2026-11-26 use the V1 numbering.

**Visual reference:** [design/acid-pickling-flow.html](design/acid-pickling-flow.html) (V2, 6 steps).

**Builds on:** [23-parent-child-coil-ledger.md](23-parent-child-coil-ledger.md) (child coils) and [26-big-slitting-redesign.md](26-big-slitting-redesign.md) (layout, Inventory and review pattern); FR-PROD-009, 011, 015, 016 in [03-functional-requirements-specification.md](03-functional-requirements-specification.md).

## What changed in V2

| Change | Requirements |
|---|---|
| A coil is washed only once; washed coils never appear for washing again | FR-WSH-016, FR-WSH-010 (withdrawn), FR-WSH-004 |
| Tabs **Ready to wash** (first, default) / **In washing** / **Inventory** (was Washed), counted in coils (25 Nov) | FR-WSH-001, FR-WSH-020 |
| **One coil per wash** (24 Nov): tap a coil to start it; no tick boxes, no loads, no part-washed state | FR-WSH-002, FR-WSH-003, FR-WSH-018 |
| **Several coils can be in washing at once**, each its own wash | FR-WSH-002, FR-WSH-019 |
| Tap a coil in In washing to weigh it out; saving finishes its wash | FR-WSH-006, FR-WSH-015 |
| Every tab is a flat list of coils (ID, sub-line, thickness × width, kg); no load headers; Inventory rows show the wash date, not the parent | FR-WSH-001, FR-WSH-020 |
| Heavier after washing allowed with a warning | FR-WSH-017 |

## 1. Product-owner answers

| Date | Question | Owner answer | Recorded as |
|---|---|---|---|
| 21 Nov | Washed coil keeps its ID? | "keep" | FR-WSH-008 |
| 21 Nov | One coil or several per wash? | Several — **replaced 24 Nov** | FR-WSH-002 |
| 21 Nov | Weigh before washing? | "use slitting weight as child coil original weight" | FR-WSH-004 |
| 21 Nov | Start/end or duration? | "start and end time" | FR-WSH-005, FR-WSH-007 |
| 21 Nov | Two steps? | "starts a washing … and finish with … after weight" | FR-WSH-005, FR-WSH-006 |
| 21 Nov | Weight difference | "show only" | FR-WSH-007 |
| 21 Nov | Skip washing? | "no" | FR-WSH-011 |
| 21 Nov | Other fields? | "user entering will be the operator"; nothing else | FR-WSH-012 |
| 21 Nov | Wash again? | "yes can be" — **reversed 23 Nov** | FR-WSH-010 withdrawn |
| 23 Nov | Washed coils in the list? | "already washed should not appear again in list for washing again" | FR-WSH-016 |
| 23 Nov | Tabs | "Available for Washing, In Washing keep, Finished keep"; "renamed Finished to Washed" | FR-WSH-001 |
| 23 Nov | Coil details in the tabs | "same like big slitting displaying coil info in there" | FR-WSH-001 |
| 23 Nov | Coil heavier after washing? | "allow with warning" | FR-WSH-017 |
| 23 Nov | V2 migration (`start_washing` rejects already-washed coils) | "Approve washing migration" | FR-WSH-016 |
| 24 Nov | Several coils per wash? | "one coil single select washing only" | FR-WSH-002, FR-WSH-003, FR-WSH-018 |
| 24 Nov | Database check for one coil per wash? | "keep in app for now" | FR-WSH-018 |
| 24 Nov | Coils in the tank at once; tab order | "more than [one] can be in washing and move in washing as first" — **tab order replaced 25 Nov** | FR-WSH-001, FR-WSH-019 |
| 25 Nov | Tab order | "move ready to wash at start": Ready to wash first and default; then In washing, Inventory (replaces 24 Nov "In washing as first") | FR-WSH-001 |
| 25 Nov | Washed tab | "washed to inventory": renamed **Inventory**, washed coils waiting for Cold rolling (like Big Slitting); rows show the wash date, no parent | FR-WSH-001, FR-WSH-020 |

## 2. Requirements

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-WSH-001 | The Washing screen shall have three tabs, in this order, each with a count **in coils**: **Ready to wash** (first, opens by default), **In washing**, **Inventory**. Every tab is a flat list of coil rows: coil ID, a sub-line, thickness × width (thickness from the parent coil) and kg. In washing: "From {parent} · in tank since {time}", kg before washing, oldest first. Ready to wash: "From {parent} · not washed", slitting kg, newest first. Inventory: see FR-WSH-020. Search matches coil IDs and references on every tab. | P1 | UI |
| FR-WSH-002 | A wash is **one coil** with its own start time, out time, reference and remarks. Several coils can be in washing at the same time, each as its own wash. | P0 | DB / UI |
| FR-WSH-003 | **Ready to wash** shall list child coils (`child_type = 'coil'`, status `available`) that have never been washed. Tapping a coil opens **Start washing {coil}**. No tick boxes, no multi-select, no Start button at the top. | P0 | UI / API |
| FR-WSH-004 | Weight before washing is the slitting weight (`big_slitting_children.weight_kg`). The operator doesn't weigh coils before washing. The slitting weight is never changed. | P0 | DB |
| FR-WSH-005 | **Start washing {coil}** shows the coil (ID, parent, size, kg before), start time (defaults to now, not in the future), optional reference and remarks. **Start washing {coil}** puts the coil In washing and returns to the In washing tab. **Back to Ready to wash** cancels. | P0 | DB / UI |
| FR-WSH-006 | Tapping a coil in **In washing** opens **Weigh {coil}**: start time, time in the tank, kg before, out time (fills with now; editable; after the start, not in the future) and weight after washing. The button reads "Review {coil}" and is disabled until a valid weight is entered, naming the problem ("Out time must be after 10:30"). × closes without saving. | P0 | UI |
| FR-WSH-007 | The weight difference (after − before, kg and %) and the time in the tank are shown as the weight is typed. Display only: no limit, approval or loss classification. | P1 | UI |
| FR-WSH-008 | A washed coil keeps its child coil ID. Once saved, its status reads Washed and its current weight is the weight after washing. | P0 | DB / UI |
| FR-WSH-009 | Check before saving shows the coil (before, after, difference, out time, time in the tank), the reference and "After saving: Washed · ready for Cold rolling", with the warning "Saved weights and times can't be edited." **Save {coil}** / **Back to edit**. After saving, the screen returns to In washing. | P0 | DB / UI |
| FR-WSH-010 | ~~A washed coil can be picked for another wash.~~ **Withdrawn 23 Nov (V2)**; see FR-WSH-016. | — | — |
| FR-WSH-011 | Cold rolling shall accept only washed coils. | P0 | DB |
| FR-WSH-012 | The operator is the signed-in user; there's no operator field. | P1 | DB |
| FR-WSH-013 | Start and save send one idempotency key per attempt, so a double tap or retry doesn't start or save twice. | P0 | DB / E2E |
| FR-WSH-014 | A washed coil is read-only. A coil can't be in two washes; the database locks the coil while starting. | P0 | DB |
| FR-WSH-015 | Saving the coil's weight finishes its wash in the same transaction: status **Washed** (database value `finished`), finished_at = out time. There's no Finish button and no part-washed state. | P0 | DB / UI |
| FR-WSH-016 | A coil is washed only once. Coils with any wash record (in the tank or washed) shall not appear in Ready to wash, and `start_washing` shall reject them with "Coil {code} has already been washed". Needs a migration replacing `start_washing`; **approved by the product owner 2026-11-23**. | P0 | DB / UI |
| FR-WSH-017 | If the weight after washing is more than the weight before, saving is allowed, but an amber warning shows under the weight and on Check before saving: "Heavier than before washing (+{n} kg). Check the scale reading." It never blocks. | P1 | UI |
| FR-WSH-018 | **One coil per wash.** The app always sends one coil to `start_washing`. **App-side only for now** (product owner, 2026-11-24: "keep in app for now"); the database still accepts several coils and no migration is made for this. | P0 | UI |
| FR-WSH-019 | Any number of coils can be In washing at the same time; starting one doesn't wait for another to finish. | P0 | DB / UI |
| FR-WSH-020 | **Inventory** (renamed from Washed, 25 Nov) lists washed coils **waiting for Cold rolling**: finished wash, coil status `available`, no rolling record. Newest wash first. Row: coil ID, "Washed {date} · {weight change} kg" (no parent), thickness × width, kg after washing; line "{n} coils · {kg} kg waiting for Cold rolling". Read-only. A coil leaves Inventory when it goes into rolling. Empty: "No washed coils waiting for Cold rolling." Same list as Cold rolling's Ready to roll. Until Cold rolling is built there is no rolling record, so Inventory shows every washed coil. | P1 | UI / API |

## 3. Flow

Opens on Ready to wash → tap a coil → Start washing {coil} → back on In washing → (when it comes out) tap the coil → Weigh {coil} → Check and save → Washed (coil leaves In washing, appears in Inventory until it goes into rolling).

## 4. Messages

| Situation | Message |
|---|---|
| Nothing in the tank | In washing: "No coils in washing. Open Ready to wash to start one." |
| Nothing to wash | Ready to wash: "No coils are ready to wash. Slit a coil in Big Slitting first." |
| Nothing waiting | Inventory: "No washed coils waiting for Cold rolling." |
| No weight | Button: "Enter the weight after washing" |
| Weight invalid | "Use a number above 0, e.g. 3931" |
| Out time before start | "Out time must be after {start}" |
| Time in the future | "Time can't be later than now" |
| Coil taken meanwhile | "{coil} was just put in washing by someone else." (back to Ready to wash) |
| Coil already washed | "Coil {code} has already been washed" |
| Heavier after washing (warning, allowed) | "Heavier than before washing (+{n} kg). Check the scale reading." |
| Network | "Couldn't save. Check your connection and try again." |
| Started | Toast: "Washing started for CCC-A." |
| Saved | Toast: "CCC-A washed. Ready for Cold rolling." |

## 5. Data

Built in V1 (PROP-007, migration `20261121170000_acid_pickling_washing.sql`):

| Item | Content |
|---|---|
| `washing_runs` | reference, remarks, status `in_washing` / `finished` (shown as **Washed**), started_at, finished_at, started_by, idempotency_key. V2: one row per coil. |
| `washing_run_coils` | run_id, child_id, weight_before_kg, weight_after_kg, out_at, weighed_by, weighed_at, save_idempotency_key. V2: exactly one row per run. |
| `start_washing`, `save_washing_weights` | security definer functions; one transaction each. The app sends one coil. |
| `coil_movements` | movement type `washing`, linked by `washing_run_id` |

**V2 migration (wash once, approved 2026-11-23):** `20261126170000_washing_once.sql` replaces `start_washing` so it rejects a coil with any existing `washing_run_coils` row. No unique index: coils washed twice before the rule stay as recorded.
**One coil per wash (FR-WSH-018):** app-side only for now; no database check.

No new columns. Tabs and counts come from these tables, plus `parent_coils.thickness_mm` and `coil_code` via the slitting operation. Inventory also excludes coils with a `rolling_runs` row once the Cold rolling migration exists.

## 6. Nielsen's 10 heuristics

| # | Heuristic | Where it's met |
|---|---|---|
| 1 | Visibility of system status | Coil counts on the tabs; "in tank since"; time in the tank; live difference; "{n} coils · {kg} kg waiting for Cold rolling"; toasts |
| 2 | Match with the real world | One coil in, one coil out; coils keep their tag IDs; kg before and after as on the scale |
| 3 | User control and freedom | Back to Ready to wash, × on Weigh, Back to edit |
| 4 | Consistency and standards | Same tabs, coil rows, review step and buttons as Receiving and Big Slitting |
| 5 | Error prevention | Washed coils never listed again; a coil can't be started twice; out time after start; review before a save that can't be changed |
| 6 | Recognition rather than recall | Size and weight on every row and screen (parent on Ready to wash and In washing); weight before beside weight after |
| 7 | Flexibility and efficiency | Opens on the coils to start; one tap to start, one tap to weigh; times default to now |
| 8 | Minimalist design | No tick boxes, loads, part-washed state, operator field or Finish button |
| 9 | Recover from errors | Messages name the fix |
| 10 | Help and documentation | One-line hints: wash once, what kg means, tap the coil when it comes out |

## 7. Acceptance criteria

1. The screen opens on **Ready to wash**; tab order is Ready to wash, In washing, Inventory; counts are in coils.
2. Inventory lists only washed coils with no rolling record, with "Washed {date} · {change} kg" and no parent; a coil started in Cold rolling disappears from it.
3. Only available child coils that have never been washed appear in Ready to wash; waste never appears.
4. Tapping a coil in Ready to wash opens Start washing for that coil only; there are no tick boxes.
5. Starting creates one wash with one coil and returns to In washing, where the coil shows "in tank since {time}".
6. Three coils can be In washing at once, each started separately; oldest first.
7. `start_washing` rejects an already-washed coil with "Coil {code} has already been washed".
8. Kg before equals the slitting weight.
9. Tapping a coil in In washing opens Weigh; out time must be after the start.
10. Difference and time in the tank are shown and never block; a heavier coil shows the warning and can still be saved.
11. Saving the weight makes the coil Washed (keeps its ID, weight after washing), finishes its wash, and returns to In washing.
12. A double tap on Start or Save starts or saves once.
13. A washed coil offers no actions.

## 8. Open items

- Later, if wanted: a database check for one coil per wash (FR-WSH-018 is app-side only for now).
- **Large lists:** paging once washes pass a few hundred.

## 9. Implementation

### V2 (2026-11-26, DEC-038)

| Part | Requirements | Where |
|---|---|---|
| Tabs Ready to wash (default) / In washing / Inventory, counted in coils; flat coil rows; search on coil ID, parent and reference; toasts after start and save | FR-WSH-001, 003, 019, 020 | `app/(app)/washing.tsx` |
| Ready to wash: available child coils with no washing record | FR-WSH-003, 016 | `WashingRepository.listCandidates()` |
| Inventory: washed coils whose child coil is still `available` (no Cold rolling yet), latest wash per coil, "{n} coils · {kg} kg waiting for Cold rolling" | FR-WSH-020 | `app/(app)/washing.tsx` (from `listRuns()`) |
| Start washing one coil (tap in Ready to wash); start date and time, reference, remarks; the app sends one coil | FR-WSH-005, 013, 018 | `app/(app)/washing-start.tsx` |
| Weigh one coil: started, time in the tank, out date and time (defaults to now), weight after, difference kg and %; heavier warning with the extra kg; Check before saving; Save {coil} finishes its wash | FR-WSH-006, 007, 009, 015, 017 | `app/(app)/washing-weigh.tsx`; `checkWeigh` in `washing-math.ts` (unit tests `washing.test.mjs`) |
| Wash once: `start_washing` refuses a coil with any washing record ("Coil {code} has already been washed"); weight before is always the slitting weight | FR-WSH-004, 016 | `supabase/migrations/20261126170000_washing_once.sql`; pgTAP `washing.test.sql` 17–18 |
| The wash (load) screen is removed; Inventory rows are read-only | FR-WSH-001, 020 | `washing-run.tsx` deleted; route removed from `app/(app)/_layout.tsx` |

Notes:
- Washes started before V2 with several coils still work: In washing lists each unweighed coil, and saving one coil leaves the wash open until its last coil is saved (the database behaviour is unchanged).
- The out time can now be on another day (date and time pickers), which closes the V1 open item.
- Since Cold rolling (2026-11-27, docs/28), Inventory also leaves out coils with a rolling record, in rolling or rolled (FR-WSH-020).

### V1 (2026-11-21, PR #34)

| Screen | Requirements | File |
|---|---|---|
| Washes list | FR-WSH-001 | `app/(app)/washing.tsx` |
| Choose coils, then Check and start | FR-WSH-002–006 | `app/(app)/washing-start.tsx` |
| Wash screen | FR-WSH-007, FR-WSH-011 | `app/(app)/washing-run.tsx` |
| Weigh coils, then Check and save | FR-WSH-008–011 | `app/(app)/washing-weigh.tsx` |
| Rules (durations, difference, line checks) | FR-WSH-009, FR-WSH-010 | `src/features/washing/washing-math.ts` (unit tests: `washing.test.mjs`) |

`tsconfig.json` now sets `allowImportingTsExtensions`. That lets pure modules import each other with a `.ts` extension, which the Node test runner needs. Type checking is unaffected, because Expo's base config already sets `noEmit`.
