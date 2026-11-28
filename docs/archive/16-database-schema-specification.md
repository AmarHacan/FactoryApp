> **Archived 2026-11-28.** This proposed schema was not adopted. Current schema: [23-parent-child-coil-ledger.md](../23-parent-child-coil-ledger.md) and the stage docs 25–29. Do not use as a requirement source.

# FactoryApp Database Schema Specification

**Status:** Partially implemented — receiving drafts migrated to development; remaining domain schema is proposed for review  
**Database:** Existing Supabase PostgreSQL project  
**Scope:** Android-first factory ERP; online-first; shared multi-user database  
**Rule:** This document is a design artifact. It does not authorize database changes.

## 1. Design decisions and boundaries

- PostgreSQL is the system of record. The mobile client never calculates or writes authoritative stock balances.
- Use UUID primary keys. Keep human-readable document numbers as separate unique business identifiers.
- Store weight in kilograms as `NUMERIC(18,3)`. Convert to metric tonnes only in the UI/reporting layer.
- Model a `site` dimension from the start. The initial deployment may operate one site, but records and authorization remain site-scoped so a second plant does not require redesign.
- Separate physical batch identity from inventory quantity and from the stock ledger.
- Posted records are immutable. Corrections use linked reversal/adjustment documents.
- All posting operations must be atomic, idempotent and concurrency-safe.
- Use UTC `timestamptz` for event timestamps; retain business dates separately where operationally required.
- Do not assume unconfirmed manufacturing rules. Items marked **decision required** remain configurable or blocked from implementation.

## 2. Schemas

| PostgreSQL schema | Purpose | API exposure |
|---|---|---|
| `public` | Mobile-facing master/read models and narrowly granted RPC entry points | Exposed, allow-listed |
| `private` | Authorization helpers, internal posting routines, internal audit/ledger implementation | Not exposed through PostgREST |
| `auth` | Supabase-managed authentication | Platform-managed |
| `storage` | Supabase Storage metadata | Platform-managed; policies required per bucket |

Do not put privileged helper functions or internal tables in an API-exposed schema merely for convenience.

## 3. Identity, membership and authorization

### `public.profiles`
- `user_id uuid PK references auth.users(id)`
- `display_name text NOT NULL`
- `employee_code text UNIQUE` (nullable until numbering is agreed)
- `is_active boolean NOT NULL DEFAULT true`
- `created_at, updated_at timestamptz NOT NULL`

Profile data is not an authorization source.

### `public.sites`
- `id uuid PK`
- `code text UNIQUE NOT NULL`
- `name text NOT NULL`
- `is_active boolean NOT NULL DEFAULT true`

### `public.site_memberships`
- `id uuid PK`
- `site_id uuid FK sites`
- `user_id uuid FK auth.users`
- `is_active boolean NOT NULL DEFAULT true`
- unique `(site_id, user_id)`

### `private.roles`, `private.permissions`, `private.role_permissions`, `private.user_site_roles`
Role definitions and assignments are server-controlled. Candidate roles from the requirements are Super Admin, Boss, Production Manager, Operator, Store Keeper, QC, Sales, Dispatcher and Accountant. Permission identifiers should be action-oriented (for example `inventory.receive`, `inventory.post`, `production.complete`, `qc.release`, `dispatch.post`, `sales.approve`), not just screen names.

Do not authorize from user-editable `user_metadata`. Role assignment must be performed through a trusted administrative workflow. Decide whether Super Admin is global or site-scoped before implementation.

## 4. Master data

### `public.materials`
Material/product catalogue: `id`, `code`, `name`, `material_type`, `base_uom`, `is_active`, timestamps. Material types should distinguish raw material, WIP, finished goods and scrap/recoverable material if scrap is confirmed as inventory.

### `public.grades`
Grade catalogue: `id`, `code`, `name`, optional specification fields, `is_active`.

### `public.parties`
Supplier/customer master with a controlled `party_type` or separate role links. Avoid duplicating the same legal entity if it is both supplier and customer.

### `public.stock_locations`
Site-scoped physical or logical locations: `id`, `site_id`, `code`, `name`, `location_type`, `is_active`. Types may include receiving, raw store, process/WIP, finished goods, dispatch staging, scrap and quarantine. Confirm actual factory locations.

### `public.process_types`
Controlled process catalogue: receiving, big slitting, pickling, rolling, small slitting, pipe making, QC, and any confirmed rework/outsourced process. Process routing and bypass rules require factory confirmation.

## 5. Receiving and batch identity

### `public.receiving_drafts` (implemented)

Unposted receiving drafts are persisted with a UUID, case-insensitively unique text coil ID, identifier source (`user` or `system`), thickness/width in mm, weight in KG (`NUMERIC(18,3)`), entry date, optional source/bilty/certification references, creator and timestamps. System coil IDs are generated by a database default; manually entered text IDs are accepted. RLS currently restricts each draft to its creator as an interim safeguard until the site/role access matrix is approved. Draft creation does not create a batch, receipt posting or stock movement.

### `public.receipts` and `public.receipt_lines`
A receipt header records supplier, supplier document reference, site, received date, status, creator and posting metadata. Lines record material, grade, ordered/received weight, UOM, inspection state and source references. A receipt is a business document; posting it creates stock ledger movements.

### `public.batches`
Represents a traceable physical coil, slit coil, WIP lot or finished batch:
- `id uuid PK`
- `site_id uuid FK`
- `batch_code text NOT NULL` (unique within site once numbering is agreed)
- `material_id uuid FK`
- `grade_id uuid FK nullable`
- `batch_kind text NOT NULL`
- `parent/source reference fields only where appropriate`
- `created_from_type, created_from_id` for traceable source document
- `created_at, created_by`

A batch is not a stock balance. Its quantity is derived from posted ledger movements. A batch may have multiple parents only if controlled blending/combining is approved.

## 6. Inventory ledger

### `private.stock_transactions`
Internal posting envelope:
- `id uuid PK`, `site_id`, `transaction_number`
- `transaction_type`, `status` (draft/posted/reversed)
- `source_type`, `source_id`
- `idempotency_key`, `request_hash`
- `created_by`, `posted_by`, `created_at`, `posted_at`
- `reversal_of_id` nullable

Unique constraints: idempotency key within the defined actor/site or client-operation scope; transaction number within site. Exact idempotency scope to be finalized.

### `private.stock_movements`
Append-only ledger lines:
- `id uuid PK`, `transaction_id FK`
- `site_id`, `location_id`, `batch_id`
- `inventory_state` (available, quarantine, reserved, blocked, etc. — finalize states)
- `quantity_kg numeric(18,3) NOT NULL`
- optional `movement_pair_id` or transfer reference
- `created_at`

Use signed movements or paired source/destination movements consistently. The preferred implementation is paired movements for transfers and explicit positive/negative deltas for receipts/consumption/production, with a database-enforced transaction balancing rule where applicable. Never mix conventions within a posting type.

### `private.stock_balances`
Transactionally maintained projection keyed by `(site_id, location_id, batch_id, inventory_state)`, with `quantity_kg numeric(18,3)`. This is a performance projection, not the source of truth. Update it in the same database transaction as ledger insertion. Reconciliation must be able to rebuild it from the ledger.

### Posting invariants
1. Validate actor, site membership, permission, document state and source references.
2. Claim the idempotency key and compare request hash; same key/same payload returns the original result, same key/different payload is rejected.
3. Lock affected balance keys in deterministic sorted order (or use an equivalent serialization strategy).
4. Validate sufficient available stock and prevent negative balances.
5. Insert transaction and ledger rows, update balance projections and mark the source document posted in one transaction.
6. Commit once; any failure rolls back every effect.
7. Do not update or delete posted ledger rows. Reverse with a new linked transaction.

A stock posting must not be implemented as separate client-side API calls.

## 7. Production and batch genealogy

### `public.production_orders`
Site, order number, product/material specification, planned quantity, priority, status, due date, creator and approval metadata.

### `public.process_runs`
One execution of a process step: process type, site, order, machine/workstation if later confirmed, operator, start/end timestamps, status, input/output totals, loss totals and approval metadata.

### `public.process_run_inputs` / `public.process_run_outputs`
Reference input/output batch IDs and quantities in KG. These are operational records; posting must create the corresponding stock movements atomically.

### `public.batch_genealogy_edges`
Directed parent-to-child links with process run, input quantity, output quantity allocation and timestamp. Enforce no self-edge and prevent cycles through a controlled posting routine. Preserve many-to-many relationships only if combining is approved.

Production mass balance must account for input = accepted output + recoverable scrap + measured process loss + explicitly categorized variance. Tolerances, rounding and variance approvals are **decision required**.

## 8. Quality, wastage and scrap

### `public.qc_inspections` / `public.qc_results`
Inspection subject (batch/process run/dispatch), inspector, test definition, measured value, unit, result, disposition, notes, timestamps and attachments reference. Define controlled test catalogue and sampling plan after QC requirements are supplied.

QC dispositions should support hold and release. Partial acceptance/rejection requires quantity-level batch splitting and is **decision required**.

### `public.wastage_events`
Process run, batch, category, measured quantity, unit, reason, recorder, verifier and approval. Do not treat all wastage as scrap inventory.

If scrap is recoverable stock, create a distinct scrap batch/material and ledger movements. If it is disposal/loss, record it as a non-stock loss event. This policy is **decision required**.

## 9. Sales, reservation and dispatch

### `public.sales_orders` / `public.sales_order_lines`
Customer, order number, dates, status, product/grade specification, ordered quantity and approval metadata. Reservations should be represented separately from physical stock; reservation rules must not silently reduce ledger quantity.

### `public.dispatches` / `public.dispatch_lines`
Dispatch document, customer/order, staging location, batch allocations, planned and verified weights, vehicle/reference details if required, QC/release status, approval and posting metadata. Dispatch posting consumes stock atomically. Weight authority, tolerance and discrepancy approval are **decision required**.

### `public.approvals`
Generic approval history linked to a typed source document: action, requester, approver, decision, reason, timestamp. Enforce separation of duties where policy requires it; never rely only on a UI button.

## 10. Audit, attachments and idempotency

- `private.audit_events`: actor, site, action, entity type/id, timestamp, request/correlation ID and safe before/after data. Do not store secrets or unnecessary personal data.
- Idempotency records should be retained for at least the maximum retry/replay window and linked to the posted transaction.
- Store files in private Supabase Storage buckets. Store object path and metadata in a database record; do not make factory documents publicly readable.
- Define retention and deletion policy before production launch.

## 11. Indexing and constraints

Initial index candidates:
- Every foreign key used in joins/filtering.
- `(site_id, batch_code)` unique on batches.
- `(site_id, code)` unique for locations and master codes.
- `(site_id, status, created_at)` for operational queues.
- `(batch_id, created_at)` for ledger/genealogy history.
- `(location_id, batch_id, inventory_state)` unique on balances.
- `(transaction_id)` on ledger lines.
- `(source_type, source_id)` for document-to-posting lookup.
- Idempotency unique index for the chosen scope.
- Avoid speculative indexes until representative query plans exist.

Use CHECK constraints for positive document quantities, allowed enum/status values, valid timestamps and numeric precision. Foreign keys should normally restrict deletion of referenced operational records.

## 12. Decisions required before migration

1. Confirm one plant initially or multiple active plants from day one.
2. Confirm whether different grades/coils may be combined, and permitted conditions.
3. Define process loss calculation, measurement, rounding and tolerance per stage.
4. Decide whether scrap is reusable inventory, saleable stock, disposal, or a combination.
5. Decide QC partial acceptance/rejection and quantity-splitting behavior.
6. Define dispatch weighing authority, tolerance and discrepancy approvals.
7. Confirm actual stock locations and inventory states.
8. Confirm batch/document numbering rules.
9. Define approval matrix and separation-of-duties rules.
10. Define dimensions/length/count units and precision alongside KG.
11. Define rework, returns, cancellations and reversal permissions.
12. Define user onboarding and who can grant roles.
13. Define audit retention, backup, RPO/RTO and outage procedure.

## 13. Migration readiness gate

For the remaining inventory, production, QC, wastage, sales and dispatch schema, no migration should be applied until:
- The open business decisions affecting schema are answered or explicitly deferred with safe defaults.
- The schema ERD and data dictionary are reviewed.
- RLS and grants are reviewed table by table.
- Posting functions and concurrency tests are specified.
- Seed data contains only controlled reference data, not fabricated operational records.
- A rollback/forward-fix plan and backup/restore approach are agreed.
