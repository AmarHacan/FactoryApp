> **Archived 2026-11-28.** Point-in-time review taken when the project had no tables. Current rules: [11-security-and-data-integrity.md](../11-security-and-data-integrity.md). Do not use as a requirement source.

# Supabase Security Review — FactoryApp Development Project

**Status:** Initial security baseline applied to development; remaining recommendations are not yet applied  
**Project:** `ttawlhviacvivdwhcuzb`  
**Region:** `ap-south-1`  
**PostgreSQL:** 17.11  
**Plan:** Free  
**Review boundary:** Database inspection and read-only queries only. No grants, policies, functions, tables, migrations, buckets or settings were changed.

## 1. Executive summary

The project is currently empty of FactoryApp business data, which makes this the right time to establish least-privilege defaults. There are no public ERP tables, migrations, storage buckets, edge functions or Auth users at the time of review.

The principal pre-migration concern is the current default privilege configuration for objects created by `postgres` in `public`: new tables/sequences and functions may receive grants to `anon` and `authenticated` automatically. RLS does not replace object grants; both must be correct.

A second concern is the Supabase security advisor warning for `public.rls_auto_enable()`, a SECURITY DEFINER event-trigger function with EXECUTE grants to `anon` and `authenticated`. It needs a targeted review before changing privileges because it is attached to a PostgreSQL event trigger.

## 2. Observed project state

| Area | Observed state |
|---|---|
| Project health | ACTIVE_HEALTHY |
| Public tables | 0 |
| Public migrations | 0 |
| Edge Functions | 0 |
| Storage buckets | 0 |
| Auth users | 0 |
| Public RLS policies | 0 |
| Realtime publication tables | 0 |
| ERP schema/data | None found |
| Security advisor | 2 warnings, both concerning function EXECUTE grants |

Platform-managed schemas such as `auth`, `storage`, `realtime` and `vault` exist; they are not FactoryApp business tables.

## 3. Findings

### F-01 — Broad default privileges on future public objects

**Severity:** High pre-migration configuration risk  
**Observed:** Default privileges for objects created by `postgres` in `public` grant table privileges (including read/write-related privileges) to `anon`, `authenticated` and `service_role`. Default function EXECUTE is also granted to client roles.

**Impact:** Future tables or functions may become reachable by API roles by default. RLS can restrict rows only after it is enabled and correctly configured; it does not make an unsafe grant configuration acceptable. A new table without RLS or with an overly broad policy could expose or mutate data.

**Recommendation:**
1. Before creating application tables, revoke unnecessary default table, sequence and function privileges from `anon` and `authenticated` for the relevant object-creating role(s).
2. Explicitly grant only the operations needed on each API-exposed object.
3. Keep internal ledger, balance and authorization tables in a non-exposed schema and do not grant client roles direct access.
4. For public tables, enable RLS in the migration and add explicit policies before granting access.
5. Test using actual `anon`, `authenticated` and privileged roles; do not infer security from dashboard visibility alone.

The initial migration has removed the postgres-created public-schema defaults for client roles and created the restricted private schema. Recheck owner/role scope and actual ACLs before each future migration that adds exposed objects.

### F-02 — SECURITY DEFINER event-trigger function has client EXECUTE grants

**Severity:** Medium; advisor warning  
**Observed:** `public.rls_auto_enable()` is SECURITY DEFINER, uses `search_path = pg_catalog`, is attached to an event trigger named `ensure_rls`, and has EXECUTE grants including `anon` and `authenticated`. The Supabase security advisor reports both roles.

**Impact:** SECURITY DEFINER functions execute with their owner's privileges when invoked. A client-executable SECURITY DEFINER function is a risk pattern, even though this function is an event-trigger function rather than an ordinary RPC routine.

**Recommendation:**
1. Inspect the event trigger owner, function owner, function ACL and PostgreSQL event-trigger execution semantics.
2. Verify whether revoking client EXECUTE privileges is compatible with the existing event trigger.
3. Revoke unnecessary client execution privileges if safe; preserve the event trigger's required execution path.
4. Keep a fixed safe search path and schema-qualify object references.
5. Re-run Supabase security advisors after remediation.

Do not drop or replace this function/event trigger without understanding why it was installed and whether the project relies on automatic RLS enablement.

### F-03 — No application RLS policies or storage policies yet

**Severity:** Informational now; blocking before data access  
**Observed:** No public application tables or policies and no Storage buckets exist. Storage platform tables have RLS enabled, but there are no application buckets/policies.

**Recommendation:** This is not a defect while no application data exists. Before creating any API-exposed table, enable RLS and add explicit policies. Create private buckets only when a real document/photo use case is implemented; define per-bucket policies for authenticated site members and authorized roles.

### F-04 — No Auth users or role provisioning workflow

**Severity:** Design gap  
**Observed:** No Auth users exist and there is no application authorization model yet.

**Recommendation:** Define an administrator-controlled onboarding flow. Store site membership and role assignments in server-controlled database tables or trusted app metadata. Never authorize using user-editable `user_metadata`. Define recovery and offboarding behavior, including revoking memberships and sessions.

## 4. Target security architecture

### API exposure
- Expose only the schema(s) needed by Supabase Data API.
- Keep internal posting implementation, stock ledger, balance projection and authorization internals in a non-exposed schema.
- Never expose database credentials, service-role keys or secret keys in the APK.
- Treat the publishable/anon key as public; RLS and grants are the security boundary.

### Grants and RLS
- Apply least-privilege grants independently of RLS.
- RLS on every exposed table, including lookup tables where appropriate.
- Site-scoped policies must verify active membership for the row's site.
- Role checks must use server-controlled role assignments.
- UPDATE policies must constrain both existing-row access and the resulting row state.
- Views must be configured to respect caller permissions/RLS (PostgreSQL 15+ `security_invoker` where applicable).
- Revoke client access to internal tables and sequences unless a specific, reviewed use case requires it.

### Critical posting functions
Stock/production/dispatch posting should be narrow database functions with:
- authenticated actor derived from `auth.uid()`, never trusted from a client-supplied actor ID;
- site membership and action permission checked inside the transaction;
- fixed safe `search_path`, schema-qualified references and minimal SECURITY DEFINER use;
- explicit EXECUTE grants only to the intended API role;
- validation of document state, quantities, QC disposition and available stock;
- idempotency and deterministic locking;
- atomic ledger, balance and document-state updates;
- immutable posted history and reversal-only correction.

SECURITY DEFINER should be used only where necessary to perform controlled writes to private tables; helper functions must not become generic arbitrary-SQL or arbitrary-row mutation interfaces.

### Storage
- Private buckets only for QC photos, receipt documents and dispatch evidence if approved.
- Object paths should be site/document scoped and checked against database membership/permissions.
- Avoid public buckets for business records.
- Apply least-privilege SELECT/INSERT/UPDATE/DELETE policies; Storage upsert requires the relevant INSERT, SELECT and UPDATE permissions.

### Realtime
- Subscribe only to tables/channels required by the UI.
- Ensure RLS governs row visibility.
- Treat events as invalidation signals; refetch authorized current state.
- Do not use Realtime as a transaction or stock-consistency mechanism.

## 5. Recommended remediation order

1. Confirm the project is dedicated to FactoryApp development and not shared with unrelated workloads.
2. Review and safely remediate default privileges for future objects.
3. Review `rls_auto_enable()` and its event trigger; resolve advisor warnings without breaking automatic RLS behavior.
4. Create private/internal schema and explicit API grants.
5. Add tables with RLS enabled in the same migration and explicit policies.
6. Add role/membership model and trusted onboarding path.
7. Add narrowly scoped posting functions.
8. Run security advisors and automated tests with anon, authenticated users from different sites, users with different roles, and privileged backend contexts.
9. Before production, define separate production project, backup/restore tests, monitoring, secret rotation and access review.

## 6. Security test matrix

| Test | Expected result |
|---|---|
| Anonymous user reads ERP tables | Denied |
| Authenticated user without site membership reads site data | Denied |
| User from Site A reads Site B records | Denied |
| Operator attempts QC release without permission | Denied |
| Store Keeper attempts sales approval without permission | Denied |
| Client directly inserts/updates stock ledger | Denied |
| Client invokes posting RPC without permission | Denied |
| Duplicate post with same idempotency key and same payload | Original result returned; no duplicate movement |
| Same key with different payload | Rejected |
| Two concurrent withdrawals compete for same stock | No negative stock; one fails or waits then revalidates |
| User edits/deletes posted transaction | Denied |
| Unauthorized Storage object read | Denied |
| Realtime subscription to unauthorized site rows | No unauthorized row data |

## 7. References

- Supabase: Securing the Data API — https://supabase.com/docs/guides/api/securing-your-api
- Supabase: Secure data — https://supabase.com/docs/guides/database/secure-data
- Supabase: Storage access control — https://supabase.com/docs/guides/storage/security/access-control
- Supabase database linter: anon SECURITY DEFINER EXECUTE — https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable
- Supabase database linter: authenticated SECURITY DEFINER EXECUTE — https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable

## 8. Approval boundary

The initial security baseline and receiving-draft schema have been applied to the development project. Remaining domain schema changes (inventory, production, QC, scrap, sales and dispatch) remain gated on unresolved factory decisions and explicit approval. The Auth leaked-password-protection advisor warning remains outstanding and is a dashboard Auth setting, not a database migration.
