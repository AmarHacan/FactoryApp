# FactoryApp — Agent Instructions

## Mission
Build an Android-first mobile ERP for a steel/pipe manufacturing operation. iOS is a later target using the same codebase. The product is mobile-only: do not create a Windows desktop or web application unless explicitly requested.

## Source of truth
- Read `docs/02-functional-requirements.md` and all relevant documents in `docs/` before implementing a feature.
- Preserve confirmed factory requirements. Do not silently invent, reconcile, or change business rules.
- Record unanswered operational questions in `docs/14-open-business-decisions.md`.
- If a requirement is ambiguous, explain the ambiguity and ask before implementing irreversible business behavior.

## Approved architecture
- Expo + React Native + TypeScript + Expo Router.
- Supabase: PostgreSQL, Auth, Row Level Security, Storage and selective Realtime.
- TanStack Query for server state.
- PostgreSQL functions/transactions for atomic, business-critical posting. Use Edge Functions only where server-side orchestration or external integrations justify them.
- EAS Build for Android builds; preserve iOS compatibility.
- Modular monolith, feature-oriented organization.
- Online-first. Do not add offline synchronization until separately specified.

## Non-negotiable data rules
- Store all weights in kilograms using PostgreSQL NUMERIC(18,3); convert to tonnes only for display.
- The stock ledger is authoritative. Balances are transactionally maintained projections.
- Posted stock transactions are immutable; corrections use explicit reversal/adjustment transactions.
- Prevent negative stock at the database boundary.
- Use idempotency keys for retriable posting operations.
- Lock or otherwise serialize affected stock rows during concurrent postings.
- Make production input/output and stock movements atomic.
- Preserve parent-child batch genealogy across every transformation and handover.
- Enforce authorization with database RLS and server-side checks. UI hiding is not authorization.
- Never ship Supabase service-role or secret keys in the mobile application.
- Realtime is a notification mechanism, not a consistency or transaction mechanism.

## Engineering workflow
1. Inspect the existing repository and report its state before changing files.
2. Propose a small, reviewable implementation plan for each milestone.
3. Implement only the approved milestone.
4. Add/modify SQL migrations for every schema change; do not rely on manual dashboard-only schema edits.
5. Add tests for business rules, authorization and failure cases.
6. Run TypeScript checks, lint, tests and relevant migration checks. Report commands and actual results; never claim checks passed if not run.
7. Keep secrets out of source control. Maintain `.env.example` with placeholders only.
8. Avoid unnecessary dependencies and architectural complexity.
9. Do not add fake/demo business records to production seed data.
10. Summarize files changed, decisions, tests, risks and next step at completion.

## Scope exclusions unless approved
No .NET backend, microservices, Windows/web application, offline-first sync, machine/scale integration, AI forecasting or advanced accounting/purchasing/maintenance modules in the initial scope.

## Definition of done
A feature is not done merely because its screen renders. It must have validated data rules, authorization, error handling, tests, and documented behavior appropriate to its risk.
