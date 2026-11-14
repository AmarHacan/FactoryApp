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
- Child width and weight are positive measured values. The submitted set's total width cannot exceed the original parent width.
- Parent status is `available` before first posting, `reserved` while derived remaining weight is positive, and `consumed` at zero.
- The operation is completed only when derived remaining weight is exactly zero.
- Posted child identity and measurements are immutable. Child status may change as it moves through later production stages.

## 4. Migration strategy

The forward migration preserves receiving drafts and their audit/request history. It migrates existing received parent coils using their existing UUIDs, preserves operation UUIDs, and converts existing Big Slitting outputs into `child_type='coil'` rows. Existing movement history is copied to `coil_movements` with parent/child references. Historical operations are recalculated using the approved child-weight formula.

After the copy, the migration removes `inventory_coils`, `inventory_movements`, `big_slitting_batches` and `big_slitting_outputs`. The replacement tables remain protected by RLS and authenticated read-only grants; writes occur through guarded RPCs.

## 5. Transaction and integrity requirements

The posting RPC locks the parent row, validates the operation and child payload, enforces ID uniqueness and the parent weight ceiling, inserts all children, calculates remaining weight and updates operation/parent status in one transaction. An idempotency key prevents duplicate child inserts on retry. Any failure rolls back the complete posting request.

## 6. Validation gates

- [ ] Review migration against live development catalog and all foreign-key/function dependencies.
- [ ] Confirm existing receiving drafts, audit and correction requests remain intact.
- [ ] Verify migration preserves existing parent, operation, child and movement history.
- [x] Add automated tests for receiving idempotency, one-operation-per-parent, cumulative child-width ceiling, child/waste weight calculation and completion guard. Parent-lock concurrency and transaction rollback remain additional test coverage.
- [ ] Run Supabase migration validation and application typecheck/lint.
- [ ] Verify Receiving and Big Slitting end-to-end on Android.
- [ ] Merge only after review and CI. Do not apply to production without explicit rollout approval.
