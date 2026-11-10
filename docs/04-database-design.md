# 4. Database Design

## Design principles
- PostgreSQL is the single source of truth.
- Use UUID primary keys for externally referenced entities unless a documented reason requires otherwise.
- Use created_at, updated_at and created_by/posted_by audit fields where appropriate.
- Use NUMERIC(18,3) for weights in kilograms.
- Use explicit status fields and controlled transitions.
- Add foreign keys, check constraints and indexes based on actual query paths.
- Prefer migrations checked into Git over manual-only dashboard changes.

## Suggested domain areas and candidate tables
These are a starting model, not a final schema. Validate against factory workflows before implementation.

### Identity and authorization
- profiles
- roles
- permissions
- role_permissions
- user_roles

### Master data
- materials
- grades
- suppliers
- customers
- locations
- process_types

### Receiving
- `receiving_drafts`: unposted coil receiving entries; authenticated users may read shared rows and create entries. Ordinary clients cannot update or delete a coil. Corrections are represented by `receiving_edit_requests`; no privileged resolution workflow is defined yet.
- `receiving_edit_requests`: requester-attributed correction requests linked to a receiving draft; request status lifecycle exists in schema, but support assignment/resolution UI is not yet implemented.
- purchase_receipts
- receipt_lines
- coils
- material_batches

### Inventory
- stock_transactions
- stock_transaction_lines
- stock_balances (transactionally maintained projection)

### Production
- production_orders
- process_runs
- process_inputs
- process_outputs
- process_handovers

### Genealogy
- batch_relationships (parent/child links and transformation context)

### Quality and wastage
- quality_checks
- quality_results
- wastage_records
- scrap_records (subject to confirmed scrap treatment)

### Sales and dispatch
- sales_orders
- sales_order_lines
- approvals
- dispatches
- dispatch_lines

### Audit
- audit_logs
- idempotency_keys or equivalent posting request records

## Data modeling rules
- Distinguish a physical batch/coil identity from its current stock quantity.
- A batch can be split into multiple child batches; a child may have multiple parents if combining is allowed by approved rules.
- Store all weights in KG; display tonnes as a presentation conversion only.
- Posted ledger entries should not be edited or deleted.
- Balance projections must reconcile to the ledger.
- Define uniqueness constraints for business identifiers after factory numbering rules are confirmed.

## Required design deliverables before production implementation
ER diagram, data dictionary, state-transition diagrams, RLS matrix, migration plan, indexes, retention/audit policy and concurrency design.
