# 22. Cumulative Big Slitting Operations

**Status:** Implementation drafted; validation and migration review pending  
**Product-owner approval:** 2026-11-12  
**Feature branch:** `feat/cumulative-big-slitting-operations`

## 1. Approved operating model

A physical parent coil has at most one Big Slitting operation. The operation is a persistent work record and may receive multiple production batches over time. Each batch adds child coils and its own measurements; it does not create another operation for the same parent.

The operation states are:

- **In progress:** the parent has positive remaining weight and additional batches may be recorded.
- **Completed:** the operator has explicitly closed the operation. No further batches are accepted unless a separately authorized reopen workflow is designed and approved.

A parent with remaining material is not automatically completed. The operator may continue the same operation on another shift/day.

## 2. Parent consumption measurement — confirmed

For every batch, record two independently observed scale readings:

- Parent weight immediately before the batch.
- Parent weight immediately after the batch.

Calculate:

`consumed = before - after`

Reject a batch if either reading is missing, the after reading is negative, or after is greater than or equal to before. The consumed amount must not exceed the authoritative remaining weight. The after reading becomes the next expected before reading for that parent. If the physical reading differs from the ledger's expected balance, block posting and require a documented reconciliation procedure; never silently overwrite the ledger.

Each batch records:
- Batch number and timestamp/actor.
- Before and after parent readings and derived consumed weight.
- One or more child coils with independently measured width and weight.
- Edge-trim width and independently measured trim weight.
- Derived batch variance and optional remarks.
- An idempotency key.

## 3. Reconciliation

Per-batch variance:

`consumed weight - child output weight - measured trim weight`

Operation totals are the sum of all batch consumed weights, child output weights, trim weights and variances. Keep batch-level values visible; a cumulative total must not hide an individual batch discrepancy. Variance is recorded, not silently classified as scrap or process loss. Existing rule remains: no manager-approval gate is implied by variance alone; remarks are optional.

Width reconciliation remains per batch: sum of child widths plus trim width must not exceed the parent width. Trim disposition is still unresolved and trim is not automatically reusable inventory.

## 4. Inventory and genealogy

- Store the original parent weight as immutable received weight.
- Maintain a nonnegative remaining-weight balance updated atomically from before/after readings.
- Keep the parent inventory record available for further processing while remaining weight is positive.
- Mark it consumed only when remaining weight reaches zero; completion of the operation is a separate explicit state.
- Every child coil is a new inventory item, available for its next process, with direct parent, root parent, source operation and source batch references.
- A unique constraint enforces one operation per parent.
- Child Coil IDs remain globally unique, case-insensitively, across receiving and inventory.
- Never edit or delete posted batches/outputs. Corrections require a future authorized reversal/adjustment workflow.

## 5. Transaction and concurrency requirements

A single database transaction must:
1. Lock the parent inventory row.
2. Lock/resolve the operation for that parent.
3. Validate operation state and idempotency key.
4. Verify the before reading matches the authoritative current remaining balance within the exact stored precision; no unapproved tolerance is assumed.
5. Validate the after reading and calculate consumed weight.
6. Validate child IDs, widths, weights, trim values and batch reconciliation.
7. Insert the batch, child inventory coils, output rows and inventory movements.
8. Update parent remaining weight and status.
9. Update operation cumulative totals and audit metadata.

Any failure rolls back the entire batch. Concurrent attempts against the same parent serialize on the parent row; duplicate retries return the original batch result and must not create duplicate children or movements.

## 6. UI requirements

### Big Slitting / Operations
Show one row per parent operation, with parent Coil ID, operation reference/date, In Progress/Completed state, remaining weight, cumulative consumed weight, child count and cumulative variance. Selecting a row opens its detail screen.

### Available Coils
Show original and remaining weight for a parent that has an open operation. Clearly distinguish unprocessed received coils, parents with an in-progress slitting operation, and child coils. Do not show a parent as fully consumed while positive remaining weight exists.

### New operation
Select an eligible parent with no existing operation. Capture first batch's before/after readings, child coils, trim and remarks. Create the single operation and first batch atomically.

### Add batch
From the operation detail screen, select **Add Splits** only while the operation is in progress and remaining weight is positive. Pre-fill the before reading from the authoritative remaining balance, but require operator confirmation/entry of the actual scale reading. Capture after reading and new child coils.

### Operation detail
Show parent identity and original/remaining weight; operation state; batch timeline; each batch's readings, consumed weight, outputs, trim and variance; all child coils with dimensions, weight and genealogy. Provide Add Splits while in progress and Complete Operation as a separate explicit action.

### Completion
Completion is a guarded state transition. It does not change weight balances or fabricate consumption. It is allowed when the operator confirms no further slitting is planned. Remaining material, if any, remains visible and must have a documented disposition before any later processing; a future reopen policy is not yet approved.

## 7. Migration and compatibility

The forward migration adds a remaining-weight field, operation state and a batch ledger. Existing one-shot operations are backfilled as one historical completed batch; existing child outputs are linked to that batch. Historical weights and variance are not recomputed. The migration must be reviewed and tested against a database snapshot before application.

## 8. Acceptance criteria

- A parent can have only one Big Slitting operation.
- The same operation accepts multiple batches until explicitly completed.
- Each batch uses before/after scale readings and derives consumed weight.
- The next batch cannot consume more than the remaining parent balance.
- Before reading must match the authoritative remaining balance; no silent correction/tolerance.
- Each batch supports multiple unique child coils.
- Child genealogy identifies both operation and batch.
- Per-batch and cumulative reconciliation are correct and visible.
- Parent status remains available while remaining weight is positive and becomes consumed only at zero.
- Completing an operation is distinct from exhausting the parent.
- Duplicate retries and concurrent submissions cannot double-consume or duplicate outputs.
- Legacy posted operations remain readable and retain their historical measurements.
- Posted batch records are immutable; correction/reversal is not implemented by editing history.
- RLS and function grants follow the existing authenticated-user boundary until the role matrix is approved.

## 9. Delivery gates

- [x] Product-owner workflow and measurement method confirmed.
- [x] Feature branch created.
- [x] Forward migration foundation drafted and committed.
- [x] Atomic batch-posting and explicit completion RPCs drafted in the forward migration.
- [x] Repository, hooks, operations list, batch entry, and operation detail screens implemented.
- [ ] Unit/database/concurrency/idempotency tests added and run.
- [ ] Migration reviewed against existing project schema and tested on a safe database.
- [ ] CI passes.
- [ ] Product-owner approval before applying Supabase migration.
- [ ] Preview APK/OTA update only after approved code changes and successful validation.


## 10. Implementation notes (2026-11-13)

The feature branch now contains:
- A forward migration adding authoritative remaining weight, operation state, cumulative totals and the batch ledger.
- A single `add_big_slitting_batch` transaction that locks the parent inventory row, checks the before reading against the stored balance, records child coils and movement rows, and updates the remaining balance.
- A guarded `complete_big_slitting_operation` RPC. Reaching zero remaining weight automatically completes the operation; otherwise the operator can explicitly close it.
- Revocation of authenticated execution on the legacy one-shot `create_big_slitting` RPC so clients cannot bypass batch accounting.
- An operations list with search and status filters, an operation detail screen with batch timeline and genealogy, and a batch form that captures before/after scale readings.

**Important rollout boundary:** the migration has not been applied to Supabase, and the feature branch has not been merged or released. The new client expects the migration's columns and RPCs; do not install or use a build containing this client against the old schema. Before applying the migration, validate it against a safe database snapshot and verify the actual deployed schema, constraints, RLS policies and existing operation data.

**Known behavior:** an operator may explicitly complete an operation while a positive remainder exists. That remainder stays visible in inventory, but the unique parent-operation rule prevents starting another operation for that parent. A reopen or transfer workflow is intentionally not included.
