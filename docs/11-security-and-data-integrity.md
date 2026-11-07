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

## Auditability
Record actor, event, timestamp, source reference and relevant before/after context for sensitive actions. Avoid logging credentials or unnecessary personal data.

## Operational security
Use separate development and production projects. Restrict database access. Rotate secrets if exposed. Maintain backup and restore procedures and test them.

## Realtime
Treat realtime events as hints that data changed. Fetch current authorized data from the database; never trust client event payloads as proof of a valid transaction.
