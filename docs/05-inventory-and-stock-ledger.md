# 5. Inventory and Stock Ledger

## Core rule
The stock ledger is the authoritative record of stock movement. A current balance table, if used, is a transactionally maintained projection and must be reconcilable to ledger entries.

## Required behavior
- Record receipts, transfers, production consumption, production output, dispatch, returns and approved adjustments as explicit movements.
- Track material/batch and relevant stock location.
- Keep weight in KG using NUMERIC(18,3).
- Prevent negative stock at the database boundary.
- Make posting atomic: either all related ledger and balance changes commit, or none do.
- Make retries safe using an idempotency key.
- Preserve actor, timestamp, source document and reason where applicable.
- Never silently overwrite posted movements.

## Corrections
Posted transactions are immutable. Correct errors with a linked reversal and replacement/adjustment transaction, preserving the audit trail.

## Concurrency
Concurrent deductions against the same stock must be serialized using appropriate row locks or an equivalent safe database strategy. Validate available stock inside the same transaction that posts the deduction. A client-side balance check is not sufficient.

## Reconciliation
Provide a controlled reconciliation process that compares balances with ledger-derived totals and reports discrepancies. Do not silently rewrite ledger history to force a match.

## Acceptance tests
- Two users attempt to consume the same remaining stock concurrently; only valid quantities can post.
- Duplicate retry does not double-post.
- Failed multi-line posting leaves no partial stock movement.
- Negative stock is rejected.
- Reversal preserves original transaction and audit links.
- Balance projection equals ledger-derived balance.

## Current implementation status (2026-11-12)

The feature branch introduces the first inventory-backed slice:
- `inventory_coils` is the available/consumed coil register, sourced from explicitly posted receiving drafts.
- `inventory_movements` records receipt, full-parent Big Slitting consumption and child-coil output movements.
- Receipt posting and Big Slitting posting are database functions. Big Slitting locks the parent row and posts consumption, operation, outputs, genealogy and movements atomically.
- A parent coil is fully consumed by one Big Slitting operation; partial consumption is not supported in this version.
- Child coils are independently weighed and become available inventory.
- Posting uses an idempotency key; coil identity checks are serialized with transaction advisory locks.
- Direct authenticated table writes are revoked for inventory and production tables; clients read records and call the posting functions.
- Edge trim width and weight are stored on the operation for reconciliation only. Trim is not yet stock.
- Transfers, location balances, dispatch, returns, approved adjustments, reversals, reconciliation tooling and general-purpose ledger balance projections are not implemented.
- This is an initial coil-level stock ledger slice, not yet the complete factory-wide inventory ledger.
