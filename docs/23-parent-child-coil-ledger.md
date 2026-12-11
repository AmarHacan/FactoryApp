# 23. Parent–Child Coil Ledger

**Status:** Approved schema direction; migration applies and lints locally; database tests being updated  
**Product-owner direction:** 2026-11-14

## 1. Authoritative schema

The legacy `inventory_coils` model is retired. Coil identity and production genealogy are represented by three primary tables:

- `parent_coils`: received parent coils, including immutable coil code, thickness, width and original weight; status, receiving-draft link, audit metadata and soft-delete flag.
- `big_slitting_operations`: one operation per parent coil.
- `big_slitting_children`: one row per usable child coil or waste output. `child_type` is `coil` or `waste`.

No `inventory_coils`, `big_slitting_batches` or `big_slitting_outputs` table is used by the new model. Child coil records are the output ledger; waste is recorded in the same ledger and is not treated as a usable coil.

## 2. Receiving compatibility

The Receiving UI and draft lifecycle remain unchanged. `receiving_drafts`, audit history and correction-request records remain in place. Posting a receiving draft now creates a `parent_coils` row directly, linked by `source_receiving_draft_id`. It does not create a legacy inventory row.

The parent coil code is unique case-insensitively across active parent coils, child coils and active receiving drafts. A repeated post returns the existing parent-coil ID.

## 3. Big Slitting rules

- One operation per parent coil; additional child records append to that same operation without a batch entity.
- Parent original weight, original width, thickness and coil code are immutable.
- No parent before/after scale readings are captured.
- Remaining parent weight is derived as original parent weight minus the sum of every non-deleted child record weight, including both `coil` and `waste`.
- Trim is not deducted from the remaining-weight formula.
- Child coil records are usable downstream; waste records are not inventory coils.
- Child width and weight are positive measured values. Since V2 (2026-11-23, `20261123170000`, DEC-032) the total child width is **not** checked against the parent width; only weight is validated.
- Parent status is `available` before first posting, `reserved` while derived remaining weight is positive, and `consumed` at zero.
- The operation is completed only when derived remaining weight is exactly zero.
- Posted child identity and measurements are immutable. Child status may change as it moves through later production stages.

## 4. Migration strategy

The forward migration preserves receiving drafts and their audit/request history. It migrates existing received parent coils using their existing UUIDs, preserves operation UUIDs, and converts existing Big Slitting outputs into `child_type='coil'` rows. Existing movement history is copied to `coil_movements` with parent/child references. Historical operations are recalculated using the approved child-weight formula.

After the copy, the migration removes `inventory_coils`, `inventory_movements`, `big_slitting_batches` and `big_slitting_outputs`. The replacement tables remain protected by RLS and authenticated read-only grants; writes occur through guarded RPCs.

## 5. Transaction and integrity requirements

The posting RPC locks the parent row, validates the operation and child payload, enforces ID uniqueness and the parent weight ceiling, inserts all children, calculates remaining weight and updates operation/parent status in one transaction. An idempotency key prevents duplicate child inserts on retry. Any failure rolls back the complete posting request.

## 6. Validation status

- [x] Reviewed the connected Supabase catalog, foreign keys, RPC dependencies and pre-reset data counts.
- [x] User-approved application-data reset completed; Receiving drafts, audit rows, correction requests, inventory and slitting rows are now empty. Supabase Auth users and project configuration were preserved.
- [x] Applied migration `20261114024840_parent_child_coil_schema` to the connected Supabase project and confirmed it is recorded in migration history.
- [x] Verified the replacement tables, foreign keys, RLS policies and three posting/completion RPCs exist; all four legacy inventory/batch tables are absent.
- [x] Ran a transaction-scoped smoke test: Receiving post, two usable child coils, appended waste, zero remaining weight, consumed/completed statuses, four movement rows and Receiving audit creation. Test data was rolled back.
- [x] Automated database test suite covers Receiving idempotency, one-operation-per-parent, cumulative child-width ceiling, child/waste weight calculation and completion guard. Parent-lock concurrency and rollback coverage remain additional tests.
- [ ] GitHub migration CI must pass. The latest attempt was blocked before SQL execution because GitHub Actions could not resolve the latest Supabase CLI release due to API rate limiting.
- [ ] Android Receiving and Big Slitting runtime verification remains pending.
- [ ] Merge only after CI and app verification.

## Acid pickling / washing extension (2026-11-21, DEC-031)

Migration `20261121170000_acid_pickling_washing.sql` extends the ledger without changing child coils:

- `washing_runs` (one tank load) and `washing_run_coils` (one row per coil in a load, with weight before, and weight after plus out time once weighed).
- `start_washing()` and `save_washing_weights()` are the only write paths. Both are `security definer`, lock rows and take an idempotency key.
- `coil_movements` accepts `movement_type = 'washing'` (child coil + `washing_run_id`), added when a coil is weighed out.
- `big_slitting_children.weight_kg` and `status` are not changed by washing. "In washing" is derived from an open `washing_run_coils` row.
- Later stages must treat a coil with an open wash as unavailable.

Full requirements: [27-acid-pickling-washing.md](27-acid-pickling-washing.md).

## Remote migration history reconciliation (2026-11-21)

The first workflow deploy found that the remote `supabase_migrations.schema_migrations` history differs from this repository:

- Six migrations were applied under different version numbers. 20261109103000, 20261110130000, 20261110140000, 20261110150000, 20261112160000 and 20261113100000 are recorded remotely as 20261108182511, 20261110175022, 20261110175024, 20261110175027, 20261112132834 and 20261113150523.
- `20261113170000_big_slitting_child_weight_balance` is not recorded remotely. It modifies tables that `20261114024840` drops, so it must be marked applied (never executed) on the remote project.
- `20261114024905_remove_duplicate_parent_operation_index` was applied remotely without a file. It is now captured in `supabase/migrations/` with the exact statement from the remote history (`drop index if exists public.big_slitting_operations_parent_coil_uidx`). That index name is not created by any repository migration, which shows the remote schema may have drifted. The workflow's `supabase db diff --linked` step checks this before any history repair.

The history repair touches only `supabase_migrations.schema_migrations` and needs product-owner approval before it runs.

## Big Slitting tolerance extension (2026-11-24, DEC-033, DEC-034, PROP-009)

Migration `20261124170000_big_slitting_tolerance.sql`:

- **`big_slitting_settings`**: one row (`id = true`), `tolerance_pct numeric(6,3)` default 1, 0–100. Signed-in users can read it; no app user can write it (DEC-033).
- **`big_slitting_children.is_tolerance_waste`** (default false). `width_mm` is now nullable, but only for tolerance waste: the check `big_slitting_children_width_rule` requires tolerance waste to be `waste` with no width, and every other record to have a width. The immutability trigger also covers the new flag.
- **Unique waste IDs (FR-SLT-028)**: `big_slitting_children_code_ci_uidx` makes every child code (coil and waste) unique, ignoring case. The migration stops with a list if saved IDs already repeat, because saved records can't be changed. `add_big_slitting_children()` checks waste IDs against receiving entries, parent coils and child records, and `post_receiving_draft()` checks receiving IDs against waste IDs too.
- **`big_slitting_operations.completion_tolerance_pct`**: the % an operation completed under (FR-SLT-029). Operations already completed are set to 0, because they completed at exactly 0 kg. A trigger refuses to reopen a completed operation or change its completion fields.
- **Completion within the tolerance (FR-SLT-015, 025)**: `add_big_slitting_children()` completes when the weight left is 0, or above 0 with weight left × 100 ≤ parent weight × tolerance %. The rest becomes one Tolerance waste record with the next free `{parent}-W{n}` ID (highest number + 1, skipping IDs used anywhere) and a matching `slitting_consumption` movement, so consumption movements add up to the parent weight. A retry with the same idempotency key returns the operation, even after it completed.
- **`complete_big_slitting_operation()` (FR-SLT-027)**: completes an operation already within the tolerance, adding the Tolerance waste record. It refuses more than the tolerance, and does nothing if the operation is already completed. It keeps its existing signature and its `authenticated` grant.
- Internal helpers `big_slitting_next_waste_code()` and `big_slitting_complete_with_tolerance()` have no grant for app users.

Migration `20261211000000_big_slitting_no_weight_check.sql` (SLT-003, PROP-047, DEC-073; docs/26 FR-SLT-032, 034, 036) changes the two bullets above:

- `add_big_slitting_children()` has no weight limit: the total of the slit coils and waste can be over or under the parent's `original_weight_kg`, and every save completes the operation. It adds no Tolerance waste and stores `completion_tolerance_pct` empty. The `slitting_consumption` movements equal the weights saved, so they no longer always add up to the parent weight; the difference is derived (sum of child weights − original weight).
- `complete_big_slitting_operation()` completes a Not finished operation whatever is left, with no waste record and no stored %.
- `big_slitting_settings`, `is_tolerance_waste` and the existing Tolerance waste rows stay as history. `big_slitting_complete_with_tolerance()` stays; both callers pass 0 kg left.

Tests: `supabase/tests/big_slitting_no_weight_check.test.sql` (replaces `big_slitting_tolerance.test.sql`).

## Bookkeeping only (2026-11-25, DEC-036, PROP-010)

Migration `20261125170000_big_slitting_every_save_completes.sql` replaces `add_big_slitting_children()` so every save finishes the parent: after the weight ceiling check, the weight left must be 0 or within the tolerance (weight left × 100 ≤ parent weight × tolerance %), otherwise the save is refused before anything is written. A save therefore always completes the operation (with Tolerance waste when something is left). New operations are never `in_progress`; existing unfinished operations can be finished by a save that finishes them, or by `complete_big_slitting_operation()` when within the tolerance.

## Factory data reset (2026-11-27, DEC-039)

Migration `20261127090000_reset_factory_data.sql` empties, in one `truncate` statement, `receiving_drafts`, `receiving_draft_audit`, `receiving_edit_requests`, `parent_coils`, `big_slitting_operations`, `big_slitting_children`, `coil_movements`, `washing_runs` and `washing_run_coils`. User accounts and `big_slitting_settings` are kept. No backup was taken (product-owner choice). `truncate` does not fire the row-level immutability triggers, which guard `update` and `delete` only; the ledger rule that posted records are never deleted still applies to the app and every function. On a fresh database the migration has no effect.

## Cold rolling extension (2026-11-27, DEC-040, PROP-012)

Migration `20261127120000_cold_rolling.sql` adds `rolling_runs` (one row per child coil, ever; thickness and width in, actual thickness and width out; no target, no weight), `start_rolling` and `finish_rolling` (security definer, `search_path=''`, idempotency keys, the coil row locked at start), an immutability trigger, and the `rolling` movement type on `coil_movements` (`rolling_run_id`; quantity = the weight after washing, since rolling doesn't weigh). The child coil keeps its ID and `available` status; its current thickness and width are the rolling's values.

## Small slitting extension (2026-11-27, DEC-041, PROP-013)

Migration `20261127150000_small_slitting.sql` adds `small_slitting_operations` (one per rolled child coil, always completed) and `small_slitting_outputs` (strips and waste; waste has no width), `add_small_slitting_outputs` (bookkeeping only with the shared tolerance and automatic Tolerance waste; the rolled coil becomes `consumed`), and the movement types `small_slitting_consumption` and `small_slitting_output` (`small_slitting_operation_id`, `small_slitting_output_id`). Codes share one space across receiving entries, parent coils, Big Slitting children and Small slitting outputs (`coil_code_in_use()` plus insert triggers on `receiving_drafts` and `big_slitting_children`). Genealogy: strip → Small slitting operation → rolled child coil → Big Slitting operation → parent coil → receiving entry.

## Pipe making extension (2026-11-28, DEC-044, PROP-014)

Migration `20261128120000_pipe_making.sql`. Small slitting strips gain `remaining_kg` (back-filled from `weight_kg`; set on insert) and the status `in_process` (available ↔ in_process ↔ consumed; status and `remaining_kg` change only through the pipe functions). A process (`pipe_runs`, one `in_process` per machine) copies the machine's mold and gauge at start; `pipe_run_strips` holds each loaded strip with `start_kg`, `used_kg` and `waste_kg` (`used + waste ≤ start`). Each bundle (`pipe_bundles`, `DDMMYY-n` from `pipe_bundle_day_counters` on the Asia/Karachi date) takes its weight from the open strips in load order and records its share per strip in `pipe_bundle_allocations` (bundle → strip genealogy). At completion waste comes from the latest strips; a strip with weight left stays `in_process` in `pipe_machine_carryover` and becomes strip 1 of the machine's next process.

Ledger (`coil_movements`, `quantity_kg > 0`, new columns `pipe_run_id`, `pipe_bundle_id`, `pipe_bundle_correction_id`): `pipe_making` per strip a bundle used, `pipe_making_waste` per strip at completion, and for corrections `pipe_making_correction_out` (taken from the strip into a bundle or waste) and `pipe_making_correction_in` (given back to the strip from a bundle or waste). For every strip: `weight_kg − making − waste − correction_out + correction_in = remaining_kg` (pgTAP 55).

Integrity: every write is a `security definer` function with `search_path=''`, row locks (machine, run, strip, bundle) and idempotency keys for load, bundle, finish and correction; tables are select-only for `authenticated`; `private.pipe_guard` triggers refuse direct changes and deletes (except assignment rows and allocation shares through their functions); completed and cancelled processes change only by a bundle correction's waste booking; bundles change only through `correct_pipe_bundle`. Roles come from `private.pipe_admins` / `private.pipe_dgms` (seeded empty) until a roles migration exists. Apply to the remote project waits for owner approval (PIP-014).

## Opening stock extension (2026-11-30, DEC-051, PROP-016 part 1)

- `parent_coils.is_opening`: a coil entered through Opening stock ([docs/39](39-opening-stock.md)) has no receiving entry (`source_receiving_draft_id` null, checked) and is otherwise a normal available parent coil; Big Slitting uses it with the normal rules.
- `coil_movements` accepts `movement_type = 'opening'` (one row per opening coil, parent or slit coil) and `'opening_reversal'` (for deleting one; used from part 5).
- `opening_stock_items` records each entered item (stage, entered values, link) and `opening_stock_saves` the idempotency key of each Save; both are written only by `open_stock_save` (Admin only). Part 1 ships the stage "Coils not slit"; parts 2–4 add the other stages and edit / delete.

### Part 2: slit coils (2026-12-01, PROP-016 part 2)

- `big_slitting_children.is_opening` and `thickness_mm`; `operation_id` is nullable, checked as `is_opening = (operation_id is null)`, and an opening row is a coil with its own thickness. It has no parent coil, so nothing before it counts in loss or yield.
- `washing_runs.is_opening` and `rolling_runs.is_opening`: the run rows written for the stages In the tank, Washed, On the mill and Rolled (reference "Opening", started and finished by the admin at the save time). `rolling_runs_thinner` allows actual thickness = thickness in for an opening rolling.
- `opening_stock_items.child_id` links the slit-coil stages; `private.opening_stage_shipped` lists the stages `open_stock_save` takes.
- `start_rolling` takes the coil's own `thickness_mm` when it has no parent coil.

### Part 3: strips (2026-12-03, PROP-016 part 3)

- `small_slitting_outputs.is_opening`; `operation_id` is nullable, checked as `is_opening = (operation_id is null)`, and only strips can be opening. The weight left (`remaining_kg`) starts at the entered weight. No ledger row is posted, as for Pipe making loads.
- A strip on a machine is loaded like Load strip: `pipe_run_strips` (start kg = the weight left) on the machine's running process, or on a waiting run opened by `private.pipe_open_run` (leftovers first); a machine whose run is waiting is refused. `opening_stock_items.strip_id` and `machine_id` link the item.

### Part 5: see, edit and delete (2026-12-05, PROP-016 part 5)

- An opening item can be changed or deleted only until normal work uses it (`private.opening_in_use`: a coil reserved or slit; a slit coil washed, rolled or small slit past its opening stage; a strip loaded; a strip on a machine with weight taken, a bundle since it was loaded, or a later load; a pipe bundle once Correct bundle has changed it).
- Delete is soft: the parent coil, slit coil or strip gets `is_deleted` (its ID is free again; the case-insensitive ID indexes on `parent_coils` and `small_slitting_outputs` skip deleted rows), a coil or slit coil gets an `opening_reversal` movement for its weight, and the opening washing / rolling rows written for it are removed (their guard triggers let opening functions delete them, flag `factoryapp.opening_write`). A strip on a machine is unloaded (waiting run) or removed (running process; the process is cancelled when nothing else is loaded and it has no bundles). `opening_stock_items.deleted_at` / `deleted_by` record it.
- `small_slitting_outputs.is_deleted` (opening strips only); the read policy hides deleted strips, and `load_pipe_strip` refuses one.
- `pipe_bundles.is_deleted` (opening bundles only): the read policy hides deleted bundles and the bundle ID is unique among the others only (`pipe_bundles_bundle_code_uidx` replaces the plain unique constraint). A bundle is edited in place (`private.opening_update_bundle`): ID, pipes and weight, tolerance from its copy of the gauge; its mold and gauge stay, and an ID the app gave is kept unless another is typed (its day number is never given again). `private.pipe_guard_bundle` lets opening functions change an opening bundle's ID and delete it.
- Edit = delete and write again in one transaction, same stage; a strip on a machine stays on its machine. Problems come back per field and nothing changes.
- `open_stock_items(stage)`, `open_stock_update(item, line)` and `open_stock_delete(item)` are Admin only and take the same advisory lock as `open_stock_save`.
