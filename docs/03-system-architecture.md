# 3. System Architecture

## Approved stack
- Expo + React Native + TypeScript.
- Expo Router.
- Supabase PostgreSQL.
- Supabase Auth and Row Level Security.
- Supabase Storage where file/photo attachments are required.
- Selective Supabase Realtime subscriptions.
- TanStack Query for server state.
- EAS Build for Android and later iOS distribution.
- GitHub for version control.

## Architecture style
Use a modular monolith. Keep business domains separated in the mobile application and database, but do not introduce microservices for the initial product.

## Logical view
Mobile app -> Supabase client/API -> PostgreSQL tables, policies and transactional database functions.
Supabase Auth supplies identity. PostgreSQL RLS and database functions enforce access and business invariants. Realtime may notify relevant clients of committed changes.

## Responsibilities
### Mobile application
- Navigation and role-appropriate user experience.
- Input validation for usability.
- Query/mutation orchestration.
- Clear loading, error and retry states.
- Never treated as the security boundary.

### PostgreSQL
- Authoritative business records.
- Referential integrity and constraints.
- RLS policies.
- Atomic stock and production posting.
- Idempotency and concurrency protection.
- Audit records.

### Edge Functions
Use only when a server-side workflow cannot reasonably be implemented as a database transaction or needs external services/secrets. Do not duplicate core stock rules in mobile code.

## Environments
Maintain separate development, staging/pilot and production environments when the project reaches deployment maturity. Use environment-specific Supabase URLs and publishable keys. Keep secrets in local environment configuration or managed secrets.

## Realtime
Subscribe only to relevant changes and user scopes. Do not broadcast every table to every device. Always re-fetch/validate authoritative state after notifications.

## Reliability
Free-tier infrastructure is suitable for learning and limited pilot validation, not a production uptime guarantee. Before factory-wide reliance, define backup frequency, point-in-time recovery needs, restore objectives, monitoring and support expectations.
