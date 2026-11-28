# FactoryApp Functional Requirements Specification (FRD)

**Version:** 0.2 — coil-to-pipe workflow baseline added  
**Status:** Existing baseline requirements remain subject to review; coil-to-pipe workflow and field requirements in this revision are approved as the product-owner baseline. Unresolved operating rules remain open.  
**Requirement statuses:** See decision log and feature traceability; approval of requirements does not mean implementation exists.

## 1. Requirement conventions

Each requirement has a stable ID. Priority:
- **P0:** required for safe core operation.
- **P1:** important initial product capability.
- **P2:** later enhancement or dependent capability.

Verification:
- **DB:** database/constraint/RLS test.
- **API:** integration test through Supabase API/RPC.
- **UI:** Android workflow test.
- **E2E:** end-to-end factory scenario.

A requirement marked Proposed is not permission to invent its detailed behavior.

## 2. Application release identification

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-APP-001 | Settings shall display the installed application release version and Android build number so users can identify the exact installed release when reporting issues. | P1 | UI |

## 3. Authentication and identity

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-AUTH-001 | Users shall authenticate through Supabase Auth. | P0 | API/UI |
| FR-AUTH-002 | The app shall maintain and restore an authenticated session securely. | P0 | UI |
| FR-AUTH-003 | Each application user shall have a profile linked to the Auth user ID. | P0 | DB/API |
| FR-AUTH-004 | Access shall be restricted to active users and authorized site memberships. | P0 | DB |
| FR-AUTH-005 | Role assignment shall be controlled by a trusted administrative workflow. | P0 | DB/API |

## 3. Master data

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-MD-001 | Authorized users shall maintain material/product records. | P1 | API/UI |
| FR-MD-002 | Authorized users shall maintain grade records. | P1 | API/UI |
| FR-MD-003 | Authorized users shall maintain supplier and customer records. | P1 | API/UI |
| FR-MD-004 | Authorized users shall maintain stock locations. | P1 | API/UI |
| FR-MD-005 | Master records referenced by posted transactions shall not be hard-deleted. | P0 | DB |

## 4. Receiving

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-REC-001 | Authorized users shall create a receipt with supplier, date and source reference. | P1 | UI/API |
| FR-REC-002 | Receipt lines shall identify material, grade, received quantity/weight and applicable batch/coil details. | P1 | DB/UI |
| FR-REC-003 | A posted receipt shall create stock ledger movements atomically. | P0 | DB/E2E |
| FR-REC-004 | Receipt posting shall be idempotent and safe to retry. | P0 | DB |
| FR-REC-005 | Receipt and source-batch history shall be auditable. | P0 | DB/API |
| FR-REC-006 | A received coil shall have a unique coil/material identifier, required thickness, width, weight and entry date. | P0 | DB/UI |
| FR-REC-007 | Source, bilty/delivery number and coil certification reference shall be optional receiving fields. | P1 | UI/API |
| FR-REC-008 | Receiving shall preserve original coil measurements and associate the coil with its receipt/source record. | P0 | DB/E2E |
| FR-REC-009 | The shared receiving register shall display coil entries in a tabular/grid layout with serial number, thickness, width, weight and entry date; default ordering shall be newest entry date first, with a deterministic secondary order for ties. | P1 | UI/API |
| FR-REC-010 | A coil entry shall not be directly edited by its owner or another ordinary user. A correction must be submitted as a support ticket/request linked to the coil entry; direct self-service editing is not an allowed workflow. | P0 | DB/API/UI |
| FR-REC-011 | A coil entry owner shall not be able to delete the entry. Deletion/archive permissions and any exceptional removal workflow require a separately approved policy; do not infer owner deletion rights. | P0 | DB/API/UI |
| FR-REC-012 | Authenticated users shall be able to submit a support correction request for a shared coil entry, with a required explanation and requester attribution. | P1 | DB/API/UI (UI deferred in current preview) |

### 4.1 Receiving redesign (2026-11-20)

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-REC-013 | Saving a received coil finishes receiving and makes it available for Big Slitting in the same action, with no separate Post step. Entry, parent coil and receipt movement are created in one transaction (PROP-006). | P0 | DB/E2E |
| FR-REC-014 | A review screen shows every value, warns that the entry can't be edited or deleted afterwards, and offers Back to edit with values kept. | P0 | UI/E2E |
| FR-REC-015 | Coil ID is one optional text field, empty by default. Left blank, the database assigns `COIL-` + 12 characters (`system`); typed, the trimmed value is stored (`user`). | P0 | UI/DB |
| FR-REC-016 | V2: two tabs with counts, **Available** (default: only coils whose parent coil is `available`, sub-line "Received {date}") and **History** (every coil with its status word and dot). One compact row per coil (ID, status or received date, thickness × width, weight). At least 5 rows fit on a 6-inch phone with no horizontal scrolling. Newest entry date first. | P1 | UI |
| FR-REC-017 | ~~A count bar (All, Available, In slitting, Used up) as a filter.~~ **Replaced in V2** by the Available / History tabs. Counts are register totals and don't change with the search. | P1 | UI |
| FR-REC-018 | Field errors show as the operator types or leaves a field. The disabled main button names the first missing or invalid field. | P1 | UI |
| FR-REC-019 | Weight is also displayed in tonnes (3 decimals) while typing and on review. Tonnes are never stored. | P2 | UI |
| FR-REC-020 | V2: the received date is one line, "Received Today, 23 Nov · 10:42 · Change", defaulting to today; Change opens a calendar. The time is the save time, shown only (only `entry_date` is stored). | P1 | UI |
| FR-REC-021 | Tapping a register row opens a read-only history (saved by and when, received into stock when). No edit, delete or post action. | P1 | UI/API |
| FR-REC-022 | Save is protected against double taps and retries with one idempotency key per attempt. | P0 | DB/E2E |
| FR-REC-023 | V2: the review offers **Save & add next** (primary) and **Back to edit**, then **Save & close**. Save & add next saves and opens a new form that copies only the optional references entered for the last coil; coil ID, thickness, width and weight are empty and the date is today. Save & close returns to Available with the new coil highlighted. | P1 | UI |
| FR-REC-024 | V2: a receiving operator sees only Available (a count line instead of the tabs, no History); an admin sees both tabs. Until roles exist everyone sees the admin view, behind one access check (`useAccess().canViewHistory`). | P1 | UI |

Full screens, messages, data mapping and acceptance criteria: [25-raw-coil-receiving-redesign.md](25-raw-coil-receiving-redesign.md).

## 5. Inventory and stock ledger

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-INV-001 | The system shall maintain an authoritative append-only stock movement ledger. | P0 | DB |
| FR-INV-002 | Stock shall be traceable by site, location, batch and inventory state as approved. | P0 | DB/API |
| FR-INV-003 | The system shall display current stock balances derived from posted movements. | P0 | API/UI |
| FR-INV-004 | Stock quantities shall use KG as the base weight unit and display tonnes by conversion. | P0 | DB/UI |
| FR-INV-005 | The database shall prevent negative available stock. | P0 | DB |
| FR-INV-006 | Concurrent postings shall serialize or lock affected stock so balances remain correct. | P0 | DB |
| FR-INV-007 | Duplicate posting requests shall not create duplicate movements. | P0 | DB/API |
| FR-INV-008 | Posted movements shall not be edited/deleted; corrections shall use authorized reversals. | P0 | DB |
| FR-INV-009 | Stock balances shall reconcile to the ledger and be rebuildable. | P0 | DB |

## 6. Production

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-PROD-001 | Authorized users shall create and track production orders. | P1 | API/UI |
| FR-PROD-002 | Authorized users shall record process runs for configured process stages. | P1 | API/UI |
| FR-PROD-003 | A process run shall record input batches and input KG. | P0 | DB/UI |
| FR-PROD-004 | A process run shall record output batches and output KG. | P0 | DB/UI |
| FR-PROD-005 | Production posting shall atomically consume inputs, create outputs and post stock movements. | P0 | DB |
| FR-PROD-006 | Production posting shall create genealogy links in the same transaction. | P0 | DB |
| FR-PROD-007 | Production records shall identify responsible users and timestamps. | P1 | DB/API |
| FR-PROD-008 | Process loss/variance shall be recorded using approved stage-specific rules. | P0 | DB/UI |
| FR-PROD-009 | The baseline coil-to-pipe route shall support receiving, big slitting, acid pickling/washing, cold rolling, small slitting and pipe making as distinct recorded stages. | P0 | DB/API/UI/E2E |
| FR-PROD-010 | Big slitting shall support one input coil producing one or more uniquely identified child coils, with parent and root genealogy. | P0 | DB/API/UI |
| FR-PROD-011 | Washing records shall include a completion flag/status, post-wash weight and washing time. | P1 | DB/UI |
| FR-PROD-012 | Cold rolling records shall preserve input thickness, required target thickness, actual achieved thickness and rolling time. **Cold rolling V2 (DEC-040, 2026-11-26): no target thickness is asked or stored; see FR-ROL-004.** | P0 | DB/UI |
| FR-PROD-013 | Small slitting shall record input width, target/actual strip width, output strip identities and remaining width. | P0 | DB/UI |
| FR-PROD-014 | Pipe-making runs shall identify their input strip material and link produced pipe output to the strip genealogy. | P0 | DB/API/E2E |
| FR-PROD-015 | Each process run shall preserve its input and output dimensions/weights as separate historical measurements. **Exception (DEC-040): Cold rolling records no weight; the weight after washing carries forward (FR-ROL-013).** | P0 | DB |
| FR-PROD-016 | Production records shall capture process start/end time or the stage-specific duration required by the approved workflow. | P1 | DB/UI |

### 6.1 Big Slitting (V1 2026-11-20, V2 2026-11-23)

**Base rules (FR-SLT-001–008).** These were cited in older traceability rows but never written down. They describe rules the database already enforces (`20261114024840`, `20261123170000`); defining them here is documentation only.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SLT-001 | A parent coil has at most one Big Slitting operation; later records are appended to it. | P0 | DB |
| FR-SLT-002 | Only a parent coil with status `available` or `reserved` (operation in progress) can receive records. | P0 | DB |
| FR-SLT-003 | Parent coil ID, thickness, width and original weight are immutable after receiving. | P0 | DB |
| FR-SLT-004 | Each record is a child coil or a waste record with width > 0 and weight > 0, in mm and kg as NUMERIC. | P0 | DB |
| FR-SLT-005 | Child coil IDs are unique, ignoring case, across receiving entries, parent coils and child coils. | P0 | DB |
| FR-SLT-006 | The total child and waste weight can never exceed the parent's original weight; remaining weight is derived, never stored. | P0 | DB |
| FR-SLT-007 | Saving records locks the parent, is one transaction, and is idempotent per request key. The parent becomes `reserved` while weight remains and `consumed` when the operation completes. | P0 | DB |
| FR-SLT-008 | Saved child records are immutable and cannot be deleted; every save adds coil movement ledger rows. | P0 | DB |

**Screens and behaviour (V2).** Full detail: [26-big-slitting-redesign.md](26-big-slitting-redesign.md).

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SLT-009 | Three tabs with counts, **Available coils** (default), **Inventory** and **History**, and a search on all three. No New slitting button. | P1 | UI |
| FR-SLT-010 | Available coils lists Not finished parents (from before FR-SLT-030) first (kg left in amber), then `available` parents with no operation (received date), newest first. Tapping a coil opens Record outputs. | P0 | UI/API |
| FR-SLT-011 | One line per record (type, child ID, width > 0, weight > 0). Lines can be added and removed before saving. | P1 | UI |
| FR-SLT-012 | A new coil line suggests `{parent}-{letter}` (CCC-A … CCC-V, CCC-X, CCC-Y, CCC-Z, then CCC-AA), continuing after the highest letter already used; W is never used, and IDs containing W are ignored for the sequence (DEC-043, SLT-002). | P1 | UI |
| FR-SLT-013 | A new waste line suggests `{parent}-W{n}`, sent as `child_code`. | P1 | UI/DB |
| FR-SLT-014 | Live weight balance including saved records: red when over, green at 0 kg or within the tolerance. No width bar (removed 2026-11-25, DEC-036). | P0 | UI |
| FR-SLT-015 | Completion when the weight left is 0 kg, or at most the tolerance (PROP-009), by default 1% of the parent weight. Compared exactly: weight left × 100 ≤ parent weight × tolerance %. Only a shortfall counts; heavier children are blocked. | P0 | DB/E2E |
| FR-SLT-016 | No Complete button while more than the tolerance is left (the only exception is FR-SLT-027). The save that completes the operation consumes the parent in the same transaction. | P0 | DB/UI |
| FR-SLT-017 | The review shows a parent card (ID, date, reference, size, weight), the records, "This save" (count and kg), kg left with % of the parent, the resulting status and a one-line reason. No mm totals. | P0 | UI |
| FR-SLT-018 | Save is disabled until every line is valid; the label names the first problem. | P1 | UI |
| FR-SLT-019 | The operation screen shows parent, weight bar, ledger and (when completed) a summary with tolerance used; read-only when completed. Only a Not finished operation (from before FR-SLT-030) shows **Record the rest**, and **Complete {parent}** within the tolerance. | P1 | UI |
| FR-SLT-020 | Operation date, reference and remarks are collected with the first records only. | P2 | UI |
| FR-SLT-021 | One idempotency key per save attempt. | P0 | DB/E2E |
| FR-SLT-022 | ~~Block a save that uses the full parent width while weight is left.~~ **Withdrawn in V2.** | — | — |
| FR-SLT-023 | Child widths are not checked against the parent width (PROP-008, approved 2026-11-23). | P0 | DB/UI |
| FR-SLT-024 | History lists every operation, newest first, grouped with its slit coils and always open: parent header row (status, date, kg left or Completed; opens the operation), then child rows with the status only (no parent: Available, In washing, Washed, In rolling, Rolled, Used, Waste or Tolerance waste; the middle four come from the washing and rolling records), thickness × width ("–" for tolerance waste) and kg. | P1 | UI |
| FR-SLT-025 | Completing within the tolerance adds one automatic **Tolerance waste** record (next free `{parent}-W{n}`, weight = weight left, no width) in the same transaction; no manual waste record is needed. PROP-009, applied 2026-11-24. | P0 | DB/UI |
| FR-SLT-026 | The tolerance is an admin setting (percent, default 1%). Until roles exist it is fixed in the database and read-only in the app (DEC-033). PROP-009, applied 2026-11-24. | P1 | DB/UI |
| FR-SLT-027 | A Not finished operation (partly saved before FR-SLT-030) already within the tolerance shows **Complete {parent}** when opened. After a "can't be undone" confirmation it completes the operation and adds the Tolerance waste record in one transaction (DEC-034). PROP-009, applied 2026-11-24. | P0 | DB/UI |
| FR-SLT-028 | Waste IDs are unique like coil IDs, ignoring case, across receiving entries, parent coils and child records (DEC-034). PROP-009, applied 2026-11-24. | P0 | DB/UI |
| FR-SLT-030 | Bookkeeping only: every save finishes the coil. A save that leaves more than the tolerance is refused (database) and blocked ("Record {n} kg more to continue"). No In progress state; operations left unfinished before this rule show as Not finished until finished (DEC-036). Pending PROP-010. | P0 | DB/UI |
| FR-SLT-029 | A completed operation can never be reopened or undone; a tolerance change never affects it. Each completed operation keeps the tolerance % that applied (DEC-034). PROP-009, applied 2026-11-24. Operations completed before PROP-009 show "Tolerance used –". | P0 | DB/UI |
| FR-SLT-031 | **Inventory** lists slit child coils not yet acid washed (`child_type = 'coil'`, `available`, no washing record), newest slit first: child ID, "Slit {date}", thickness × width, kg, and "{n} coils · {kg} kg waiting for washing". Waste never appears; read-only (DEC-037). | P1 | UI/API |

### 6.2 Acid pickling / washing (V2, 2026-11-26)

V2 (DEC-038) replaces the V1 list of 2026-11-21 and follows the numbering of the V2 design FRD; canonical detail and the V1 → V2 changes are in [27-acid-pickling-washing.md](27-acid-pickling-washing.md).

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-WSH-001 | Three tabs counted in coils: **Ready to wash** (default), **In washing**, **Inventory**; flat coil rows (ID, sub-line, thickness × width, kg); search by coil ID or reference. | P1 | UI |
| FR-WSH-002 | A wash is one coil with its own start time, out time, reference and remarks; several coils can be in washing at once. | P0 | DB/UI |
| FR-WSH-003 | Ready to wash lists available child coils (not waste) never washed; tapping one opens Start washing {coil}. No tick boxes. | P0 | UI/API |
| FR-WSH-004 | Weight before washing is the slitting weight; the slitting weight never changes. | P0 | DB |
| FR-WSH-005 | Start washing {coil}: coil, start time (defaults to now, not in the future), optional reference and remarks; returns to In washing. | P0 | DB/UI |
| FR-WSH-006 | Weigh {coil}: start time, time in the tank, kg before, out time (defaults to now; after the start, not in the future), weight after; "Review {coil}" names the first problem. | P0 | UI |
| FR-WSH-007 | Difference (kg and %) and time in the tank shown while typing; display only. | P1 | UI |
| FR-WSH-008 | A washed coil keeps its ID; its current weight is the weight after washing. | P0 | DB/UI |
| FR-WSH-009 | Check before saving shows before, after, difference, out time, time in the tank, reference and "Washed · ready for Cold rolling"; Save {coil} / Back to edit. | P0 | DB/UI |
| FR-WSH-010 | ~~A washed coil can be picked for another wash.~~ **Withdrawn 2026-11-23** (FR-WSH-016). | — | — |
| FR-WSH-011 | Cold rolling accepts only washed coils. | P0 | DB |
| FR-WSH-012 | The operator is the signed-in user; no operator field. | P1 | DB |
| FR-WSH-013 | Start and save are idempotent per attempt key. | P0 | DB/E2E |
| FR-WSH-014 | Washed coils are read-only; a coil can't be in two washes; starting locks the coil. | P0 | DB |
| FR-WSH-015 | Saving the weight finishes the wash in the same transaction (shown as Washed); no Finish button, no part-washed state. | P0 | DB/UI |
| FR-WSH-016 | A coil is washed only once: `start_washing` rejects a coil with any washing record ("Coil {code} has already been washed"). | P0 | DB/UI |
| FR-WSH-017 | Heavier after washing is allowed with "Heavier than before washing (+{n} kg). Check the scale reading." | P1 | UI |
| FR-WSH-018 | One coil per wash, app-side only (the database still accepts several). | P0 | UI |
| FR-WSH-019 | Any number of coils can be in washing at the same time. | P0 | DB/UI |
| FR-WSH-020 | Inventory lists washed coils waiting for Cold rolling, newest wash first: "Washed {date} · {change} kg", kg after, and "{n} coils · {kg} kg waiting for Cold rolling". Read-only. | P1 | UI/API |

Full detail: [27-acid-pickling-washing.md](27-acid-pickling-washing.md).

### 6.3 Cold rolling (V2, 2026-11-27)

Canonical detail: [28-cold-rolling.md](28-cold-rolling.md) (DEC-040, PROP-012).

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-ROL-001 | The Cold rolling screen shall have three tabs, in this order, each with a count **in coils**: **Ready to roll** (first, opens by default), **In rolling**, **Inventory**. Every tab is a flat list of coil rows. Ready to roll: "From {parent} · {washed date}", thickness × width, kg; newest first. In rolling: "From {parent} · since {time}", thickness × width in, kg; oldest first. Inventory: FR-ROL-017. kg is always the weight after washing. Search matches coil IDs and references. | P1 | UI |
| FR-ROL-002 | A rolling record covers exactly one coil. | P0 | DB |
| FR-ROL-003 | **Ready to roll** shall list child coils with a finished wash, not in an open wash, and with no rolling record. Tapping a coil opens **Start rolling** for it. No Start button at the top and no Choose coil screen. | P0 | UI / API |
| FR-ROL-004 | Start rolling shall show the coil (ID, parent, thickness × width in, weight after washing) and ask only for the start time (defaults to now, not in the future) and optional reference and remarks. **No target thickness.** **Start rolling {coil}** returns to In rolling; **Back to Ready to roll** cancels. | P0 | UI / DB |
| FR-ROL-005 | Tapping a coil in **In rolling** opens **Finish {coil}**, with the thickness in large at the top and the width in and weight below it. There is no separate "On the mill" screen. | P1 | UI |
| FR-ROL-006 | Finish shall ask for end time (defaults to now, after the start, not in the future), actual thickness (once; above 0 and **below the thickness in**), width after rolling (prefilled with the width in, editable). No weight field. Numbers at most 3 decimals. The button reads "Review {coil}", is disabled until all are valid, and names the first problem. × closes without saving. | P0 | UI / DB |
| FR-ROL-007 | The thickness reduction is shown as the actual thickness is typed ("0.98 mm thinner (−39.2%)"), and before vs after for thickness and width in the review. Shown only; no approval, limit or loss classification. | P1 | UI |
| FR-ROL-008 | The coil keeps its child coil ID; one coil in is one coil out. After finishing, its latest thickness and width are the values after rolling, its weight stays the weight after washing, and it's ready for Small slitting. | P0 | DB / UI |
| FR-ROL-009 | ~~A rolled coil can be rolled again.~~ **Withdrawn 24 Nov (V2)**; see FR-ROL-016. | — | — |
| FR-ROL-010 | Check before finishing shall show before / after / change for thickness and width, the carried weight, the time, the reference and "After finishing: Rolled · ready for Small slitting", with the warning "Measurements and times can't be edited after finishing." **Finish {coil}** / **Back to edit**. After finishing, the screen returns to In rolling. | P0 | UI |
| FR-ROL-011 | The operator is the signed-in user. No machine number, passes, length, QC status or scrap weight is recorded. | P1 | DB |
| FR-ROL-012 | Start and Finish each send one idempotency key per attempt. A coil can't be in a wash and a rolling at once. A finished rolling is read-only. | P0 | DB / E2E |
| FR-ROL-013 | The coil is not weighed at rolling. Its weight after washing carries forward unchanged and is the weight Small slitting starts from. | P0 | DB / UI |
| FR-ROL-014 | Any number of coils can be in rolling at the same time, each its own rolling. | P0 | DB / UI |
| FR-ROL-015 | ~~Roll again from the rolled coil's screen.~~ **Withdrawn 24 Nov (V2)**; see FR-ROL-016. | — | — |
| FR-ROL-016 | **A coil is rolled once.** A coil with any rolling record (in rolling or rolled) never appears in Ready to roll, and `start_rolling` rejects it with "Coil {code} has already been rolled". | P0 | DB / UI |
| FR-ROL-017 | **Inventory** (renamed from Rolled, 26 Nov) lists **only** rolled coils **not yet small slit and available for Small slitting**: finished rolling, coil status `available`, and no small slitting operation (a slit coil is `consumed` and never listed). Newest first. Row: coil ID, "Rolled {date} · {thickness before} → {after}" (no parent), thickness × width now, kg (weight after washing); line "{n} coils · {kg} kg waiting for Small slitting". Read-only. A coil leaves Inventory when it is slit. Until Small slitting (PROP-013) is built, Inventory shows every rolled coil whose child coil is still `available`. Same list as Small slitting's Available coils. Empty: "No rolled coils waiting for Small slitting." | P1 | UI / API |

### 6.4 Small slitting (V2, 2026-11-27)

Canonical detail: [29-small-slitting.md](29-small-slitting.md) (DEC-041, PROP-013).

| ID | Requirement | Same as | Priority |
|---|---|---|---|
| FR-SSL-001 | Three tabs with counts: **Available coils** (default), **Inventory** and **History**. Search (coil, strip or waste ID, any part, ignoring case) on all three. No New button, no Choose coil screen. | FR-SLT-009 | P1 |
| FR-SSL-002 | **Available coils** lists rolled coils (finished rolling, status `available`, no operation) as "Rolled {date}" with thickness × width and kg (weight after washing), newest first. Tapping a coil opens Record outputs. There is no in-progress or Not finished row. Empty: "No rolled coils are ready to slit. Roll a coil first." | FR-SLT-010 | P0 |
| FR-SSL-003 | **History** lists every operation, newest first, grouped with its strips, always open. Header: coil ID, date, "Completed"; tapping opens the operation. Rows: code, status only: Available / Used / Waste / Tolerance waste (no coil; the header row is the coil), thickness × width (width "–" for tolerance waste), kg. | FR-SLT-024 | P1 |
| FR-SSL-004 | **Record outputs:** one line per record: type (**Strip** / **Waste**), ID, width (mm, > 0; **strips only**), weight (kg, > 0), at most 3 decimals. Lines can be added and removed before saving. Strips may have different widths. | FR-SLT-011 | P1 |
| FR-SSL-005 | A new strip line suggests `{coil}{n}`: the coil ID followed by a number, continuing after the highest number already used (CCC-A1, CCC-A2 … CCC-A10). Strips use numbers after the coil's letter (DEC-043, 28 Nov; replaces the DEC-042 letters). A coil whose ID ends in a digit (an old numeric child, e.g. CCC-1) gets `{coil}-{n}` instead (CCC-1-1, CCC-1-2; SSL-002); a waste line suggests `{coil}-W{n}` (CCC-A-W1 …). Suggestions skip any code already used anywhere. The operator can type over them. | FR-SLT-012, 013 | P1 |
| FR-SSL-006 | Strip and waste thickness = the rolled coil's actual thickness (`rolling_runs.actual_thickness_mm`), copied; not asked for. | — | P0 |
| FR-SSL-007 | **Weight bar**, live: weight recorded of the coil weight with kg left and %; over → red with the amount; 0 kg or within the tolerance → green ("{n} kg left · within tolerance"). **No width bar**; widths are entered per record. | FR-SLT-014 | P0 |
| FR-SSL-008 | Save is disabled until every line is valid; the label names the first problem ("Enter width on record 2", "Strip ID CCC-A2 already exists", "Reduce weight by 30 kg to continue", "Record 90.69 kg more to continue"). Children heavier than the coil are blocked; so is a save leaving more than the tolerance. | FR-SLT-018 | P1 |
| FR-SSL-009 | **Bookkeeping only; completion in the same save:** every save records the whole coil and completes the operation; the database refuses a save that leaves more than the tolerance. It completes when weight left (coil weight − all strip and waste weights) is 0 kg or within the tolerance (`left × 100 ≤ coil weight × pct`, exact; % shown to 2 decimals). Within tolerance with weight left, the same save adds one **Tolerance waste** record (next free `{coil}-W{n}`, weight = left, no width, automatic). Review line: "{kg} kg is within the {pct}% tolerance. Saving completes {coil} and records it as {waste ID} · Tolerance waste."; button **Save and complete {coil}** (always). The tolerance % is the Big Slitting setting. | FR-SLT-015, 016, 025, 026, 030 | P0 |
| FR-SSL-010 | **Check before saving:** warning; coil card (ID, date, reference, size, weight); the records; "This save" (count, kg); "Left on {coil} after saving" in kg and %; resulting status; one line why (the FR-SSL-009 line, or "All 3,931 kg recorded. Saving completes CCC-A."). **Back to edit** keeps every line. | FR-SLT-017 | P0 |
| FR-SSL-011 | **Operation screen** (always completed): coil (size, weight, date, reference), weight bar, ledger (ID, type or status, width, weight, time), summary (usable strips, waste, tolerance waste, completed time, tolerance used). Read-only; no Add records. | FR-SLT-019 | P1 |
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

## 7. Batch genealogy

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-GEN-001 | Each traceable coil/batch shall have a stable identity. | P0 | DB |
| FR-GEN-002 | The system shall support parent-to-child batch relationships for splitting. | P0 | DB |
| FR-GEN-003 | Multiple parent inputs may be linked to a child only under approved combine rules. | P0 | DB |
| FR-GEN-004 | Users shall trace finished batches backwards to source receipts/coils. | P1 | API/UI |
| FR-GEN-005 | Users shall trace source coils forward to all derived batches and dispatches. | P1 | API/UI |
| FR-GEN-006 | Genealogy shall remain auditable after reversals and rework. | P0 | DB |
| FR-GEN-007 | Every material output from a production transformation shall retain its direct parent reference and original root-coil reference. | P0 | DB/E2E |
| FR-GEN-008 | A split transformation shall support one parent with a variable number of uniquely identified child outputs. | P0 | DB/API/UI |

## 8. Quality control

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-QC-001 | Authorized QC users shall record inspections linked to batches or process runs. | P1 | API/UI |
| FR-QC-002 | QC results shall record test, measurement, unit, inspector and timestamp as configured. | P1 | DB/UI |
| FR-QC-003 | Material requiring QC disposition shall not be used/dispatched contrary to its approved state. | P0 | DB |
| FR-QC-004 | QC hold, release, rejection and partial acceptance behavior shall follow approved policy. | P0 | DB/E2E |

## 9. Wastage and scrap

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-WST-001 | Authorized users shall record wastage against its process and source batch. | P1 | DB/UI |
| FR-WST-002 | Wastage records shall capture KG, reason/category and responsible user. | P1 | DB/UI |
| FR-WST-003 | Recoverable scrap shall be handled as stock only if approved as such. | P0 | DB |
| FR-WST-004 | Process loss, scrap and unexplained variance shall remain distinguishable. | P0 | DB |
| FR-WST-005 | Small-slitting dimensional remainder shall be recorded separately from output strip width; its stock/scrap disposition shall follow an approved rule. | P0 | DB/UI |

## 10. Sales and dispatch

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-SAL-001 | Authorized sales users shall create sales orders and lines. | P1 | API/UI |
| FR-SAL-002 | Sales approvals shall follow the approved authority matrix. | P0 | DB/API |
| FR-DSP-001 | Authorized users shall prepare dispatches linked to orders and finished batches. | P1 | API/UI |
| FR-DSP-002 | Dispatch shall capture verified dispatched weight and applicable variance. | P0 | DB/UI |
| FR-DSP-003 | Dispatch posting shall atomically consume eligible finished stock. | P0 | DB |
| FR-DSP-004 | Duplicate dispatch posting shall not duplicate stock consumption. | P0 | DB |
| FR-DSP-005 | Dispatch shall preserve traceability to finished batches and source genealogy. | P0 | DB |

## 11. Reporting and audit

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| FR-RPT-001 | Authorized users shall view stock balances and movement history. | P1 | API/UI |
| FR-RPT-002 | Authorized users shall view batch genealogy. | P1 | API/UI |
| FR-RPT-003 | Authorized users shall view production input/output and recorded wastage. | P1 | API/UI |
| FR-RPT-004 | Authorized users shall view QC, sales and dispatch records within their permissions. | P1 | API/UI |
| FR-AUD-001 | Sensitive actions shall record actor, action, timestamp and entity reference. | P0 | DB |
| FR-AUD-002 | Posted transaction history shall remain available after reversal. | P0 | DB/API |

## 12. Non-functional requirements

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| NFR-SEC-001 | Every API-exposed application table shall have RLS enabled and reviewed policies. | P0 | DB |
| NFR-SEC-002 | Database grants shall follow least privilege independently of RLS. | P0 | DB |
| NFR-SEC-003 | Service-role/secret keys shall never be embedded in the mobile application. | P0 | Static review |
| NFR-SEC-004 | Authorization shall not rely on user-editable user_metadata. | P0 | DB/API |
| NFR-REL-001 | Critical multi-record operations shall be atomic. | P0 | DB |
| NFR-REL-002 | Posting APIs shall be idempotent. | P0 | DB/API |
| NFR-REL-003 | Backup and restore procedures shall be tested before production use. | P0 | Operational test |
| NFR-PERF-001 | List/detail queries shall be paginated and indexed according to observed access patterns. | P1 | Query plan |
| NFR-UX-001 | Screens shall provide loading, empty, success and actionable error states. | P1 | UI |
| NFR-UX-002 | Critical actions shall provide clear confirmation and prevent accidental duplicate submission. | P0 | UI/E2E |

## 13. Traceability and change notes

The six-stage coil-to-pipe workflow and its specified field requirements are detailed in `docs/19-coil-to-pipe-production-workflow.md`. Examples in that document are illustrative, not fixed serial formats, default dimensions or tolerances. The exact mass-balance formulas, output weight allocation, QC dispositions, scrap treatment, rework and process-route exceptions remain open decisions and must not be hard-coded before approval.


### 14. Product-owner requirements added 2026-11-10

The receiving-specific requirements FR-REC-009 through FR-REC-012 were added from explicit product-owner instructions. They supersede conflicting assumptions in earlier implementation work. In particular, owner deletion is prohibited and direct coil edits are replaced by a support-request workflow. The support request submission record is not, by itself, a complete support desk, approval or resolution workflow.
