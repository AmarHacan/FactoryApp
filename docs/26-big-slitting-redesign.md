# Big Slitting — Functional Requirements (V2)

**Status:**
- V2, 2026-11-23, revising V1 (2026-11-20, implemented in PR #33).
- Implemented in PR #38: weight-only validation (PROP-008 migration), the Available coils / History tabs, and the review screen.
- The 1% tolerance (FR-SLT-015 tolerance part, FR-SLT-025 to FR-SLT-029) is implemented in its own PR with migration `20261124170000` (PROP-009). The migration must be applied before the app update is published. See section 10.
- 2026-11-25: **bookkeeping only** (DEC-036): every save records the whole parent and finishes it (FR-SLT-030); there is no In progress state, and the width bar is removed. Operations left unfinished before this show as Not finished until they are finished.
- 2026-11-26: **Inventory tab** (FR-SLT-031) and the 25 Nov design fixes (DEC-037): History child rows without the parent, "Tolerance used" "–" for operations completed before PROP-009, review and empty-state wording. App only, no migration.
- 2026-11-24: tolerance details confirmed by the product owner (DEC-034): exact comparison, a Complete button only for a coil already within the tolerance, unique waste IDs, the tolerance % kept on each completed operation, and completion can never be undone.

**Visual reference:** `User Flow Design/23-11-2026-V2/big-slitting-flow.html` (V2).

**Builds on:** [23-parent-child-coil-ledger.md](23-parent-child-coil-ledger.md) and [archive/22-cumulative-big-slitting-operations.md](archive/22-cumulative-big-slitting-operations.md).

**Note:** FR-SLT-001–008 (the base rules cited by the traceability register) are now defined in [03-functional-requirements-specification.md](03-functional-requirements-specification.md) §6.1.

## What changed in V2

| Change | Requirements |
|---|---|
| Tabs **Available coils** (work list; tap a coil to slit), **Inventory** and **History**; no New slitting button, no Choose parent screen | FR-SLT-009, FR-SLT-010, FR-SLT-024 |
| History shows every operation with its slit coils (ID, status, thickness × width, kg) under the parent header, always open | FR-SLT-024 |
| Only weight is checked; widths may total more than the parent; no width bar (25 Nov) | FR-SLT-014, FR-SLT-023; FR-SLT-022 withdrawn |
| 1% tolerance (shortfall only): auto-complete and an automatic **Tolerance waste** record; admin setting | FR-SLT-015, FR-SLT-016, FR-SLT-025, FR-SLT-026 |
| A **Not finished** coil (partly saved before 25 Nov) already within the tolerance shows **Complete {parent}** when opened; no manual waste record needed | FR-SLT-027 |
| Waste IDs are unique like coil IDs; completion is permanent and keeps the tolerance % it used | FR-SLT-028, FR-SLT-029 |
| **Bookkeeping only (25 Nov):** every save finishes the coil (0 kg or within the tolerance left); no In progress state; no width bar | FR-SLT-030, FR-SLT-014 |
| Review shows parent size and weight, kg left with %, and why it completes or not; no mm totals | FR-SLT-017 |
| **Inventory tab (25 Nov):** slit coils not yet acid washed, read-only | FR-SLT-009, FR-SLT-031 |

## 1. Product-owner decisions

| Date | Question | Owner answer | Recorded as |
|---|---|---|---|
| 20 Nov | Suggest child IDs from the parent (CCC-A, CCC-B)? | yes | FR-SLT-012 |
| 20 Nov | Waste IDs as CCC-W1, CCC-W2? | yes | FR-SLT-013 |
| 20 Nov | Remove the manual Complete button? | "yes remove" | FR-SLT-016 |
| 20 Nov | Exact 0.000 kg, or a tolerance? | "no tolerance" — **replaced 23 Nov** | FR-SLT-015 |
| 20 Nov | Can waste have no width? | "waste will surely have some minor width … and will have weight as well" | FR-SLT-011 (operator-entered waste); see FR-SLT-025 for the automatic exception |
| 23 Nov | What is validated? | "validation and check only on weight; width mm can be greater as sum of all childs"; "keep the visibility bar just remove that validation only" | FR-SLT-014, FR-SLT-023 |
| 23 Nov | Width migration | "yes approved" | FR-SLT-023 |
| 23 Nov | Show slit coils | "show slitted coils with its weight thickness and parent id"; always open ("oka") | FR-SLT-024 |
| 23 Nov | Tabs | "All → Available Coils; merge in progress and complete as History" | FR-SLT-009, FR-SLT-010, FR-SLT-024 |
| 23 Nov | Tolerance | "1% can be set as threshold for error/waste"; only less; auto-complete within 1%; automatic waste record; admin adjustable | FR-SLT-015, FR-SLT-016, FR-SLT-025, FR-SLT-026 |
| 23 Nov | Review screen | "review it seems wrong" (mm totals, no reason for the status, no parent size) | FR-SLT-017 |
| 23 Nov | Who sets the tolerance until roles exist? | Fixed 1%, changed only through the database; shown read-only in the app ("yes", confirmed 24 Nov) | FR-SLT-026 |
| 24 Nov | When does "within 1%" count? | "consider under 1 % as auto complete"; compare exactly, no rounding ("yes") | FR-SLT-015 |
| 24 Nov | A coil already within the tolerance when the tolerance ships, or after the % changes | "no manual waste record required for within tolerance completion logic and can give option to complete for within tolerance % on reopen" | FR-SLT-027 |
| 24 Nov | Can a completed operation be undone? | "once completed cannot be reverted" | FR-SLT-029 |
| 24 Nov | Keep the tolerance % on each completed operation? | "yes" | FR-SLT-029 |
| 24 Nov | Make waste IDs unique like coil IDs? | "recommended" (yes) | FR-SLT-028 |
| 25 Nov | A save that leaves more than the tolerance (repeated with the review screenshot: "dont allow save if difference tolerance is greater than 1% and remove in-progress status") | "dont allow save if wwight left if greater than tolerance"; asked whether every save must then finish the coil: "Yes, every save finishes"; "there is no state of inprogress"; "like a book keeping only" | FR-SLT-030 |
| 25 Nov | Stock of slit coils | "add Inventory section where it shows coil which arent yet acid washed" | FR-SLT-009, FR-SLT-031 |
| 25 Nov | Parent on Inventory rows | "remove From AAA": Inventory rows show "Slit {date}" only | FR-SLT-031 |
| 25 Nov | Parent on History rows | "remove from there too": child rows show the status only; the parent is the header row | FR-SLT-024 |
| 25 Nov | Review of all Big Slitting files: fix stale wording ("yes") | Not finished replaces in progress everywhere; one save time on the ledger; Tolerance used "–" for operations completed before PROP-009 | FR-SLT-019, 024, 027, 029 |
| 25 Nov | Width bar on Record outputs | "remove this bar too" (replaces 23 Nov "keep the visibility bar") | FR-SLT-014 |

## 2. Requirements

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SLT-009 | The Big Slitting screen shall have three tabs with counts: **Available coils** (default), **Inventory** and **History**. Search (parent or child coil ID, any part, ignoring case) works on all three. There is no New slitting button. | P1 | UI |
| FR-SLT-010 | **Available coils** shall list, first, parents left unfinished before the bookkeeping rule ("Not finished · kg left", thickness × width, kg still to record in amber; FR-SLT-030), then parents with status `available` and no operation ("Received {date}", thickness × width, received kg), newest first. Tapping a coil opens Record outputs (a new operation; or, for a Not finished coil, its existing operation). Empty: "No coils are ready to slit. Receive a coil first." | P0 | UI / API |
| FR-SLT-011 | Records are entered one line each: type (Coil / Waste), child ID, width (mm, above 0), measured weight (kg, above 0). Lines can be added and removed before saving. | P1 | UI |
| FR-SLT-012 | A new child coil line suggests `{parent}-{letter}`, continuing after the highest letter already used (CCC-A … CCC-V, CCC-X, CCC-Y, CCC-Z, then CCC-AA; DEC-043, 28 Nov). W is never suggested, in any position, because it marks waste; a typed or earlier ID containing W saves if it is free, is never renamed, and does not move the suggestion forward (SLT-002). The operator can type over it. | P1 | UI |
| FR-SLT-013 | A new waste line suggests `{parent}-W{n}` (CCC-W1 …), sent as `child_code`. | P1 | UI / DB |
| FR-SLT-014 | A balance panel shows, live and including records already saved, **weight** used of the parent weight with kg left. Going over turns it red and shows the amount over; 0 kg or within the tolerance turns it green ("{n} kg left · within tolerance"). **No width bar** (removed 2026-11-25, DEC-036); widths are still entered per record. | P0 | UI |
| FR-SLT-015 | An operation completes when the weight left (parent original weight − all child coil and waste weights) is **0 kg or at most the tolerance** (default 1% of the parent weight; CCC 7,980 kg → 79.8 kg). The comparison is exact, with no rounding: weight left × 100 ≤ parent weight × tolerance %. Percentages are shown to 2 decimals. Only a shortfall counts: children heavier than the parent are blocked ("Reduce weight by {n} kg to continue"). (PROP-009) | P0 | DB / E2E |
| FR-SLT-016 | Every accepted save completes the operation (FR-SLT-030) and sets the parent to `consumed` in the same transaction. The only Complete button is the one in FR-SLT-027 (coils left Not finished before the rule). | P0 | DB / UI |
| FR-SLT-017 | Check before saving shows: the warning; a parent card (ID, date, reference, size, weight); the records; "This save" (record count and kg); "Left on {parent} after saving" in kg with % of the parent; the resulting status; and one line explaining it (the FR-SLT-025 line, or "All 7,980 kg recorded. Saving completes CCC." at 0 kg). The review can only be reached when the save finishes the coil. No mm totals. **Back to edit** keeps every line. | P0 | UI |
| FR-SLT-018 | Save is disabled until every line is valid and the save finishes the coil; its label names the first problem ("Enter width on record 2", "Child ID CCC-A already exists", "Reduce weight by 30 kg to continue", "Record 10 kg more to continue"). | P1 | UI |
| FR-SLT-019 | The operation screen shows the parent (size, weight, start date, reference), the weight bar and the ledger (ID, status as in FR-SLT-024, width, weight, time), and a summary (usable child coils, waste, tolerance waste, completed time, tolerance used). Completed operations are read-only. Only a Not finished operation (FR-SLT-030) shows **Record the rest** (to finish it) and, when within the tolerance, **Complete {parent}**. | P1 | UI |
| FR-SLT-020 | Operation date (default today), reference and remarks are collected only with the first records, folded under "Operation details". | P2 | UI |
| FR-SLT-021 | Save sends one idempotency key per attempt; a double tap or retry doesn't duplicate records. | P0 | DB / E2E |
| FR-SLT-022 | ~~Block a save that uses the full parent width while weight is left.~~ **Withdrawn in V2** (width isn't validated). | — | — |
| FR-SLT-023 | Child widths are not checked against the parent width; their total may be more than the parent width. Needs a migration removing the width check from `add_big_slitting_children`: **approved 2026-11-23**. (PROP-008) | P0 | DB / UI |
| FR-SLT-024 | **History** lists every operation, newest first, grouped with its slit coils, always open. Parent header row: parent ID, status dot and date ("Not finished · {date}" with "{n} kg left" in amber, or "{date}" with "Completed"); tapping it opens the operation. Child rows: child ID, status only: "Available / In washing / Washed / In rolling / Rolled / Used / Waste / Tolerance waste" (In washing, Washed, In rolling and Rolled come from the washing and rolling records, because washing doesn't change the child status; the Available coils are exactly the Inventory coils) (no parent; the header row is the parent), thickness × width (thickness from the parent; width "–" for tolerance waste) and kg. | P1 | UI |
| FR-SLT-025 | When a save completes within the tolerance with weight still left, the database adds one waste record in the same transaction: the next free `{parent}-W{n}` ID (a number already used anywhere is skipped), weight = weight left, **no width**, marked **Tolerance waste** (automatic). No manual waste record is needed. The review says so before saving ("65 kg is within the 1% tolerance. Saving completes CCC and records it as CCC-W2 · Tolerance waste.") and the button reads **Save and complete {parent}**. Toast: "{parent} completed within tolerance. {kg} kg recorded as {waste ID}." (PROP-009) | P0 | DB / UI |
| FR-SLT-026 | The tolerance is an admin setting (percent of the parent weight, default 1%). Until roles exist it is stored in the database, no app user can change it, Settings shows it read-only, and it changes only through a reviewed migration (DEC-033). A change applies to saves made after it. (PROP-009) | P1 | DB / UI |
| FR-SLT-027 | **Complete within tolerance.** When a **Not finished** operation (partly saved before the bookkeeping rule, FR-SLT-030) already has weight left above 0 and within the tolerance, opening it (Available coils, the operation screen or Record outputs) shows **Complete {parent}**. No manual waste record is needed. The button asks first: "Complete CCC? 65 kg (0.81%) will be recorded as CCC-W2 · Tolerance waste. This can't be undone." Confirming completes the operation and adds the Tolerance waste record (FR-SLT-025) in one transaction. Available coils marks the row "Within tolerance · ready to complete". Adding more records stays possible. (DEC-034, PROP-009) | P0 | DB / UI |
| FR-SLT-028 | Waste IDs are unique like coil IDs: ignoring case, across receiving entries, parent coils, child coils and waste records. A duplicate shows "Child ID CCC-W1 already exists". (DEC-034, PROP-009) | P0 | DB / UI |
| FR-SLT-029 | A completed operation can never be reopened or undone. Changing the tolerance never changes a completed operation. Each completed operation keeps the tolerance % that applied when it completed. Operations completed before PROP-009 have no stored %: "Tolerance used" shows "–" (closed 25 Nov). (DEC-034, PROP-009) | P0 | DB |
| FR-SLT-030 | **Bookkeeping only.** Every save records the whole parent and finishes it: the weight left after the save must be 0 kg or within the tolerance. A save that would leave more is refused by the database and blocked in the app ("Record {n} kg more to continue", where {n} is the least weight that brings it within the tolerance). There is no In progress state and no Add records for new work. Operations left unfinished before this rule show as **Not finished** and can be finished by a save that finishes them, or by Complete when within the tolerance (FR-SLT-027). Example: 25 NOV, 1,000 kg, children 980 kg, 20 kg left (2%) is refused; recording 10 kg more is accepted. (DEC-036, PROP-010) | P0 | DB / UI |
| FR-SLT-031 | **Inventory** lists slit child coils that aren't acid washed yet: `child_type = 'coil'`, status `available`, and no washing record (not in the tank, not washed). Newest slit first. Row: child ID, "Slit {date}" (no parent), thickness × width (thickness from the parent), kg. Above or under the list: "{n} coils · {kg} kg waiting for washing". Waste never appears. Read-only (no tap). A coil leaves Inventory when it goes into washing (or is used otherwise). The count on the tab is in coils. Empty: "No slit coils waiting for washing." (DEC-037) | P1 | UI / API |

Rules enforced by the database (after the V2 migrations): one operation per parent; parent ID, size and original weight can't change; child coil and waste IDs unique across parents, children and receiving entries (ignoring case); operator-entered width and weight above 0; total weight can't exceed the parent weight; saved records can't be edited.

## 3. Flow

Available coils (tap a coil) → Record outputs → Check and save → Operation screen.

Save is possible only when the lines record the whole coil (0 kg left, or within the tolerance); otherwise the button reads "Record {n} kg more to continue". The save completes the operation, the parent becomes Used up, its child coils appear in Inventory, and the operation is in History. There is no In progress state.

A coil that is already within the tolerance when opened shows **Complete {parent}** → confirm → Completed (FR-SLT-027). Completion is permanent (FR-SLT-029).

## 4. Screens

### 4.1 Big Slitting screen
- **Top to bottom:** app bar with back arrow; search; tabs **Available coils** / **Inventory** / **History** with counts; list.
- **Available coils** (FR-SLT-010). A coil within the tolerance shows "Within tolerance · ready to complete" (FR-SLT-027). Hint: "Tap a coil to slit it. For a coil not finished, kg is the weight still to record; otherwise it's the received weight."
- **Inventory** (FR-SLT-031).
- **History** (FR-SLT-024).
- **States:** loading placeholders; Available empty ("No coils are ready to slit. Receive a coil first."); Inventory empty ("No slit coils waiting for washing."); History empty ("No slitting yet."); no match ("Nothing matches. Clear the search."); load error with Retry.

### 4.2 Record outputs
- **Parent strip:** coil ID, thickness × width, original weight.
- **Weight bar** (FR-SLT-014); no width bar.
- **Record lines** (FR-SLT-011 to FR-SLT-013); × removes a line.

| Problem | Message |
|---|---|
| Child coil ID empty | "Enter a child ID" |
| ID duplicated in the lines or the database | "Child ID CCC-A already exists" |
| Width or weight not a number above 0, at most 3 decimals | "Use a number above 0" |
| Total weight over the parent | "Reduce weight by 30 kg to continue" |
| More than the tolerance left | "Record 10.2 kg more to continue" (button) |

- **Operation details** (first save only, FR-SLT-020).
- **Bottom button:** "Review N records", or the first problem (FR-SLT-018).
- **× (close)** with unsaved lines asks "Discard these records?".

### 4.3 Check and save
- Content as FR-SLT-017.
- **Save and complete {parent}**; "Saving…" while running.
- **Errors:** a duplicate ID or a limit reached by someone else returns to the lines with the message on the field; a network error stays here with "Couldn't save. Check your connection and try again."

### 4.4 Operation screen
- **Completed:** weight bar full and green; ledger; summary of usable child coils, waste and tolerance waste (count, kg), completed time and tolerance used; no actions. No width bar.
- **Not finished** (only operations from before the bookkeeping rule): ledger, **Record the rest** to finish it; within the tolerance also **Complete {parent}** (asks first, FR-SLT-027).
- **Toasts:** "CCC completed. CCC-A and CCC-B are available for the next stage." · "CCC completed within tolerance. 65 kg recorded as CCC-W2."

## 5. Out of scope
- Editing or deleting saved records (admin edit is an open roles question, the design folder `roles-and-access.md` §7.2).
- Before/after scale readings of the parent (DEC-027).
- Trim disposition and loss classification beyond the tolerance waste record.

## 6. Data

| On screen | Supabase | Rule |
|---|---|---|
| Available coils | Not finished operations (`status = 'in_progress'`, from before FR-SLT-030); then `parent_coils.status = 'available'` with no operation | `consumed` on the (single) save; `add_big_slitting_children` refuses a save leaving more than the tolerance |
| Parent size and weight | `parent_coils.thickness_mm`, `width_mm`, `original_weight_kg` | Immutable |
| Operation | `big_slitting_operations.operation_date`, `reference`, `remarks`, `status`, `completed_at` | One per parent |
| Record line | `big_slitting_children.child_code`, `child_type`, `width_mm`, `weight_kg` | Coil and waste IDs unique (FR-SLT-028); values above 0 |
| Inventory | `big_slitting_children` with `child_type = 'coil'`, `status = 'available'`, no `washing_run_coils` row | Same rule as Washing's Ready to wash; no new data |
| Child status | `big_slitting_children.status` | Coil `available` / `consumed`; waste `recorded` |
| Ledger time | `big_slitting_children.created_at` | Set by the database |
| Save | `add_big_slitting_children(…)` | One transaction; locks the parent; refuses a save leaving more than the tolerance (FR-SLT-030) |
| Tolerance % | `big_slitting_settings.tolerance_pct` (one row, default 1) | Read by everyone signed in; no app user can write it |
| Tolerance waste | `big_slitting_children.is_tolerance_waste`, `width_mm` empty | Only for automatic tolerance waste |
| Tolerance used | `big_slitting_operations.completion_tolerance_pct` | Set when the operation completes; never changes; shown "–" when empty (completed before PROP-009) |
| Complete within tolerance | `complete_big_slitting_operation(operation_id)` | Locks the parent; completes only at 0 kg or within the tolerance; doing it twice has no extra effect |

**V2 migrations:**

| Migration | What | Status |
|---|---|---|
| Width | Remove `if v_width_total>v_parent.width_mm then raise exception 'Total child width exceeds original parent width'` from `add_big_slitting_children` | **Approved 2026-11-23**; applied 2026-11-24 |
| Tolerance (PROP-009) | Tolerance setting (default 1%, no client writes); tolerance waste rows without width; unique waste IDs; `add_big_slitting_children` completes at weight left ≤ tolerance and inserts the tolerance waste row in the same transaction; `complete_big_slitting_operation` completes a Not finished coil already within the tolerance; the % is kept on the operation; `add_big_slitting_children` refuses a save leaving more than the tolerance (FR-SLT-030) | **Needs approval to apply** |

## 7. Nielsen's 10 heuristics

| # | Heuristic | Where it's met |
|---|---|---|
| 1 | Visibility of system status | Weight bar with kg left and %, "Record {n} kg more", status pill, toasts |
| 2 | Match with the real world | Parent and child coils, mm/kg, edge trim as waste, tag-like IDs |
| 3 | User control and freedom | Remove a line, discard prompt, Back to edit |
| 4 | Consistency and standards | Work-list, Inventory and History tabs, rows and review step as Receiving and Washing |
| 5 | Error prevention | Over-weight and under-recording blocked; duplicate IDs caught; review before an irreversible save |
| 6 | Recognition rather than recall | Parent size and weight on every screen including the review |
| 7 | Flexibility and efficiency | Tap a coil to start, suggested IDs, auto-completion within 1% |
| 8 | Minimalist design | No New slitting button or chooser; a Complete button only when the coil is already within the tolerance; one line per record |
| 9 | Recover from errors | Exact amounts in messages ("Reduce weight by 30 kg") |
| 10 | Help and documentation | One-line hints on kg meaning and on how completion works |

## 8. Acceptance criteria

1. The screen opens on Available coils: Not finished parents first (kg left in amber), then received parents; tapping one opens Record outputs. Tabs: Available coils, Inventory, History.
2. History shows every operation with its slit coils, always open; search finds parent and child IDs.
3. Inventory lists only slit coils with no washing record (waste never), with the coil count and total kg; a coil started in Washing disappears from it.
4. New lines suggest CCC-A, CCC-B …; waste lines CCC-W1 …; numbers continue after earlier saves.
5. The weight bar updates on every keystroke; there is no width bar.
6. Weight over the parent blocks saving with the exact amount; widths totalling more than the parent are accepted.
7. A duplicate child coil or waste ID (any case, any parent) is rejected.
8. A save leaving 0 kg completes the operation. A save leaving ≤ 1% (e.g. 65 kg of 7,980) completes it and adds a Tolerance waste record for the rest. Leaving more (e.g. 90 kg, 1.13%) can't be saved ("Record 10.2 kg more to continue"). Exactly 1% (79.8 kg of 7,980) completes; 79.801 kg doesn't.
9. A save leaving more than the tolerance (e.g. 20 kg of 1,000, 2%) is blocked with "Record 10 kg more to continue" and refused by the database. Record outputs has no width bar.
10. The review shows the parent's size and weight, kg left with %, and the reason for the resulting status.
11. No In progress state is created; a double tap on Save creates each record once.
12. A completed operation offers no actions and can't be reopened.
13. A Not finished operation already within the tolerance shows **Complete {parent}**; confirming completes it and adds the Tolerance waste record, with no manual waste record. A double tap completes it once.
14. A completed operation shows the tolerance % that applied, or "–" if it completed before PROP-009.

## 9. Open items

- Paging or server-side search once operations pass a few hundred.
- Waste IDs saved before the tolerance migration may already repeat. If they do, applying the migration stops with a list of the repeated IDs, and they need a decision before it can be applied.

## 10. Implementation

### V2 (2026-11-23, PR #38)

| Screen / part | Requirements | Where |
|---|---|---|
| Tabs **Available coils** (default) and **History**, with counts and search; no New slitting button | FR-SLT-009 | `app/(app)/big-slitting.tsx` |
| Available coils: in-progress parents first (kg left, amber), then received parents with no operation; tap opens Record outputs | FR-SLT-010 | `big-slitting.tsx`, using `SlittingRepository.listReadyParents` and `listOperations`. The Choose parent screen (`slitting-parent.tsx`) is removed. |
| History: every operation grouped with its slit coils, always open | FR-SLT-024 | `big-slitting.tsx` |
| Weight-only validation; width bar is information only (grey when over) | FR-SLT-014, FR-SLT-023; FR-SLT-022 withdrawn | `src/features/slitting/slitting-math.ts`, `src/features/slitting/ui.tsx` (`BalancePanel`) |
| Width ceiling removed in the database | FR-SLT-023 (PROP-008, approved 2026-11-23) | `supabase/migrations/20261123170000_big_slitting_width_not_validated.sql`; tests: `supabase/tests/big_slitting_v2.test.sql` |
| Review: parent card with size and weight, record count and kg, kg left with %, status and a one-line reason; no mm totals | FR-SLT-017 | `app/(app)/slitting-record.tsx` |

**Not in PR #38:** the 1% tolerance (FR-SLT-015 tolerance part, FR-SLT-025, FR-SLT-026) needs its own migration (PROP-009). Until it ships, an operation completes only at exactly 0 kg, and the review and operation hints say so.

**Tolerance setting until roles exist (DEC-033):** it will be stored in a settings table that no app user can write, and shown read-only in Settings. It changes only through a reviewed database migration until the roles work (`roles-and-access`, step 2) adds an admin screen.

### Tolerance (2026-11-24, PROP-009)

| Part | Requirements | Where |
|---|---|---|
| Completion within the tolerance, Tolerance waste, unique waste IDs, completion final, % per operation | FR-SLT-015, 016, 025, 028, 029 | `supabase/migrations/20261124170000_big_slitting_tolerance.sql`; tests `supabase/tests/big_slitting_tolerance.test.sql` (26 assertions). Schema notes: [23-parent-child-coil-ledger.md](23-parent-child-coil-ledger.md). |
| Exact comparison, outcome, tolerance kg and % display | FR-SLT-015, 017 | `src/features/slitting/slitting-math.ts` (`isWithinTolerance`, `completionOutcome`, `toleranceKgMilli`, `leftPercent`); unit tests `src/features/slitting/tolerance.test.mjs` |
| Review: Tolerance row, "Completes", reason line naming the Tolerance waste ID, **Save and complete {parent}** | FR-SLT-017, 025 | `app/(app)/slitting-record.tsx`. The review waits for the tolerance to load, so it never describes a different outcome from the database. |
| **Complete {parent}** with confirmation for an operation already within the tolerance | FR-SLT-027 | `app/(app)/big-slitting-operation.tsx` and `slitting-record.tsx` → `complete_big_slitting_operation()`; dialog `CompleteToleranceDialog` in `src/features/slitting/ui.tsx`. Available coils shows "Within tolerance · ready to complete" (`big-slitting.tsx`). |
| Ledger and History: "Tolerance waste · auto", width "–"; completed summary with tolerance waste and "Tolerance used"; toast "{parent} completed within tolerance. {kg} kg recorded as {ID}." | FR-SLT-019, 024, 025, 029 | `big-slitting-operation.tsx`, `big-slitting.tsx` |
| Waste IDs checked before saving | FR-SLT-028 | `src/lib/coil-id-lookup.ts` now checks waste records too; Record outputs checks waste lines as well as coil lines. |
| Tolerance shown read-only | FR-SLT-026 | `app/(app)/settings.tsx` ("Big Slitting tolerance · read-only") |

**Rollout order:** the app reads the new columns, so the migration must be applied before this app update reaches phones (an OTA update publishes on merge). The database part (its own PR) is merged and applied first; this app part is merged after.

### Bookkeeping only (2026-11-25, DEC-036)

| Part | Requirements | Where |
|---|---|---|
| Database refuses a save that leaves more than the tolerance; it always finishes the operation otherwise. Unfinished (legacy) operations can still be finished. | FR-SLT-030 | `supabase/migrations/20261125170000_big_slitting_every_save_completes.sql` (PROP-010, applied to the remote project 2026-11-25); tests in `big_slitting_tolerance.test.sql` sections 2, 5 and 6; `big_slitting.test.sql`, `big_slitting_v2.test.sql` and `washing.test.sql` now record each parent in one save. |
| Review button blocked with "Record {n} kg more to continue" | FR-SLT-018, 030 | `firstSlittingProblem(…, toleranceMilli)` and `kgToFinishMilli` in `slitting-math.ts`; unit tests in `tolerance.test.mjs` |
| Width bar removed; weight bar green at 0 kg or within the tolerance | FR-SLT-014 | `BalancePanel` in `src/features/slitting/ui.tsx` |
| "In progress" wording replaced by "Not finished" (legacy only); operation screen offers **Record the rest** | FR-SLT-010, 019, 024 | `ui.tsx`, `big-slitting.tsx`, `big-slitting-operation.tsx`, `slitting-record.tsx` |
| Review rows no longer clip long labels or values on narrow phones | FR-SLT-017 | `flowStyles.dt` / `dd` in `ui.tsx` |

### Inventory and design fixes (2026-11-26, DEC-037)

| Part | Requirements | Where |
|---|---|---|
| Inventory tab: slit coils with no washing record, newest slit first, "{n} coils · {kg} kg waiting for washing", read-only. Washing's start refreshes it (it invalidates the Big Slitting queries). | FR-SLT-009, 031 | `SlittingRepository.listInventory()`, `useSlittingInventory`, `app/(app)/big-slitting.tsx`. Reads only, under the existing RLS select grants on `big_slitting_children`, `big_slitting_operations`, `parent_coils` and `washing_run_coils`. |
| History child rows show the status only; header "Slit coil · status" | FR-SLT-024 | `app/(app)/big-slitting.tsx` |
| "Tolerance used" always shown; "–" when none applied. The tolerance migration stored 0 for operations completed before it, so 0 with a completion time before 2026-11-24 18:13 UTC (when it was applied) shows "–". | FR-SLT-029 | `toleranceUsedLabel` and `TOLERANCE_APPLIED_AT` in `slitting-math.ts`; unit tests in `tolerance.test.mjs` |
| Review line at 0 kg "All {kg} kg recorded. Saving completes {parent}."; Available coils hint; empty and no-match texts | FR-SLT-010, 017 | `slitting-record.tsx`, `big-slitting.tsx` |

### V1 behaviour kept (2026-11-21, PR #33)

- **Exact maths:** weights and widths are summed as integer thousandths, so the app's "0 kg left" matches the database's exact `numeric` comparison.
- **Suggested IDs:** `{parent}-{letter}` for coils (DEC-043; never W) and `{parent}-W{n}` for waste, continuing after the highest letter or number in saved records. A line's ID is re-suggested when its type changes, unless the operator typed their own. Waste IDs are sent as `child_code`.
- **Duplicate child coil IDs:** checked against receiving entries, parent coils and child coils, ignoring case (`src/lib/coil-id-lookup.ts`).
- **Fresh start:** Record outputs starts fresh on every visit. Suggestions wait for current data, so Add records never repeats a saved ID.
- **Idempotency:** one key per review attempt (FR-SLT-021).
- **Save errors:** a duplicate goes back to its line; a limit reached because someone else saved first refreshes the balance; a network error keeps the operator on the review screen.
- **Completion:** no Complete button. `complete_big_slitting_operation()` isn't called from the app. (The tolerance PR changes this for a coil already within the tolerance, FR-SLT-027.)

**Verification:**

- Typecheck, lint and unit tests (32) pass locally.
- Database tests: 54/54 passed in CI, including `big_slitting_v2.test.sql`.
- Not yet verified: on-device checks against section 8.