# HR Coil Receiving — Functional Requirements (UI redesign)

**Status:** Approved design by product owner, 2026-11-20. Implemented in the app with an interim two-call save (see section 11); PROP-006 migration pending. **V2 (2026-11-23):** Available / History tabs, one-line received date, Save & add next / Save & close, operator view behind an access check; see section 12.
**Visual reference:** `User Flow Design/23-11-2026-V2/receiving-flow.html` (V2).
**Builds on:** existing FRD IDs FR-REC-005 to FR-REC-012 and NFR-UX-001/002 in [03-functional-requirements-specification.md](03-functional-requirements-specification.md). New IDs below start at FR-REC-013.

## 1. Product-owner directions (2026-11-20)

| Direction (owner wording) | Recorded as |
|---|---|
| "optimize spacing so grid or narrow data row would be preferable keeping in 10 heuristics of nielsen" | FR-REC-016, FR-REC-017; Nielsen review in section 8 |
| "remove post as parent" | FR-REC-013 |
| "remove and add empty coil id field text" | FR-REC-015 |
| "check supabase schema for available fields only" | Section 6: every field maps to an existing column |
| "love it" / "seems okay" (final flow) | Design approved |

## 2. Requirements

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-REC-013 | Saving a received coil shall finish receiving and make the coil available for Big Slitting in the same action. There shall be no separate "Post as parent coil" step. The receiving entry, parent coil and receipt movement shall be created in one transaction. (PROP-006) | P0 | DB / E2E |
| FR-REC-014 | Before a coil is saved, the app shall show a summary of every entered value, warn that the entry can't be edited or deleted afterwards (REC-001: now "Only someone with Edit access can change it later, with a reason", FR-REC-031), and offer "Back to edit" with all values kept. | P0 | UI / E2E |
| FR-REC-015 | Coil ID shall be a single text field, empty by default. Left empty, the database assigns a `COIL-` + 12-character ID (`coil_id_source = 'system'`). Typed, the trimmed value is stored (`'user'`). The app shall not show a temporary ID that differs from the one saved. | P0 | UI / DB |
| FR-REC-016 | The receiving register shall show one compact row per coil (minimum 50 px): coil ID, status and entry date; thickness × width (mm); weight (kg). It shall fit at least 5 coils on a 6-inch phone without horizontal scrolling. Order: entry date newest first, then created time newest first. | P1 | UI |
| FR-REC-017 | A count bar (All, Available, In slitting, Used up) shall show totals and work as a single-select status filter. | P1 | UI |
| FR-REC-018 | Mistakes shall be shown under the field as the operator types or leaves the field. The save path button shall stay disabled and its label shall name the first missing or invalid field. | P1 | UI |
| FR-REC-019 | Coil weight shall also be displayed in tonnes (kg ÷ 1000, 3 decimals) while typing and on the review screen. Tonnes are never stored. | P2 | UI |
| FR-REC-020 | Entry date shall be chosen from a calendar picker, defaulting to today. | P1 | UI |
| FR-REC-021 | (REC-001: replaced by the coil screen, FR-REC-026 and 030.) Tapping a register row shall open a read-only history: who saved the coil and when, and when it was received into stock. No edit, delete or post action is offered (FR-REC-010, FR-REC-011). | P1 | UI / API |
| FR-REC-022 | Save shall be protected against double taps and retries with one idempotency key per attempt, so only one coil is created. | P0 | DB / E2E |

Existing requirements that still apply: FR-REC-006 (required fields), FR-REC-007 (optional references), FR-REC-009 (grid, newest first), FR-REC-010/011 (no edit, no delete), FR-REC-012 with DEC-024 (correction request hidden), NFR-UX-001 (loading, empty, success and error states), NFR-UX-002 (confirmation and no duplicate submission).

## 3. Flow

Register → Receive coil (form) → Check before saving → Saved, back on the register with the new coil highlighted.

## 4. Screens

### 4.1 Register

- **Top to bottom:** app bar with back arrow; **Receive new coil** button (48 px, full width); search field (coil ID, any part, ignoring case); count bar; coil list.
- **Row:** coil ID in monospace; below it a status dot, the status word and the date (`20 Nov`); then `2.5 × 1250` and `7,980`, both right-aligned; then a chevron.
- **Status words:**

| Status word | Dot colour | Database value |
|---|---|---|
| Available | Green | `available` |
| In slitting | Teal | `reserved` |
| Used up | Grey | `consumed` |

  The word is always shown with the dot; colour is never the only signal.
- **Counts** show register totals and don't change with the search text.

**States:**

| State | Shows |
|---|---|
| Loading | Placeholder rows; the count bar shows "–" |
| Empty register | "No coils received yet. Tap Receive new coil to add the first one." |
| Empty after search or filter | "No coils match. Clear the search or pick another filter." |
| Load error | "Couldn't load coils. Check your connection." with a Retry button |

### 4.2 Receive coil

| Field | Required | Input | Rule and message |
|---|---|---|---|
| Coil ID | No | Text, empty, placeholder "Enter tag ID" | Helper: "Leave empty to get an automatic COIL-… ID." Duplicate (ignoring case): "This coil ID already exists. Use a different ID." |
| Thickness | Yes | Decimal keypad, "mm" inside the field | Number above 0, at most 3 decimals: "Use a number above 0, e.g. 2.8" |
| Width | Yes | Decimal keypad, "mm" | Number above 0, at most 3 decimals |
| Coil weight | Yes | Decimal keypad, "kg" | Number above 0, at most 3 decimals. Live helper "= 8.105 t" |
| Entry date | Yes | Calendar, defaults to today | "Pick the date the coil arrived." |
| Source, Bilty / delivery document no., Coil certificate reference | No | Folded under "Add references (optional)" | When folded, shows what was added, e.g. "Added: Bilty no." |

- An empty required field shows "Required" after the operator leaves it.
- **Bottom button:** disabled with "Enter width to continue" or "Fix weight to continue" until the form is valid, then **Review coil**.
- **× (close):** if anything has been typed, asks "Discard this coil?" with Discard and Keep editing.

### 4.3 Check before saving

- **Warning:** "Once saved, this coil is ready for Big Slitting and can't be edited or deleted. Compare these values with the coil tag."
- **Summary:** every value; weight shown large with tonnes underneath; a blank coil ID shows "Assigned automatically when saved".
- **Save coil:** "Saving…" and disabled while the request runs.
- **Back to edit:** returns to the form with all values kept.
- **Duplicate coil ID:** back to the form with the message on the Coil ID field.
- **Network or server error:** stays on this screen with "Couldn't save. Check your connection and try again."; values are kept.

### 4.4 After saving

Back on the register, the new coil is at the top with a short highlight (about 3 seconds) and the counts are updated. Toast: "{coil ID} saved. It's ready for Big Slitting." The form resets.

## 5. Out of scope

- Editing, deleting or posting a saved coil.
- The correction-request form (still hidden, DEC-024).
- Barcode scanning, scale integration, purchase orders and label printing.

## 6. Data mapping (existing Supabase schema only)

| On screen | Supabase | Database rule |
|---|---|---|
| Coil ID | `receiving_drafts.coil_id`, `coil_id_source` | Unique, ignoring case; default `COIL-` + 12 characters |
| Thickness, Width | `thickness_mm`, `width_mm` | numeric(12,3), greater than 0 |
| Coil weight | `weight_kg` | numeric(18,3), greater than 0 |
| Entry date | `entry_date` | date, required |
| References | `source`, `bilty_number`, `certification_reference` | Optional text |
| Status | `parent_coils.status`, linked by `source_receiving_draft_id` | `available` / `reserved` / `consumed` |
| History | `receiving_draft_audit` (actor, time); `coil_movements` `receipt` row | Written by the database |

No new columns are needed. FR-REC-013 needs one new database function (section 7).

## 7. Implementation note and decision needed

Today saving and posting are two separate calls: an insert into `receiving_drafts`, then `post_receiving_draft()`. If the second call fails, the coil is saved but never reaches Big Slitting.

**Proposal for approval (PROP-006):** a new migration adds one `security definer` function that inserts the entry and posts it in one transaction, with an idempotency key. The Save button calls only that function.

**Needs product-owner approval:** applying this migration.

## 8. Nielsen's 10 heuristics check

| # | Heuristic | Where it's met |
|---|---|---|
| 1 | Visibility of system status | Count bar, status dot and word, live tonnes, toast, new-row highlight |
| 2 | Match with the real world | mm / kg / t, tag ID, "bilty", plain status words |
| 3 | User control and freedom | Close with discard prompt; Back to edit keeps values |
| 4 | Consistency and standards | One row layout; one main button per screen in the same place; Material components |
| 5 | Error prevention | Review before an unchangeable save, number keypads, calendar, duplicate ID check, disabled button |
| 6 | Recognition rather than recall | Units in fields, summary with labels, counts on filters |
| 7 | Flexibility and efficiency | Search, tap-to-filter, blank ID = automatic, date defaults to today |
| 8 | Minimalist design | Compact rows; optional fields folded; no Post step |
| 9 | Recover from errors | Messages under the field say how to fix it; the button names the field |
| 10 | Help and documentation | Helper text for coil ID and weight; warning on the review screen |

## 9. Acceptance criteria

1. At least 5 coils are visible on a 6-inch Android phone, with no horizontal scrolling.
2. Counts match each status, and tapping a count filters the list.
3. A blank coil ID is saved as `COIL-…` with `coil_id_source = 'system'`; a typed ID is saved trimmed with `'user'`.
4. A duplicate ID in any letter case is rejected on the Coil ID field.
5. The review button stays disabled and names the field until the form is valid.
6. A double tap on Save coil creates exactly one entry and one parent coil.
7. A saved coil appears in Big Slitting's available parent coils with no further action.
8. If the connection drops during Save, no partial record remains and the values are kept for retry.
9. Loading, empty, filtered-empty and error states match section 4.1.
10. No screen offers edit, delete or post for a saved coil.

## 10. Open items

- PROP-006 migration approval (blocks FR-REC-013 and FR-REC-022).
- Older entries saved without a parent coil: proposed one-time posting as part of the PROP-006 migration.
- Should future entry dates be blocked? Should thickness, width and weight have allowed ranges? (Business rules, not set.)
- Paging or server-side search once the register passes a few hundred coils.

## 11. Implementation (2026-11-20)

The product owner chose to ship the redesign app-side first and follow with PROP-006 in a separate PR (DEC-029).

| Area | Where |
|---|---|
| Register, count-bar filter, search, history sheet | `app/(app)/receiving.tsx` |
| Receive coil form and Check before saving | `app/(app)/receive-coil.tsx` |
| Save then post, duplicate check, history | `src/features/receiving/services/receiving.service.ts`, `repositories/supabase-receiving.repository.ts` |
| Field rules, button label, tonnes, dates | `services/receiving-validation.ts`, `services/receiving-format.ts` (unit tests: `services/receiving.test.mjs`) |
| Calendar picker (FR-REC-020) | `react-native-paper-dates` 0.24.1, JavaScript only, so it ships over OTA |

**Interim save behaviour (until PROP-006):**

- **Save coil** inserts into `receiving_drafts` and then calls `post_receiving_draft()`. Posting is idempotent and is retried once.
- A typed coil ID is checked against receiving entries, parent coils and child coils, ignoring case, before the insert. That way `post_receiving_draft()` can't reject it afterwards.
- If posting still fails, the entry shows as **Not finished** (amber dot) in the register. Its history sheet offers **Finish**, which posts it again. This is the only action offered on a saved coil, and it can't change any values.
- **FR-REC-022 is partly met.** The button is disabled while saving and guarded against double taps. However, a retry after a dropped response can still create a second system-ID entry. The full idempotency-key guarantee and the single transaction (FR-REC-013) arrive with PROP-006.

**Verification:**

- Typecheck, lint, unit tests and an Android JS bundle export passed locally.
- Not yet verified: on-device checks against acceptance criteria 1–10, and database verification.

**Fix, 2026-11-21:**

- The first release (PR #31, OTA published 2026-11-20 23:23 PKT) crashed with "No QueryClient set" whenever Receiving was opened.
  - Cause: the history sheet uses a TanStack Query hook inside a react-native-paper `<Portal>`. Portals render at the `PaperProvider` level, which sat outside `QueryClientProvider`.
  - Fix: `src/providers/app-providers.tsx` now puts `QueryClientProvider` outside `PaperProvider`, so any Portal content can use queries.
- On Android, the keyboard covered the focused field (e.g. Coil certificate reference).
  - Cause: SDK 54 renders edge-to-edge, so the window no longer resizes for the keyboard.
  - Fix: the Receive coil form now uses `KeyboardAvoidingView` with `padding` on Android as well.
- A slow coil-ID duplicate check could apply its result to an ID the operator had since edited. Results for a stale ID are now ignored.
- **Device check (Expo Go, SDK 54, Android), reported by the product owner:**
  - The register opens.
  - The form keeps the focused field above the keyboard.
  - Receive coil → Review → Save works.
  - The full acceptance list in section 9 is still to be completed.

## 12. V2 (2026-11-23)

Design: `User Flow Design/23-11-2026-V2/receiving-flow.html`, `receiving-frd.md` and `receiving-v2-changes.md` (outside the repo). Owner: "keep process very simple and ui ux minified and simplified; keep Available (the ones which are not used up or in progress) for Receive Raw Material".

### 12.1 Owner directions (2026-11-23)

| Direction (owner wording) | Recorded as |
|---|---|
| "keep Available (the ones which are not used up or in progress)" | FR-REC-016, FR-REC-017 |
| Date as one line, "with time?"; size fields "keep existing"; review as a bottom sheet "no"; "save & close / save & add next" yes; tonnes readout "keep it" | FR-REC-020, FR-REC-023 |
| "operator can see available only" | FR-REC-024 |
| "copy over the optional fields only if any entered for previous coil and keep tag id empty, width, thickness, weight empty and required" | FR-REC-023 |

### 12.2 Requirements changed or added

| ID | V2 requirement |
|---|---|
| FR-REC-016 | Two tabs with counts: **Available** (default) lists only coils whose parent coil status is `available`, each with "Received {date}". **History** lists every coil with its status dot and word (Available / In slitting / Used up / Not finished) and date. Newest first. At least 5 rows fit on a 6-inch phone with no horizontal scrolling. |
| FR-REC-017 | The four-way count bar is replaced by the two tabs. Counts: Available = coils still to slit; History = all coils. Counts don't change with the search text. |
| FR-REC-020 | The received date is one line: "Received **Today, 23 Nov · 10:42** · Change". Change opens the calendar. The time is the save time, display only; only `entry_date` is stored. A past date shows as "21 Nov 2026" without a time. |
| FR-REC-023 | Check before saving: top row **Save & add next** (primary) and **Back to edit**; below, full width, **Save & close**. Save & add next saves, shows "{coil ID} saved. Enter the next coil.", and opens a new form with only the optional references that were entered for the last coil ("References (copied from last coil)"). Coil ID, thickness, width and weight are empty (the last three required); the date is today; the cursor is on Coil ID. Save & close saves and returns to Available with the new coil highlighted. Both show "Saving…" and are disabled while saving. |
| FR-REC-024 | A receiving operator sees only Available: no tab bar and no History; a line "{n} coils available · Newest first" replaces the tabs, and the History hint is hidden. An admin sees both tabs. Until roles exist, everyone sees the admin view. The check is `useAccess().canViewHistory`. |

### 12.3 Screens and messages

- **Available tab:** hint under the list "Coils in slitting or used up are in History." Empty: "No coils waiting for slitting. Tap Receive new coil to add one."
- **History tab:** as the V1 All filter. An entry whose posting failed (Not finished) appears only here; its history sheet still offers **Finish**.
- **After saving:** Save & close lands on Available with the highlight. If posting failed, it lands on History with the Not finished toast, because that coil isn't Available.
- **Discard prompt:** after Save & add next, the copied references don't count as typed, so closing an untouched next form doesn't ask "Discard this coil?".

### 12.4 Implementation (V2)

| Part | Requirements | Where |
|---|---|---|
| Available / History tabs, counts, operator view | FR-REC-016, FR-REC-017, FR-REC-024 | `app/(app)/receiving.tsx`, using the shared `CountBar` from `src/features/slitting/ui.tsx` |
| Access check (roles step 1) | FR-REC-024 | `src/lib/access.ts`: `useAccess().canViewHistory('receiving')`, true for everyone until roles exist. UI hiding is not authorization; RLS stays the authority. |
| Received date line with time | FR-REC-020 | `app/(app)/receive-coil.tsx` |
| Save & add next / Save & close | FR-REC-023 | `app/(app)/receive-coil.tsx`. One save at a time (the existing submit guard and idempotent posting are unchanged). |

No database change. PROP-006 (single-transaction save) is still separate.

**Verification:** typecheck, lint and unit tests (32/32) pass locally. Not yet verified on a device.

## 13. Edit and delete a received coil (REC-001, 9 Dec 2026)

Owner 9 Dec 2026: "Allow Edit/delete HR recieve record by admin and record in history"; design draft 1 approved ("yes") with E1–E6 as recommended (DEC-072). Design: `User Flow Design/receiving/receiving-flow.html` steps 9–14. These replace FR-REC-010 (no edit) and the "can't be edited or deleted" text of FR-REC-014 and FR-REC-021. Delete itself is live (DEL-002, D1); the coil screen adds a button for it.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-REC-025 | Edit key: new operation key `receiving.edit` ("Edit" on the Receiving card), needs the Available view, off by default with no back-fill; Admin holds it (E1). | P1 | DB / UI |
| FR-REC-026 | Coil screen (REC-COIL): tapping a row on Available or History opens the coil: values, references, status and its history. **Edit** with `receiving.edit`; **Delete coil** with `receiving.delete` (the live DEL-002 delete: same rule, confirm and reason; grey "In use" once big slit). No keys = read only. | P1 | UI |
| FR-REC-027 | Edit form (REC-EDIT): the receive form, filled in. While Available: coil ID, thickness, width, weight, received date and references can change. Once the coil is in slitting or used up: coil ID, thickness, width and weight are locked with "{coil} was big slit on {date}. To change its size or weight, delete that slitting first in Big slitting › Inventory."; date and references stay editable (E2). Changed fields get an amber border and "was {old}". Reason required. Button "Review {n} change(s)", off until at least 1 change and a reason. Same field checks as receiving; coil ID unique, soft-deleted IDs included. | P1 | UI |
| FR-REC-028 | Check and save (REC-EDIT-CHECK): only the changed fields, old struck through → new, plus the reason; a weight change states the stock difference. **Save changes** / **Back to edit**. Toast "{coil} updated: {field} {old} → {new}." Double-tap safe (one idempotency key per attempt). | P1 | UI / DB |
| FR-REC-029 | Database: `edit_received_coil` checks the key and E2 under a row lock, updates `receiving_drafts` and the parent coil, moves stock by the weight difference (`receipt_correction_in` / `_out`), and writes one `receiving_edit_log` row per changed field (coil, field, old, new, reason, by, at) in the same transaction; the log has no update, delete or client insert. Reports use the new date and weight (E5). PROP-046. | P1 | DB |
| FR-REC-030 | History (REC-COIL-HISTORY, REC-ACTIVITY): the coil screen lists Received and every edit, newest first (who, when, old → new, reason). History-tab rows of edited coils show an **Edited** tag. Receiving › Activity lists edits under **Changed** with deletes under **Deleted**; tapping an edit opens the coil. Read only; readable with any Receiving view. | P1 | UI / DB |
| FR-REC-031 | Language and tests: en.ts and zh.ts lines (the PM word-checks the Chinese). The review note reads "Once saved, this coil is ready for Big Slitting. Only someone with Edit access can change it later, with a reason." pgTAP: edit allowed; refused without the key; size/weight/ID refused once big slit; date/reference allowed once big slit; duplicate and soft-deleted IDs refused; stock moves by the difference; log rows written; replay of the same key changes nothing. | P1 | DB / UI |

Data (PROP-046, migration `20261209900000_receiving_edit.sql`): key `receiving.edit`; table `receiving_edit_log`; `coil_movements` types `receipt_correction_in` and `receipt_correction_out`; `public.edit_received_coil(p_parent_coil_id, p_changes, p_reason, p_edit_id)`; `public.receiving_coil_edits(p_parent_coil_id)`; `public.process_activity` adds Receiving edits under Changed.
