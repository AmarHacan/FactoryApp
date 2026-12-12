# Delete from Inventory — Functional Requirements (approved)

**Status:** Approved by the owner 7 Dec 2026 ("approve delete"), design draft 4; Decisions 6–8 (soft delete, codes stay unique, molds/gauges/machines stay hard delete) owner 7 Dec via the lead. Owner: "only from invenotry"; "not on by default, i am saying every process will have delete operation which can be set for a role in access list"; "should have hostory of activity for each process where it shows deletion history".
**Source:** Owner 7 Dec: "delete option in the app for super admin?"; "check whole app design where delete can be given to admin"; "design all"; "in open stock too"; "not a new module, it should be into exisitng views with a oepration access of delete for all, and also for open stock".
**Design:** `User Flow Design/admin-delete/admin-delete-flow.html` (DEL-ACCESS, DEL-REC, DEL-CONFIRM, DEL-BS, DEL-USED, DEL-ACTIVITY, DEL-WASH, DEL-ROLL, DEL-SS, DEL-PIPE, DEL-OPEN, DEL-ORDER, DEL-CUST; table D1–D13).
**Stage doc:** copy of `User Flow Design/admin-delete/admin-delete-frd.md` (created by DEL-002). Decision DEC-064; migration PROP-038 (DEL-002). Part 2: DEC-065; migration PROP-039 (DEL-003).
**Tasks (P-14):** DEL-002 part 1: the Delete keys on every card, the shared swipe, confirm and In use, `delete_log`, Activity, and D1–D7 (migration, OTA). DEL-003 part 2: D8–D13 (migration, OTA).
**Built:** FR-DEL-001–006, 011–013 (DEL-002); FR-DEL-007–010 and Activity on D8–D13 (DEL-003).

## Decisions (approved 7 Dec 2026)

| # | Decision |
|---|---|
| 1 | No new module. Delete is only on each process's **Inventory** tab (Receiving: Available; Opening stock: its list), as a swipe on a row (red bin, or grey "In use"). History and in-progress tabs never delete. Each card in the access list gets an operation tick **Delete**. |
| 2 | Backwards only: a record can be deleted only while nothing later uses it; "In use" says what to delete first. Never a cascade. |
| 3 | **Off by default**: Admin ticks Delete per role. Nobody but Admin gets it automatically, with no back-fill. Molds, Gauges and Machines: today their Edit tick deletes; after this, Delete needs its own tick. Opening stock: Enter opening stock no longer deletes. |
| 4 | Every delete has a required reason, kept in `delete_log` with a copy of what was removed, and shown in each process's **Activity** history for everyone with the card's view. |
| 5 | Approved orders are cancelled (kept as Cancelled), not erased. |
| 6 | **Soft delete** (owner, 7 Dec, via the lead): deleted records are flagged deleted (with who, when and reason), not removed, so they can be recovered in the database. Every list, count, stock and report read leaves flagged rows out. No **Restore** button for now (owner, 7 Dec: "for now no, just keep it soft delete in app"). |
| 7 | **Codes stay unique forever** (owner, 7 Dec, via the lead): a soft-deleted record keeps its code or name, and it can never be reused (coil, child, strip and bundle IDs, order numbers, customer names included). Saving a new record with a deleted one's code is refused like any duplicate. |
| 8 | **Molds, gauges and machines stay hard delete** (owner, 7 Dec, via the lead): removed for good, and only when never used (live DEL-001 rule). Only the key changes (FR-DEL-007). |

## Requirements

| ID | Requirement | Pri | Layer |
|---|---|---|---|
| FR-DEL-001 | **Operation keys** (needs the card's view): `receiving.delete`, `big_slitting.delete`, `washing.delete`, `cold_rolling.delete`, `small_slitting.delete`, `pipe_making.delete`, `opening_stock.delete`, `molds.delete`, `gauges.delete`, `machines.delete`, `sales_orders.delete`, `customers.delete`, `dispatch.delete`; label "Delete" (red in the picker). Admin holds all. No back-fill: off until Admin ticks it (Decision 3). | P1 | DB / UI |
| FR-DEL-002 | **Swipe and states:** only on the Inventory rows listed in D1–D7 (Big slitting: a child deletes its whole slitting; Small slitting: a strip deletes its whole small slitting) and the sales and settings rows in D8–D13, with the key: swipe left shows a red Delete bin, or a grey "In use" bin when something later uses the record. Without the key: no swipe. | P1 *EDT-001 (DEC-075, 11 Dec): delete is also a button on the record screen; the swipe stays (docs/45 FR-EDT-002).* | UI |
| FR-DEL-003 | **Confirm** (DEL-CONFIRM): what is removed, where the stock goes back, a required reason (Delete is disabled until it's typed), "This can't be undone"; a success note, then the list refreshes. | P1 | UI |
| FR-DEL-004 | **In use** (DEL-USED): names the record that uses it and the screen to delete it in first. | P1 | UI |
| FR-DEL-005 | **Factory deletes D1–D7** (rules in the design table): one database function per kind. It checks the key, locks the record, re-checks use and refuses with the reason; writes reversing stock rows; passes the immutability guards only through these functions. Bundle numbers are not reused. Deleting the last bundle of a completed process sends its strips back to Ready strips.  **Soft delete** (Decision 6): rows are flagged deleted (`is_deleted`, deleted_by, deleted_at, reason), never removed; every read, count, stock and report excludes them; stock is reversed as if removed. Restore is not in scope. Unique codes and names include soft-deleted rows, so they are never reused (Decision 7). | P1 | DB |
| FR-DEL-006 | **Opening stock** (D7): delete needs `opening_stock.delete` (no longer `opening_stock.enter`). A used item shows "In use" with where to delete first; it can be deleted once its later steps are gone. | P1 | DB / UI |
| FR-DEL-007 | **Molds, Gauges, Machines** (D8–D10): the live delete moves from the Edit key to the Delete key; same rules. | P2 | DB / UI |
| FR-DEL-008 | **Approved order** (D11): Cancel order on an approved order with nothing dispatched, with `sales_orders.delete`. It frees the locks, removes its short orders, sets the status to Cancelled and needs a reason. | P1 | DB / UI |
| FR-DEL-009 | **Customer** (D12): swipe and Delete customer on Edit customer when the customer has no orders. Otherwise it's grey: "Has orders, so it can't be deleted. Turn Active off to hide it." | P2 | DB / UI |
| FR-DEL-010 | **Cancel dispatch** (D13): the live rule, now with `dispatch.delete` instead of Admin only. | P2 | DB / UI |
| FR-DEL-011 | **delete_log:** card, record ID, removed rows (jsonb), reason, by, at. It's written in the same transaction, with no update, delete or client insert. | P1 | DB |
| FR-DEL-012 | **Language and tests:** en.ts and zh.ts lines (the PM sends the Chinese lines for a word check). pgTAP for each kind: allowed, refused when in use, refused without the key, stock totals equal before entry and after delete, log row written. | P1 | DB / UI |
| FR-DEL-013 | **Activity history** (DEL-ACTIVITY): a clock icon at the top right of each screen in D1–D13 opens that process's Activity: newest first, grouped by day; chips All / Deleted / Changed (Changed = corrections and cancels already recorded: bundle corrections, cancelled processes, cancelled dispatches); row = what, who, when, reason, where stock went back; tap for the full removed copy. Read with the card's view key or Admin; read only. | P1 *EDT-001 (DEC-075, 11 Dec): Changed also lists edits (docs/45 FR-EDT-007).* | UI / DB |

## What can be deleted

Delete is only on Inventory (never on History or the in-progress tabs). Every Delete tick is set per role by Admin and is off until ticked. One rule for all: a record can be deleted only while nothing after it has used it. Delete backwards, latest first. Every delete asks for a reason.

| # | Card: new operation | Screen › row | Allowed only while | What happens |
|---|---|---|---|---|
| D1 | Receiving: Delete | Available (its inventory) › coil | Not yet big slit | Removed from stock |
| D2 | Big slitting: Delete | Inventory › child (deletes its whole slitting) | No child washed, rolled, small slit or used | Children and waste removed; parent back to Available coils |
| D3 | Washing: Delete | Inventory › coil | Not yet rolled | Back to Ready to wash |
| D4 | Cold rolling: Delete | Inventory › coil | Not yet small slit | Back to Ready to roll |
| D5 | Small slitting: Delete | Inventory › strip (deletes its whole small slitting) | No strip on a pipe machine | Strips removed; coil back to Available coils |
| D6 | Pipe making: Delete | Inventory › bundle | No pipe locked or dispatched | Weight back to strips or process waste; last bundle of a completed process sends its strips back to Ready strips; bundle number not reused |
| D7 | Opening stock: Delete | Opening stock › item | Its later steps deleted first | Leaves stock (today under Enter opening stock and only before use) |
| D8 | Molds: Delete | Molds › mold | Never used (live rule) | Today under Molds Edit; moves to its own tick |
| D9 | Gauges: Delete | Gauges › gauge | Never used (live rule) | Same as D8 |
| D10 | Machines: Delete | Machines › machine | Never used (live rule) | Same as D8 |
| D11 | Sales orders: Delete | Order detail | Approved, nothing dispatched | Cancelled, not erased; locks freed; short orders removed |
| D12 | Customers: Delete | Customers › customer | No orders ever | Soft deleted (Decision 6): hidden everywhere; its name and code stay on the deleted row |
| D13 | Dispatch: Delete | Dispatch detail › Cancel dispatch | Posted (live rule) | Today Admin only; becomes this tick. Challan number stays void |

No Delete tick: Users and Roles (adding and changing them stays Admin only; Roles already deletes a role with no users; USR-009 adds Delete user, Admin only, docs/03 FR-USR-020–023), Prices, Short orders, Analytics and the Slitting planner (they save nothing of their own to delete). Never deleted: rejected or cancelled orders, history and audit logs, notifications.

## Build notes (DEL-002, PROP-038, DEC-064)

Migration `supabase/migrations/20261209100000_delete_from_inventory.sql`; pgTAP `supabase/tests/delete_from_inventory.test.sql`.

- **Keys:** the 13 Delete operations are in `src/features/access/catalog.ts` (each needs its card's Inventory view, or the card's list view); the catalog rows are generated by `npm run access:sql`. No role gets them; Admin has every key. Part 2 wires the last six; until then `delete_record` refuses those cards.
- **Soft delete (DEC-064; owner 7 Dec 2026: "go soft delete"):** a deleted record is kept, marked `is_deleted` with `deleted_at`, `deleted_by`, `delete_reason` and `delete_log_id` (the delete_log row; set only by these deletes). Washes, washed coils, rollings and small slittings get `is_deleted`. `coil_movements` rows stay as they are. `delete_log.removed` keeps a snapshot of the rows marked deleted. No Restore in the app; restoring is a database job.
- **Readers:** every list, figure and report skips deleted rows. The app's read policies on slittings, washes, washed coils, rollings and small slittings show only live rows; parent coils, slit coils, strips and bundles were already filtered (`is_deleted`). The database functions that look for a coil's wash, rolling, small slitting or slitting, or a process's bundles (start and finish functions, Pipe making, opening stock, the day report) skip deleted rows, so stock and every total are back to their values before the entry.
- **Codes stay blocked (owner, 7 Dec 2026):** a coil, slit coil, strip or bundle deleted from Inventory keeps its code for good: the code indexes and `coil_code_in_use` count rows with `delete_log_id`. An Opening stock delete still frees its ID (docs/39 FR-OPN-009). The one-per-coil keys (a parent's slitting, a coil's rolling and small slitting) skip deleted rows, so a coil sent back can go through that step again.
- **Guards:** the immutability triggers stay. Only the delete functions pass them, with the transaction-local flag `factoryapp.delete_write` (as `pipe_write` and the opening bypass).
- **Functions:** `delete_record(card, id, reason)` checks the card's Delete key and a reason (1–200 characters), then one private function per kind locks the record in the order the normal functions lock it, re-checks use and refuses with SQLSTATE `DEL01` (message "In use: …", the reason as JSON in the detail), or `DEL02` when the record is already gone (a second phone). `delete_states(card)` gives each Inventory row `can_delete`, the In use reason and the confirm text (label, codes removed, kg, pipes, where it goes back). `process_activity(card)` reads the card's deletes, and for Pipe making the bundle corrections and cancelled processes, for anyone with a view of the card.
- **Per kind:**
  - D1: the coil is marked deleted and its receiving entry is deleted (soft, with its audit row); its ID stays taken. An opening coil is deleted in Opening stock.
  - D2: the operation and every child and waste are marked deleted; the parent is `available` again. In use when a child is in washing, washed, rolled, small slit or not available.
  - D3: one coil's washing row is marked deleted (and the wash, when it holds no other live coil); in use once the coil is in rolling or rolled. Opening washes are deleted in Opening stock.
  - D4: the rolling is marked deleted; in use once the coil is small slit.
  - D5: the operation and every strip and waste are marked deleted; the rolled coil is `available` again. In use while a strip is not available or is in a process that isn't cancelled.
  - D6: in use when any pipe is dispatched, or when without it the size has fewer free pipes than the orders locked to it (the Sales size lock, `private.lock_size`). The bundle is marked deleted and its shares of the strips go: in a running process the weight goes back to the strip; in a completed one it becomes the process's waste. The last bundle of a completed process undoes the process as Cancel process does: strips get back what it took (Ready strips, or loaded on the machine for a strip it took over) and the process stays as cancelled; in use when a later process on the machine took over its strips. The day counter stays, so a bundle number is not given again.
  - D7: `open_stock_delete(item, reason)` (key `opening_stock.delete`) removes the item as before and writes `delete_log`; in use names what used it. An older app (no reason) is told to update.
- **App:** the access picker shows Delete in red. Each Inventory row (Receiving Available, Big slitting, Washing, Cold rolling, Small slitting, Pipe making's bundles of a size, Opening stock items) swipes left with the key: red Delete opens the confirm dialog (what goes, where it goes back, reason, "This can't be undone"), grey In use opens the reason. The clock icon top right of each of these screens opens Activity (All / Deleted / Changed, by day; tap for the removed copy). Before PROP-038 is applied the app shows no swipe and an empty Activity.

## Build notes (DEL-003, PROP-039, DEC-065)

Migration `supabase/migrations/20261209200000_delete_part2.sql`; pgTAP `supabase/tests/delete_part2.test.sql`.

- **One path:** the six cards join `delete_record(card, id, reason)`, `delete_states(card)` and `process_activity(card)`; each checks the card's Delete key (Admin has every key), a reason (1–200 characters) and writes `delete_log` (D8–D13). Refusals use SQLSTATE `DEL01` with the reason as JSON, as in part 1.
- **D8–D10 Molds, Gauges, Machines:** hard delete as before (Decision 8), only when never used; the key is `molds.delete` / `gauges.delete` / `machines.delete` (no longer the Edit key). The old `settings_delete_state(kind)` and `settings_delete(kind, id)` stay for older apps: they need the Delete key, and the delete needs a reason, so an older app is told to update. In use: `gauges` (a mold with gauges: delete its gauges first) or `settings_used` (used: turn Active off to hide it).
- **D11 Approved order:** `delete_record('sales_orders', order, reason)`, and `cancel_order` on an approved order, with `sales_orders.delete` or Admin: only while nothing is dispatched (status Approved; no line with sent pipes). It frees the order's active `stock_reservations` (released), closes its open short orders, sets the order to Cancelled with the reason, writes `sales_audit` (`cancelled`) and `delete_log`, then the freed pipes go to the next short orders of their sizes. A draft dispatch of the order stays a draft and can no longer be posted. Draft, sent-back and pending orders cancel as before (FR-SAL-014). In use: `dispatched`.
- **D12 Customer:** soft delete (Decisions 6–7) with `customers.delete` or Admin, only when the customer has no order at all; the row is marked `is_deleted` (with when, by whom, why and the `delete_log` row) and made inactive. Customers lists, the order form and edits skip it; its name and code stay on the deleted row and are not reused for its code (CUST numbers only go up). Customer names stay non-unique, as today (lead, 7 Dec 2026). In use: `has_orders`.
- **D13 Cancel dispatch:** `cancel_dispatch` and `delete_record('dispatch', …)` with `dispatch.delete` or Admin (was Admin only); same rule (posted only) and effect; writes `delete_log`. Dispatches cancelled before PROP-039 show in Activity as Changed.
- **App:** Molds, Gauges and Machines swipe and Edit › Delete on the Delete key, with a reason. Order detail: Cancel order on an approved order with nothing dispatched, reason required. Customers: swipe on the list and Delete customer on Edit customer; with orders it's grey: "Has orders, so it can't be deleted. Turn Active off to hide it." Dispatch detail: Cancel with `dispatch.delete`. Clock icon (Activity) on Molds, Gauges, Manage machines, Sales (Orders tab: orders; Customers tab: customers) and Dispatch. Before PROP-039 is applied these deletes don't show.
