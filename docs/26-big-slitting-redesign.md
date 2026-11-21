# Big Slitting — Functional Requirements (UI redesign)

**Status:** Design reviewed by the product owner, 2026-11-20. Implemented in the app (see section 10); device verification pending.
**Visual reference:** [design/big-slitting-flow.html](design/big-slitting-flow.html).
**Builds on:** [23-parent-child-coil-ledger.md](23-parent-child-coil-ledger.md) (current schema rules) and [22-cumulative-big-slitting-operations.md](22-cumulative-big-slitting-operations.md).
**Note:** the traceability register cites FR-SLT-001–008, but those IDs aren't defined in any document in `docs/`. The new IDs below start at FR-SLT-009 so they can't collide. Defining 001–008 is still an open item (section 9).

## 1. Product-owner decisions (2026-11-20)

| Question | Owner answer | Recorded as |
|---|---|---|
| Exact 0.000 kg to complete, or a tolerance? | "no tolerance" | FR-SLT-015 |
| Suggest child IDs from the parent (CCC-1, CCC-2)? | yes | FR-SLT-012 |
| Waste IDs as CCC-W1, CCC-W2? | yes | FR-SLT-013 |
| Remove the manual Complete button? | "yes remove" | FR-SLT-016 |
| Can waste have no width? | "waste will surely have some minor width that is left over from parent child coil slitting and will have weight as well" | Waste always has width > 0 and weight > 0 (the current database rule); no migration. FR-SLT-022 |
| Compact rows, Nielsen heuristics, existing schema only (carried over from Receiving) | Approved for Receiving; applied here | FR-SLT-009, section 7 |

## 2. Requirements

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SLT-009 | The Big Slitting screen shall list one compact row per operation: parent coil ID, status and start date; number of child coils; weight still to record (kg). A count bar (All, In progress, Completed) shall show totals and work as a single-select filter. **New slitting** shall be the first control on the screen. | P1 | UI |
| FR-SLT-010 | **New slitting** shall open a list of parent coils with status `available` that have no operation yet, showing coil ID, received date, thickness × width (mm) and weight (kg), with search. Coils already being slit shall not appear; they are continued from their operation. | P0 | UI / API |
| FR-SLT-011 | Records shall be entered as one line each: type (Coil / Waste), child ID, width (mm), measured weight (kg). Lines can be added and removed before saving. | P1 | UI |
| FR-SLT-012 | A new child coil line shall suggest the next parent-based ID: `{parent}-{n}`, where n follows the highest existing number for that parent (CCC-1, CCC-2, …). The operator can type over it. | P1 | UI |
| FR-SLT-013 | A new waste line shall suggest `{parent}-W{n}` (CCC-W1, CCC-W2, …) and send it as `child_code`, so the database doesn't generate a `WASTE-` + 32-character code. | P1 | UI / DB |
| FR-SLT-014 | A balance panel shall show live, while typing: width used of the parent width (mm), with mm free, and weight used of the parent weight (kg), with kg left. Both include records already saved. Going over turns the bar red and shows the amount over. | P0 | UI |
| FR-SLT-015 | An operation shall complete only when the remaining weight is exactly 0.000 kg (remaining = original parent weight − every child coil and waste weight). There is no tolerance. Any leftover must be recorded as a child coil or as waste. | P0 | DB / E2E |
| FR-SLT-016 | There shall be no manual Complete button. When a save brings the remaining weight to 0, the operation shall be completed and the parent set to `consumed` in the same transaction (the existing `add_big_slitting_children` behaviour). | P0 | DB / UI |
| FR-SLT-017 | Before saving, a review screen shall list every record, the totals of this save and what will be left on the parent afterwards, and warn that records can't be edited or deleted. **Back to edit** keeps every line. | P0 | UI |
| FR-SLT-018 | Save shall be disabled until every line is valid. Its label shall name the first problem, e.g. "Enter width on record 2", "Child ID CCC-1 already exists" or "Reduce weight by 30 kg to continue". | P1 | UI |
| FR-SLT-019 | The operation screen shall show the parent (size, weight, start date, reference), the balance panel and the child ledger (ID, type or status, width, weight, time). **Add records** is offered while the operation is in progress; a completed operation is read-only. | P1 | UI |
| FR-SLT-020 | Operation date (default today), reference and remarks shall be collected only with the first records of an operation, folded under "Operation details". They're not asked again when adding records later. | P2 | UI |
| FR-SLT-021 | Save shall send one idempotency key per attempt, so a double tap or retry doesn't duplicate records. | P0 | DB / E2E |
| FR-SLT-022 | Waste is the width and weight left over from slitting, so every waste record has width > 0 and weight > 0. A save shall be blocked if it would use the full parent width while weight is still left, because the remaining weight could then never be recorded. Message: "Leave width for the waste: {n} kg still to record." | P0 | UI |

Rules already enforced by the database:
- one operation per parent coil;
- parent ID, width, thickness and original weight can't be changed;
- child coil IDs are unique across parent coils, child coils and receiving entries (ignoring case);
- width and weight must be above 0;
- total width can't exceed the parent width;
- total weight can't exceed the parent weight;
- saved records can't be edited.

## 3. Flow

Operations list → New slitting → Choose parent coil → Record outputs → Check and save → Operation screen.

While weight is left, **Add records** returns to Record outputs. When a save reaches 0 kg, the operation shows Completed and the parent becomes Used up in Receiving.

## 4. Screens

### 4.1 Operations list
- **Top to bottom:** app bar with back arrow; **New slitting** (full width); search (parent or child coil ID, any part, ignoring case); count bar; list.
- **Columns:**
  - Parent coil · status · date
  - Coils: number of child coils
  - Left kg: amber while in progress, 0 when completed
  - Chevron: the row opens the operation screen
- **Order:** operation date newest first, then created time newest first.
- **States:** loading placeholders; empty ("No slitting yet. Tap New slitting to cut the first coil."); no match ("No operations match. Clear the search or pick another filter."); load error with Retry.

### 4.2 Choose parent coil
- Search and the list of ready coils (FR-SLT-010), newest first.
- Hint: "Coils already being slit aren't listed here. Open them from the operations list to add more records."
- Empty: "No coils are ready to slit. Receive a coil first."

### 4.3 Record outputs
- **Parent strip:** coil ID, thickness × width, original weight.
- **Balance panel** (FR-SLT-014).
- **Record lines** (FR-SLT-011 to FR-SLT-013); the × on a line removes it.

**Line validation:**

| Problem | Message |
|---|---|
| Child coil ID empty | "Enter a child ID" |
| ID duplicated within the lines or in the database | "Child ID CCC-1 already exists" |
| Width or weight not a number above 0 with at most 3 decimals | "Use a number above 0" |
| Total width over the parent | "Reduce width by 10 mm to continue" |
| Total weight over the parent | "Reduce weight by 30 kg to continue" |
| Full width used while weight is left | "Leave width for the waste: 30 kg still to record" (FR-SLT-022) |

- **Operation details** (first save only, FR-SLT-020).
- **Bottom button:** "Review N records", or the first problem (FR-SLT-018).
- **× (close)** with unsaved lines asks "Discard these records?".

### 4.4 Check and save
- Warning, records list, "This save", "Left on {parent} after saving" and the resulting status (FR-SLT-017).
- **Save N records** shows "Saving…" while the request runs.
- **Errors:**
  - A duplicate ID or a limit reached by someone else returns to the lines, with the database message mapped to the field.
  - A network error stays on the screen with "Couldn't save. Check your connection and try again."

### 4.5 Operation screen
- **In progress:** balance, ledger, the hint "Record the last {n} kg as another child coil or as waste. The operation completes automatically when 0 kg is left.", and **Add records**.
- **Completed:** both bars full and green; summary of usable child coils (count, kg), waste (count, kg) and completed time; no actions.
- **Toasts:** "2 records saved. 90 kg left on CCC." or "CCC completed. CCC-1 and CCC-2 are available for the next stage."

## 5. Out of scope
- Editing or deleting saved records.
- Partial or batch records.
- Before/after scale readings of the parent (DEC-027).
- Trim disposition and loss classification (open business decisions).
- Later stages (pickling, rolling, small slitting).

## 6. Data mapping (existing Supabase schema only)

| On screen | Supabase | Database rule |
|---|---|---|
| Ready to slit | `parent_coils.status = 'available'` | `reserved` after the first records, `consumed` at 0 kg |
| Parent size and weight | `parent_coils.thickness_mm`, `width_mm`, `original_weight_kg` | Immutable (trigger) |
| Operation | `big_slitting_operations.operation_date`, `reference`, `remarks`, `status`, `completed_at` | One per parent; details set on the first save |
| Record line | `big_slitting_children.child_code`, `child_type`, `width_mm`, `weight_kg` | Coil IDs unique; values above 0 |
| Child status | `big_slitting_children.status` | Coil: `available` / `consumed`. Waste: `recorded`. |
| Ledger time | `big_slitting_children.created_at` | Set by the database |
| Save | `add_big_slitting_children(date, reference, parent, children, remarks, idempotency_key)` | One transaction; locks the parent; completes at 0 kg |

No new columns or functions are needed for this design. `complete_big_slitting_operation()` is no longer called from the app.

## 7. Nielsen's 10 heuristics check

| # | Heuristic | Where it's met |
|---|---|---|
| 1 | Visibility of system status | Live width and weight bars, status pill, Left kg column, toasts |
| 2 | Match with the real world | Parent and child coils, mm/kg, edge trim as waste, tag-like IDs (CCC-1) |
| 3 | User control and freedom | Remove a line, discard prompt, Back to edit, records over several sittings |
| 4 | Consistency and standards | Same rows, count bar, review step and button placement as Receiving |
| 5 | Error prevention | Over-limit blocks saving, duplicate ID check, review before saves that can't be changed |
| 6 | Recognition rather than recall | Parent size and weight on every screen, balance after saving on the review |
| 7 | Flexibility and efficiency | Suggested IDs, date defaults to today, search across parent and child IDs |
| 8 | Minimalist design | One line per record, details folded, no Complete button |
| 9 | Recover from errors | Exact amounts in messages ("Reduce weight by 30 kg"), the field is highlighted |
| 10 | Help and documentation | One-line hints: why a coil isn't listed, how completion works |

## 8. Acceptance criteria

1. The list fits at least 5 operations on a 6-inch phone, and the counts filter it.
2. Only `available` parents without an operation appear in Choose parent coil.
3. New lines suggest CCC-1, CCC-2, …; waste lines suggest CCC-W1, …. Numbers continue after records saved earlier.
4. The balance updates on every keystroke and includes records saved earlier.
5. Saving is blocked when width or weight would go over the parent; the button states the exact amount.
6. A duplicate child coil ID (any letter case, any parent) is rejected.
7. A save that reaches exactly 0.000 kg completes the operation and sets the parent to Used up; any other total leaves it In progress.
8. There is no Complete button anywhere.
9. A double tap on Save creates each record once.
10. A completed operation offers no actions.

## 9. Open items

- ~~Width blocks completion~~ **Resolved 2026-11-20:** waste always has some width and weight (owner). No migration; FR-SLT-022 prevents a save that would leave weight with no width.
- **Define FR-SLT-001–008** in the repository FRD (see the note at the top).
- **Large lists:** paging or server-side search once operations pass a few hundred.

## 10. Implementation (2026-11-21)

No database change. Every rule below that touches stored data is enforced by the existing `add_big_slitting_children()` function; the app adds early, field-level feedback.

| Screen | Requirements | Where |
|---|---|---|
| Operations list | FR-SLT-009 | `app/(app)/big-slitting.tsx` |
| Choose parent coil | FR-SLT-010 | `app/(app)/slitting-parent.tsx` (`SlittingRepository.listReadyParents`: status `available` with no operation) |
| Record outputs and Check and save | FR-SLT-011–018, 020–022 | `app/(app)/slitting-record.tsx` (replaces `new-big-slitting.tsx`) |
| Operation screen | FR-SLT-016, 019 | `app/(app)/big-slitting-operation.tsx` |
| Balance, suggested IDs, line rules | FR-SLT-012–015, 018, 022 | `src/features/slitting/slitting-math.ts` (unit tests: `slitting.test.mjs`) |

**How it works:**

- Width and weight are summed as integer thousandths (mm × 1000, grams), never as floating-point numbers. That way the client's "0 kg left" agrees with the database's exact `numeric` comparison (FR-SLT-015).
- **Suggested IDs:**
  - New coil lines suggest `{parent}-{n}` and waste lines suggest `{parent}-W{n}`. Numbering continues after records saved earlier and lines already on screen.
  - Switching a line's type re-suggests the ID unless the operator typed their own.
  - Waste lines send their ID as `child_code`, so the database no longer generates `WASTE-…` codes.
- **Duplicate child IDs:** child coil IDs are checked against receiving entries, parent coils and child coils, ignoring case (`src/lib/coil-id-lookup.ts`, shared with Receiving). The check runs when the ID field is left and again before review. Duplicates within the lines and against this operation's saved records are caught locally.
- **Fresh start on every visit:** the Record outputs screen starts over each time it is opened. Its starting line is only suggested once the coil's current records have loaded, and lines whose ID wasn't typed over are re-numbered when saved records change. Without this, **Add records** after a save repeated an ID that had just been saved (found in the merge review of PR #33).
- **Idempotency:** each review gets one idempotency key (FR-SLT-021). Retrying from the review screen reuses it, and going back to edit starts a new attempt.
- **Save errors:**
  - A duplicate rejected by the database returns to the lines with the message on that line.
  - A limit reached because someone else saved records first refreshes the balance and shows a notice.
  - Network errors keep the operator on the review screen.
- **Completion:** the app no longer calls `complete_big_slitting_operation()`. The operation completes in the same transaction as the save that reaches 0 kg (FR-SLT-016).
- **Operation details:** operation date (calendar picker), reference and remarks are only asked on the first save (FR-SLT-020).

**Verification:**

- Typecheck, lint and unit tests (balance, IDs, line rules) pass locally.
- Not yet verified: on-device checks against the acceptance criteria in section 8.
