# 3. System Architecture

## Approved stack
- Expo + React Native + TypeScript.
- Expo Router.
- Supabase PostgreSQL.
- Supabase Auth and Row Level Security.
- Supabase Storage where file/photo attachments are required.
- Selective Supabase Realtime subscriptions.
- TanStack Query v5 for server state, caching and mutation lifecycle.
- React Native Paper for shared Material Design components and theming.
- EAS Build for Android and later iOS distribution.
- GitHub for version control.

## Architecture style
Use a modular monolith. Keep business domains separated in the mobile application and database, but do not introduce microservices for the initial product.

## Feature request flow
Screens and reusable UI components call feature hooks. Feature hooks use TanStack Query and delegate operations to application services. Services validate use-case inputs and coordinate domain behavior through repository interfaces. Repository implementations own Supabase queries and row/domain mapping. Database constraints, RLS and transactional functions remain authoritative for persistence, authorization and business-critical invariants.

Screen → TanStack Query hook → feature service → repository → Supabase

- **Screens/UI:** presentation, navigation and user interaction only.
- **TanStack Query:** server-state cache, loading/error state, mutations and invalidation. It is not a replacement for local UI state or database transactions.
- **Services:** use-case orchestration and application-level validation; no React or Supabase client dependency.
- **Repositories:** persistence boundary and database mapping; no presentation concerns.
- **Domain models:** typed business concepts and explicit decimal-string representations for PostgreSQL NUMERIC values.
- **Shared components:** reusable, themed React Native Paper controls and common loading/empty/error states.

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

## Implementation boundary
Receiving domain types, validation, a repository contract, a service and TanStack Query hooks establish the first reusable application boundary. The concrete Supabase receiving repository now persists unposted drafts against `public.receiving_drafts`; database RLS is the authoritative creator-only boundary pending the site/role permission model. This adapter does not post receipts, create batches or move stock.


## Explicit workflow state machines
The initial application contains workflows whose states are represented implicitly across component state, auth callbacks, TanStack Query flags and navigation effects. Treat these as explicit state contracts; do not introduce a state-machine dependency solely for these flows.

| Workflow | States | Guardrails |
|---|---|---|
| Authentication bootstrap | initializing, authenticated, unauthenticated, error | Restore persisted session before protected navigation; auth events are authoritative after subscription; sign-out or identity switch clears user-scoped query cache. |
| Sign-in | idle, submitting, authenticated, error | One submission at a time; success derives from auth session; failures retain email and allow retry. |
| Route access | resolving, public, protected | Resolve only from auth state; unauthenticated users cannot render protected routes. |
| Receiving form | editing, invalid, submitting, saved, error | Validate before submit; prevent duplicate submission; reset only after server-confirmed creation; failure preserves inputs. |
| Receiving list | loading, loaded, empty, stale, error | Cached data may remain visible during refresh; expose retry; never show stale data after account switch. |
| Audit timeline | collapsed, loading, loaded, empty, error | Load on demand; bounded request; render changed fields only; retry returns to loading. |
| Sign-out | signing_out, signed_out, error | Disable repeated action; clear identity-scoped cache on confirmed auth transition; surface failure. |
| Release pipeline | validating, building, artifact_ready, failed | PR validation does not create a release APK; only successful main build with verified APK artifact is releasable. |

### Cross-cutting state rules
- TanStack Query owns remote request/cache lifecycle; component state owns transient presentation and form input; PostgreSQL owns durable business state and authorization.
- Scope query keys to authenticated identity when data is user/site-specific, and clear cache when identity changes. AuthProvider clears the TanStack Query cache when an established session signs out or switches users.
- Every asynchronous operation must have observable pending, success and error outcomes; retryable failures expose a retry transition.
- Network interruption must not be mistaken for an empty result or successful mutation.
- Do not clear form state until the server confirms the write; protect mutations against repeated taps.
- UI state is never an authorization control; database grants, RLS and transactional constraints remain authoritative.
