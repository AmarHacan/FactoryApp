# 11. Security and Data Integrity

## Authentication and secrets
Use Supabase Auth. The mobile app may contain the project URL and publishable/anon key, protected by RLS. Never embed service-role keys, database passwords or other privileged secrets in the APK or repository.

## Row Level Security
Enable RLS on every table exposed through the API. Define least-privilege policies for each role and operation. Review views, functions and storage policies for unintended privilege escalation.

## Business invariants
Enforce critical rules in PostgreSQL constraints, policies and transactional functions—not only in React Native:
- No negative stock.
- No duplicate posting.
- Atomic stock/production operations.
- Immutable posted records.
- Valid batch genealogy.
- Role/approval restrictions.

## Receiving immutability
- `receiving_drafts` is shared-read for authenticated users and insertable by authenticated users under RLS.
- Authenticated clients have no UPDATE or DELETE table privileges, and owner-scoped update/delete policies are removed. Hiding UI controls is not the security boundary.
- Corrections must be submitted as `receiving_edit_requests` with `requested_by = auth.uid()` and a required reason. No support/admin resolution permission is granted until the role/permission model is approved.
- The legacy `deleted_at` column/deletion-audit trigger, if present from an earlier migration, is inert for ordinary clients because UPDATE is revoked.

## Auditability
- Audit-history reads in the mobile client have a bounded 12-second request timeout. A stalled request must transition to a visible error state rather than leaving an indefinite loading indicator.
Record actor, event, timestamp, source reference and relevant before/after context for sensitive actions. Avoid logging credentials or unnecessary personal data.

## Operational security
Use separate development and production projects. Restrict database access. Rotate secrets if exposed. Maintain backup and restore procedures and test them.

## Realtime
Treat realtime events as hints that data changed. Fetch current authorized data from the database; never trust client event payloads as proof of a valid transaction.
