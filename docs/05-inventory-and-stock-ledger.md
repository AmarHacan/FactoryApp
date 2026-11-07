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
