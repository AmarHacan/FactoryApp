# Small Slitting — Functional Requirements (V2)

**Status:**
- V1 designed 2026-11-21 (not built). V2 from the product owner 2026-11-24 ("small slit will be exactly like big slitting"), 2026-11-25 (bookkeeping only, no width bar, Inventory; 2026-12-05: width bar back on Record outputs, not checked) and 2026-11-26 (strip weights from widths, waste without width, ratios, width dropdown, grouping and sort). Recorded as DEC-041.
- Database: migration `20261127150000_small_slitting.sql` (PROP-013) with pgTAP `supabase/tests/small_slitting.test.sql`. Applied to the remote project 2026-11-27 16:09 PKT.
- App screens: implemented 2026-11-27 (section 7).
- This document mirrors the design FRD (`User Flow Design/23-11-2026-V2/small-slitting-frd.md`). Two design rows (FR-SSL-019, FR-SSL-021) and three decision rows carried an older copy of their text in extra cells; only the first, newer text is kept here (waste without width; a width dropdown, not chips).

**Visual reference:** `User Flow Design/23-11-2026-V2/small-slitting-flow.html` (V2, 12 steps).

**Builds on:** [26-big-slitting-redesign.md](26-big-slitting-redesign.md) (FR-SLT-009–031; "exactly like big slitting"), [28-cold-rolling.md](28-cold-rolling.md) (the rolled coil and its size) and [27-acid-pickling-washing.md](27-acid-pickling-washing.md) (the weight after washing). For this stage DEC-041 answers `docs/14` §2 item 5 (the remaining width is recorded as Small slitting waste, by weight).

## 1. Decisions

| Date | Question | Answer | Recorded as |
|---|---|---|---|
| 21 Nov | Strip IDs from the coil? | yes | FR-SSL-005 |
| 21 Nov | Strips of different widths? | "yes can be" | FR-SSL-004 |
| 21 Nov | Each strip weighed? | "yes strip weight" | FR-SSL-004 |
| 21 Nov | Remaining width | "mark it small slitting waste"; "just record as small slit waste" | FR-SSL-004 (waste lines) |
| 21 Nov | Slit type, machine | no; operator = signed-in user | FR-SSL-012 |
| 21 Nov | One go; one save with start/end; target width fills the lines; weight total shown only | **Replaced 24 Nov** by "exactly like big slitting" | — |
| 24 Nov | Process | **"small slit will be exactly like big slitting"** | All |
| 24 Nov | Strip thickness | Copied from the rolled coil's actual thickness (as Big Slitting inherits thickness) | FR-SSL-006 |
| 25 Nov | Bookkeeping only, no width bar, Inventory (Big Slitting answers of 25 Nov) | Apply here too ("exactly like big slitting"). Small slitting isn't built, so there are never Not finished coils and no Complete button | FR-SSL-002, 007, 008, 009, 015, 018 |
| 25 Nov | Parent on Inventory and History rows | "remove From AAA"; "remove from there too" (Big Slitting): Inventory rows show "Slit {date}"; History rows show the status only | FR-SSL-003, FR-SSL-018 |
| 26 Nov | Strip weights | "calculate ratio of weight from width enter for small slit child but before waste weight is required to reduce from total weight on which the ratios will be calculated and keep the existing design with prefilled weight" | FR-SSL-019 |
| 26 Nov | Waste width | "WASTE DOES NOT REQUIRE WIDTH" | FR-SSL-004, FR-SSL-020 |
| 26 Nov | Show the ratios | "CALCULATE THE RATIOS AS WELL USING PURPOSED FORMULA" | FR-SSL-019 |
| 26 Nov | Width filter | "A FILTER TO SELECT FROM AVAILABEL WIDTH OF SMALL SLITS?" → width chips on Inventory | FR-SSL-021 |
| 26 Nov | Same-width records and totals | "SOM SAME WIDTH RECORD CAN BE SEEN AND TOTAL NUMBER OF INVENTORY" → Inventory grouped by width with counts and kg, total under the list | FR-SSL-022 |
| 26 Nov | Width filter control | "14 15 OPTIONS AS A DROPDOWN?" → dropdown instead of chips | FR-SSL-021 |
| 26 Nov | Sorting | "OPTION TO SORT BY WIDTH AND THEN BY THICKNESS" → Sort dropdown, default width then thickness | FR-SSL-023 |
| 5 Dec | Width bar | "WIDTH BAR back on small slitting screen but not check" → width bar on Record outputs, information only; not on Check and save. Replaces 25 Nov "no width bar" here; Big slitting unchanged. | FR-SSL-024 |
| 24 Nov | Tolerance | The same tolerance setting as Big Slitting (one slitting tolerance, default 1%) | FR-SSL-009 |

## 2. Requirements

| ID | Requirement | Same as | Priority |
|---|---|---|---|
| FR-SSL-001 | Three tabs with counts: **Available coils** (default), **Inventory** and **History**. Search (coil, strip or waste ID, any part, ignoring case) on all three. No New button, no Choose coil screen. | FR-SLT-009 | P1 |
| FR-SSL-002 | **Available coils** lists rolled coils (finished rolling, status `available`, no operation) as "Rolled {date}" with thickness × width and kg (weight after washing), newest first. Tapping a coil opens Record outputs. There is no in-progress or Not finished row. Empty: "No rolled coils are ready to slit. Roll a coil first." | FR-SLT-010 | P0 |
| FR-SSL-003 | **History** lists every operation, newest first, grouped with its strips, always open. Header: coil ID, date, "Completed"; tapping opens the operation. Rows: code, status only: Available / In pipe making · {kg} kg left / Used / Waste / Tolerance waste (no coil; the header row is the coil), thickness × width (width "–" for tolerance waste), kg. **In pipe making** (rev. 2026-11-28, DEC-046) = strip status `in_process` (loaded on a pipe machine, or still loaded from an earlier day); {kg} is `remaining_kg`. The kg column always shows the slit weight, so the operation still adds up. | FR-SLT-024 | P1 |
| FR-SSL-004 | **Record outputs:** one line per record: type (**Strip** / **Waste**), ID, width (mm, > 0; **strips only**), weight (kg, > 0), at most 3 decimals. Lines can be added and removed before saving. Strips may have different widths. | FR-SLT-011 | P1 |
| FR-SSL-005 | A new strip line suggests `{coil}{n}`: the coil ID followed by a number, continuing after the highest number already used (CCC-A1, CCC-A2 … CCC-A10). Strips use numbers after the coil's letter (DEC-043, 28 Nov; replaces the DEC-042 letters). A coil whose ID ends in a digit (an old numeric child, e.g. CCC-1) gets `{coil}-{n}` instead (CCC-1-1, CCC-1-2; SSL-002); a waste line suggests `{coil}-W{n}` (CCC-A-W1 …). Suggestions skip any code already used anywhere. The operator can type over them. | FR-SLT-012, 013 | P1 |
| FR-SSL-006 | Strip and waste thickness = the rolled coil's actual thickness (`rolling_runs.actual_thickness_mm`), copied; not asked for. | — | P0 |
| FR-SSL-007 | **Weight bar**, live: weight recorded of the coil weight with kg left and %; over → red with the amount; 0 kg or within the tolerance → green ("{n} kg left · within tolerance"). **No width bar**; widths are entered per record. | FR-SLT-014 | P0 |
| FR-SSL-008 | Save is disabled until every line is valid; the label names the first problem ("Enter width on record 2", "Strip ID CCC-A2 already exists", "Reduce weight by 30 kg to continue", "Record 90.69 kg more to continue"). Children heavier than the coil are blocked; so is a save leaving more than the tolerance. | FR-SLT-018 | P1 |
| FR-SSL-009 | **Bookkeeping only; completion in the same save:** every save records the whole coil and completes the operation; the database refuses a save that leaves more than the tolerance. It completes when weight left (coil weight − all strip and waste weights) is 0 kg or within the tolerance (`left × 100 ≤ coil weight × pct`, exact; % shown to 2 decimals). Within tolerance with weight left, the same save adds one **Tolerance waste** record (next free `{coil}-W{n}`, weight = left, no width, automatic). Review line: "{kg} kg is within the {pct}% tolerance. Saving completes {coil} and records it as {waste ID} · Tolerance waste."; button **Save and complete {coil}** (always). The tolerance % is the Big Slitting setting. | FR-SLT-015, 016, 025, 026, 030 | P0 |
| FR-SSL-010 | **Check before saving:** warning; coil card (ID, date, reference, size, weight); the records; "This save" (count, kg); "Left on {coil} after saving" in kg and %; resulting status; one line why (the FR-SSL-009 line, or "All 3,931 kg recorded. Saving completes CCC-A."). **Back to edit** keeps every line. | FR-SLT-017 | P0 |
| FR-SSL-011 | **Operation screen** (always completed): coil (size, weight, date, reference), weight bar, ledger (ID, type or status, width, weight, time), summary (usable strips, waste, tolerance waste, completed time, tolerance used). Read-only; no Add records. The ledger status uses the FR-SSL-003 words, including "In pipe making · {kg} kg left" (rev. 2026-11-28). | FR-SLT-019 | P1 |
| FR-SSL-012 | Operation date (default today), reference and remarks only with the first records, folded under "Operation details". Operator = signed-in user. No slit type or machine. | FR-SLT-020 | P2 |
| FR-SSL-013 | Save sends one idempotency key per attempt; a double tap or retry doesn't duplicate. | FR-SLT-021 | P0 |
| FR-SSL-014 | Strip and waste codes are unique ignoring case across receiving entries, parent coils, Big Slitting children and Small Slitting outputs. | FR-SLT-028 | P0 |
| FR-SSL-015 | **Not applicable (25 Nov):** no Small slitting operation is ever left part-recorded, so there is no Complete button. Former text: ~~Complete within tolerance:~~ an operation in progress already within the tolerance shows **Complete {coil}** on Available coils, the operation screen and Record outputs, with "Complete {coil}? {kg} ({pct}%) will be recorded as {waste ID} · Tolerance waste. This can't be undone." Confirming completes it and adds the tolerance waste in one transaction. Adding records stays possible. | FR-SLT-027 | P0 |
| FR-SSL-016 | A completed operation can never be reopened. It keeps the tolerance % it used. Saved records can't be edited. | FR-SLT-029 | P0 |
| FR-SSL-017 | On completion the rolled coil becomes Used up (`consumed`); its strips are `available` for Pipe making; waste is `recorded`. | FR-SLT-016 | P0 |
| FR-SSL-018 | **Inventory** lists strips not yet used in Pipe making (`output_type = 'strip'`, `status = 'available'`), newest first: ID, "Slit {date}" (no coil), thickness × width, kg; line "{n} strips · {kg} kg waiting for Pipe making". Read-only; waste never listed. Grouped by width (FR-SSL-022). Empty: "No strips waiting for Pipe making." | FR-SLT-031 | P1 |
| FR-SSL-019 | **Strip weights from widths** (26 Nov; differs from Big Slitting). (1) **Ratio**: each strip's ratio = strip width ÷ total width of all strips, shown to 2 decimals as soon as widths are typed (in the empty weight field and in a "Ratio by width" box). (2) The **waste weight is required first**: at least one waste line with a weight from the scale (waste has no width, FR-SSL-020). Until every waste line has a weight, strip weights stay empty and the button reads "Enter the waste weight to continue". (3) **Weight to share** = coil weight (after washing) − total waste weight. (4) **Strip weight** = ratio × weight to share, rounded to 0.001 kg; the last prefilled strip takes the rounding remainder, so strips + waste = coil weight exactly. The ratio box shows "{ratio}% × {weight to share} = {kg}" per strip and "Strips + waste = coil kg". (5) Prefilled weights are dashed ("from width") and can be typed over; a typed weight is kept, and the untyped strips share (weight to share − typed weights) in proportion to their widths. (6) Changing a width, adding or removing a strip, or changing a waste weight recalculates ratios and untyped weights at once. (7) The review marks each strip "from width" or "typed" and shows the ratios. Example: widths 200 / 250 / 150 mm (600 mm) → 33.33 / 41.67 / 25.00%; waste 127 kg; 3,931 − 127 = 3,804 kg → 1,268 / 1,585 / 951 kg. The weight check (FR-SSL-008/009) still applies, which matters only when weights are typed over. | — | P0 |
| FR-SSL-020 | **Waste has no width** (26 Nov: "WASTE DOES NOT REQUIRE WIDTH"). A waste line is ID and weight only; its width field is shown "–" and can't be typed. Waste lines are left out of the width ratio. History and the operation ledger show "–" for waste width. | — | P0 |
| FR-SSL-021 | **Width filter on Inventory** (26 Nov), shown as a **dropdown** ("14 15 options as a dropdown?"). Above the Inventory list, one field "Width: {selection} · {count}". It opens a scrollable list (about 6 rows visible): "All widths" (default) then one option per strip width present in Inventory, narrowest first, each with its strip count ("200 mm · 4 strips"). Choosing a width shows only strips of that width (exact match, mm); "All widths" clears it. The summary line shows the filtered count and kg and the Inventory total. Search and the filter combine. Options update as strips are added or used; if the selected width disappears, the filter returns to "All widths". | — | P1 |
| FR-SSL-022 | **Inventory grouped by width** (26 Nov). Inventory rows are grouped by strip width, narrowest first: a grey header per width ("200 mm · 4 strips · 5,246 kg"), its strips beneath, ordered by the Sort choice (FR-SSL-023; default thinnest first, then newest). Under the list: "Inventory: {n} strips · {kg} kg in {w} widths". With a width chosen in the dropdown (FR-SSL-021), only that group shows, and the line reads "{w} mm: {n} strips · {kg} kg · Inventory {N} strips · {KG} kg". Headers are not tappable. | — | P1 |
| FR-SSL-023 | **Sort on Inventory** (26 Nov: "option to sort by width and then by thickness"). Next to the Width dropdown, a **Sort** dropdown with two options: **Width, then thickness** (default) — width groups narrowest first (FR-SSL-022), and inside each group strips thinnest first, then newest slit first; **Newest first** — one list by slit date, newest first, without width headers (the summary line stays). The choice is kept while the screen is open; Width filter and search still apply. | — | P1 |
| FR-SSL-024 | **Width bar** on Record outputs, under the weight bar, live: "Width {sum of strip widths} of {coil width} mm" with "{n} mm left", or in amber "{n} mm over" when the strips are wider than the coil. Waste has no width and doesn't count. Information only: it never disables Review, the database never checks it, and Check and save has no width bar. | P2 | UI |

## 3. Messages

| Situation | Message |
|---|---|
| Nothing to slit | "No rolled coils are ready to slit. Roll a coil first." |
| History empty | "No small slitting yet." |
| No match | "Nothing matches. Clear the search." |
| ID empty | "Enter a strip ID" |
| Duplicate | "Strip ID CCC-A2 already exists" |
| Number invalid | "Use a number above 0" |
| Width / weight missing | "Enter width on record N" / "Enter weight on record N" |
| Over weight | "Reduce weight by 30 kg to continue" |
| Discard | "Discard these records?" |
| Network | "Couldn't save. Check your connection and try again." |
| Not enough recorded | Button: "Record 90.69 kg more to continue" (only possible when weights are typed over) |
| Waste not weighed | Button: "Enter the waste weight to continue" |
| Completed | Toast: "CCC-A completed. CCC-A1 to CCC-A3 are available for Pipe making." |
| Completed within tolerance | Toast: "CCC-A completed within tolerance. 30 kg recorded as CCC-A-W2." |

## 4. Data (PROP-013, migration `20261127150000_small_slitting.sql`)

Mirror of the Big Slitting tables and functions after PROP-009.

| Item | Specification |
|---|---|
| `public.small_slitting_operations` | `id`, `child_id uuid not null unique → big_slitting_children` (the rolled coil), `thickness_mm`, `width_mm`, `weight_in_kg` (copied at the first save from the rolling and the wash; immutable), `operation_date`, `reference`, `remarks`, `status` (always `completed`; kept for symmetry with Big Slitting), `completed_at`, `completion_tolerance_pct` (set on completion, immutable), `created_by`, `created_at`. |
| `public.small_slitting_outputs` | `id`, `operation_id`, `code`, `output_type` (`strip` / `waste`), `width_mm` (> 0 for strips; null for all waste, FR-SSL-020), `thickness_mm` (copied), `weight_kg` (> 0), `is_tolerance_waste boolean default false`, `weight_source text` (`width` / `typed` for strips, null for waste; FR-SSL-019), `status` (strip `available` / `consumed`; waste `recorded`), `created_by`, `created_at`, `idempotency_key`. Unique `lower(code)`. Immutable except strip status (Pipe making). |
| `add_small_slitting_outputs(p_operation_date, p_reference, p_child_id, p_outputs, p_remarks, p_idempotency_key)` | Same logic as `add_big_slitting_children` after PROP-009: security definer, `search_path=''`; locks the rolled coil; requires a finished rolling, status `available` and no operation; creates the operation; blocks total weight over `weight_in_kg` and refuses weight left above the tolerance; code uniqueness across all code tables; completes at left = 0 or within the tolerance, inserting the tolerance waste; sets the coil `consumed` on completion. **No width total check.** |
| Tolerance | `big_slitting_settings.tolerance_pct` (PROP-009), shared. |
| `coil_movements` | Widen the type check: `small_slitting_consumption`, `small_slitting_output`. |
| RLS | Select for `authenticated`; no direct writes. |

## 5. Acceptance criteria

1. Opens on Available coils (rolled coils, newest first); tapping one opens Record outputs. Tabs: Available coils, Inventory, History. Inventory lists only available strips.
2. History shows every operation with its strips, always open; search finds coil, strip and waste IDs.
3. New lines suggest CCC-A1, CCC-A2 …; waste CCC-A-W1 …; letters (and waste numbers) continue after earlier lines and skip used codes.
4. Strips carry the rolled thickness (1.52 mm).
5. Ratios show as soon as widths are typed (200 / 250 / 150 mm → 33.33 / 41.67 / 25.00%); strip weights stay empty until the waste is weighed; with waste 127 kg on 3,931 kg the strips are prefilled 1,268 / 1,585 / 951 kg (dashed); typing 1,260 on CCC-A1 prefills the others 1,590 and 954 kg; strips + waste always equal the coil weight while untyped. A waste line has no width field.
6. Weight over the coil blocks with the exact amount; widths totalling more than the coil are accepted; the width bar shows the total in amber as "{n} mm over" and Review stays enabled; Check and save has no width bar.
7. A duplicate code (any case, any table) is rejected.
8. Leaving 130 kg of 3,931 (3.31%) is blocked ("Record 90.69 kg more to continue") and refused by the database; leaving 30 kg (0.76%) completes and adds CCC-A-W2 · Tolerance waste 30 kg; exactly 1% (39.31 kg) completes, 39.311 kg doesn't; 0 kg completes.
9. No In progress state is ever created; there is no Complete button.
10. On completion the rolled coil is consumed and its strips are available for Pipe making.
11. A completed operation can't be reopened and shows the tolerance % used.
12. A double tap on Save creates each record once.
13. Inventory has a Width dropdown listing "All widths (6) · 150 mm (1) · 200 mm (4) · 250 mm (1)"; choosing 200 mm lists only the four 200 mm strips with "5,246 kg"; "All widths" shows all six.
14. Inventory groups strips by width: "150 mm · 1 strip · 951 kg", "200 mm · 4 strips · 5,246 kg", "250 mm · 1 strip · 1,585 kg", and shows "Inventory: 6 strips · 7,782 kg in 3 widths".
15. Sort defaults to "Width, then thickness": in the 200 mm group DDD-B1…C (1.49 mm) come before CCC-A1 (1.52 mm); "Newest first" shows one list without width headers, CCC-A strips first.
16. Lint, typecheck, `npm test` and `supabase test db` (pgTAP for both functions, RLS and immutability) pass.

## 6. Gates

- None: migration `20261127150000_small_slitting.sql` (PROP-013) was applied 2026-11-27 16:09 PKT.

## 7. Implementation

### Database (2026-11-27, PROP-013)

| Part | Requirements | Where |
|---|---|---|
| `small_slitting_operations` (one per rolled coil, always completed; rolled thickness and width, weight after washing, tolerance used) and `small_slitting_outputs` (strip / waste; waste has no width; `weight_source` width / typed for strips; unique code ignoring case) | FR-SSL-004, 006, 009, 016, 019, 020 | `supabase/migrations/20261127150000_small_slitting.sql` |
| `add_small_slitting_outputs(date, reference, child, outputs, remarks, key)`: locks the rolled coil; needs a finished rolling; refuses over-weight and more than the shared tolerance left; adds Tolerance waste for what is left within it; marks the coil `consumed`; idempotent; a coil is small slit once | FR-SSL-002, 008, 009, 013, 016, 017 | same; pgTAP 1–3, 7–19 |
| One code space: `coil_code_in_use()`; insert triggers stop receiving entries and Big Slitting records taking a Small slitting code; both automatic waste codes skip every table | FR-SSL-005, 014; FR-SLT-028 | same; pgTAP 5, 6, 20 |
| Movements `small_slitting_consumption` (the coil, weight after washing) and `small_slitting_output` (each strip) | FR-SSL-017 | same; pgTAP 12, 13 |
| Immutability (operations fixed; outputs fixed except strip available → consumed for Pipe making); RLS select only | FR-SSL-016 | same; pgTAP 21, 22 |

### App (2026-11-27)

| Part | Requirements | Where |
|---|---|---|
| Tabs Available coils / Inventory / History with counts; search on coil, strip and waste IDs; Home card | FR-SSL-001, 002, 003 | `app/(app)/small-slitting.tsx`, `app/(app)/dashboard.tsx`; `SmallSlittingRepository` (`src/features/small-slitting/repository.ts`) |
| Inventory: available strips grouped by width with counts and kg; Width dropdown with counts; Sort dropdown (width then thickness, or newest first); totals line | FR-SSL-018, 021, 022, 023 | `app/(app)/small-slitting.tsx` |
| Record outputs: waste first (no width), strips with widths; ratios shown at once; strip weights from widths with the remainder on the last strip; typed weights kept; ratio box; weight bar; first-problem button ("Enter the waste weight to continue", "Record {n} kg more to continue") | FR-SSL-004–008, 019, 020 | `app/(app)/small-slitting-record.tsx`; `allocateStripWeights`, `firstSmallProblem` in `src/features/small-slitting/small-slitting-math.ts` (unit tests `small-slitting.test.mjs`) |
| Check before saving (from width / typed / weighed, ratios, left after saving, tolerance line) → Save and complete; operation screen (ledger, summary, tolerance used) and toasts | FR-SSL-009, 010, 011, 016 | `app/(app)/small-slitting-record.tsx`, `app/(app)/small-slitting-operation.tsx` |
| Other stages: the app's code check includes Small slitting outputs; a save refreshes Cold rolling (the coil leaves its Inventory) and Big Slitting (History shows Used); finishing a rolling refreshes Available coils | FR-SSL-014, 017; FR-ROL-017 | `src/lib/coil-id-lookup.ts`, `src/features/small-slitting/hooks.ts`, `src/features/rolling/hooks.ts` |
