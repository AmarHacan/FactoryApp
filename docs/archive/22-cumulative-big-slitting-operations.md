> **Archived 2026-11-28.** Batch entity removed (DEC-028), width ceiling removed (DEC-032). The retained weight rule is in [23](../23-parent-child-coil-ledger.md) §3; current behaviour in [26](../26-big-slitting-redesign.md). Do not use as a requirement source.

# 22. Cumulative Big Slitting Operations

**Status:** Product rules confirmed; implementation correction and validation pending  
**Product-owner approval:** 2026-11-13  
**Feature branch:** `feat/locked-parent-big-slitting`

## 1. Approved operating model

A physical parent coil has at most one Big Slitting operation. The operation is a persistent work record with multiple production batches. Each batch records one or more child coils; all batches belong to the same parent operation.

The parent’s original received weight and original width are immutable historical facts. They must always remain visible and must never be overwritten by slitting activity.

## 2. Parent weight — authoritative product rule (2026-11-13)

**Do not capture parent before-batch or after-batch weight readings. These fields are not part of the approved operator workflow.**

Calculate the parent’s remaining weight from child output weights:

`remaining parent weight = original parent weight - sum of weights of every child coil in every batch`

Equivalent operation-level rule:

`remaining = original parent weight - cumulative child output weight`

Requirements:
- Keep the original parent weight unchanged and visible.
- Calculate remaining weight from the original parent weight and the complete child-coil output ledger; do not decrement or overwrite the original value.
- Include child coils from every batch in the cumulative sum exactly once.
- Reject a transaction if cumulative child output weight exceeds original parent weight; remaining weight must not become negative.
- Do not use parent before/after scale readings in new batch entry, API/RPC inputs, validation or remaining-weight calculations.
- Historical before/after readings already stored for legacy batches must remain readable as historical data; do not rewrite or delete them as part of this change.
- The parent’s original width is also immutable. Child widths are captured per batch and validated against the original parent width for that batch; widths do not form a cumulative parent-width balance and do not reduce remaining width. **Superseded 2026-11-23 (DEC-032):** widths are no longer validated against the parent width at all; only weight is.

## 3. Batch measurements and reconciliation

Each new batch records:
- Batch number, timestamp/actor and idempotency key.
- One or more child coils, each with a unique Coil ID, independently measured width and weight.
- Edge-trim width and independently measured trim weight, where supplied.
- Optional remarks.

Child coil IDs must be globally unique, case-insensitively, across receiving and inventory. Thickness is inherited from the parent.

The remaining-parent-weight formula is based **only on child coil weights**. Trim weight and variance remain separately recorded for reconciliation; they are not subtracted from the original parent weight in the remaining-weight formula.

Per-batch reconciliation may display child output total, measured trim and the resulting difference against the batch's available accounting basis only where that basis is explicitly defined. Do not invent a parent-consumption measurement or silently classify any difference as scrap/process loss. The process-loss and trim disposition methodology remains a separate business decision.

## 4. Inventory, locking and genealogy

- A parent can have only one Big Slitting operation.
- Posting the first batch reserves/locks the parent to that operation. It cannot be selected for another operation or edited/deleted/reposted through Receiving while reserved.
- Additional batches are added to the existing operation.
- Parent original weight and width are immutable.
- Remaining parent weight is a derived balance: original weight less all child output weights linked to the operation.
- Parent remains available to this same operation while calculated remaining weight is positive; do not make it available to unrelated operations.
- When calculated remaining weight reaches zero, the parent is fully consumed and the operation is completed automatically in the same transaction. The app offers no manual Complete action (DEC-030, FR-SLT-016); `complete_big_slitting_operation()` remains in the database but is not called by the app.
- Child coils are new inventory items with parent/root genealogy and source operation/batch references.
- Posted batches and outputs are immutable. Corrections require a future authorized reversal/adjustment workflow.

## 5. Transaction and concurrency requirements

A single database transaction must:
1. Lock the parent inventory row and resolve the unique operation for that parent.
2. Validate operation state and idempotency key.
3. Validate all child IDs, widths and positive measured weights.
4. ~~Validate each batch's child-width total plus recorded trim width against the immutable original parent width, without accumulating width across batches.~~ Withdrawn 2026-11-23 (DEC-032, FR-SLT-023): width is recorded but not validated.
5. Calculate the operation's new cumulative child output weight from all existing outputs plus this batch's outputs.
6. Reject if cumulative child output weight exceeds original parent weight.
7. Derive remaining parent weight as original parent weight minus cumulative child output weight.
8. Insert the batch, child inventory coils, output rows and inventory movements; update derived balances and operation totals atomically.

Any failure rolls back the entire batch. Concurrent attempts against the same parent serialize on the parent row; duplicate retries must not duplicate children or movements.

## 6. UI requirements

### New operation and add batch
- Do not show parent weight BEFORE or AFTER fields.
- Show immutable parent Coil ID, original width, original thickness and original weight.
- Capture child Coil ID (generated by default, editable by operator), width and measured weight.
- Capture trim width/weight and optional remarks as applicable.
- Additional batches are added to the same parent operation.

### Operation detail
Show original parent weight and width as immutable values, calculated remaining parent weight, cumulative child output weight, batch history, per-batch child coils, trim/variance records and genealogy. Clearly distinguish original values from derived totals.

### Completion
The calculated remaining parent weight must be zero for the operation to be considered fully consumed/completed. Do not allow an operator to force-complete a positive calculated remainder under this approved rule. A separate disposition/reopen workflow would require a new product-owner decision.

## 7. Migration and historical compatibility

Use forward-only migrations. Preserve legacy batch readings and existing operation history. New batches must not require before/after parent readings. If legacy schema columns are retained for compatibility, they must be nullable/unused for new batch writes; historical values remain unchanged. Recalculate every historical operation during the forward migration using original parent weight minus all linked child output weights. Historical operations with a positive recalculated balance are reopened as in-progress and their parent coils become reserved; zero-balance operations remain completed/consumed. Preserve legacy before/after batch readings unchanged. This behavior was explicitly selected by the product owner on 2026-11-13.

## 8. Acceptance criteria

- One operation per parent coil.
- Multiple batches per operation.
- No before/after parent weight fields in new batch UI or RPC contract.
- Original parent weight and width never change.
- Remaining weight always equals original parent weight minus all child output weights across all batches.
- Child weights are counted exactly once and remaining weight cannot be negative.
- Child widths are batch-level measurements; no cumulative remaining-width calculation.
- Child IDs are globally unique, case-insensitively.
- Child thickness inherits from parent.
- Trim and variance remain separately visible and are not deducted in the remaining-weight formula.
- Parent locking prevents unrelated use while the operation is in progress.
- Completion is guarded by calculated remaining weight equal to zero.
- All legacy operations are recalculated using the same child-output formula; positive-balance operations reopen as in-progress with reserved parents, zero-balance operations remain completed. Historical before/after readings remain unchanged and readable.
- Idempotency/concurrency protections prevent duplicate outputs and movements.
- Posted batches are immutable; corrections require an authorized future reversal workflow.

## 9. Delivery gates

- [x] Product owner confirmed no parent before/after batch readings.
- [x] Product owner confirmed original parent weight remains unchanged and visible.
- [x] Product owner confirmed remaining weight is original parent weight minus all child output weights.
- [x] Add forward migration/RPC contract for child-output-derived remaining weight and parent reservation (validation pending).
- [x] Remove parent before/after fields from new batch UI and RPC payload.
- [x] Update operation detail to show derived balance and prevent early completion in the UI.
- [ ] Add automated tests and run CI against the new migration/client contract.
- [ ] Add unit/database/concurrency/idempotency tests and run them.
- [x] Product owner chose to recalculate historical operations too; positive-balance completed operations reopen and their parents are reserved.
- [ ] Review migration against deployed schema and historical data.
- [ ] Update traceability and all affected documentation in the same PR.
- [ ] CI passes and PR reviewed.
- [ ] Merge only after review; apply production migration only after explicit rollout approval.
- [ ] Build and verify Android APK after merge and successful main-branch workflow.
