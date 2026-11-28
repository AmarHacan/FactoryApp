# FactoryApp — Agent Instructions

## Mission
Build an Android-first mobile ERP for a steel/pipe manufacturing operation. iOS is a later target using the same codebase. The product is mobile-only: do not create a Windows desktop or web application unless explicitly requested.

## Mandatory source of truth and documentation
- GitHub `main` is the shared source of truth. The product owner reviews committed code/docs with `git pull`.
- Read `docs/00-documentation-governance.md`, `docs/01-project-overview.md`, the PRD, FRD and all relevant domain documents before implementation.
- PRD: `docs/02-product-requirements-document.md`.
- **One home per fact:** `docs/00-documentation-governance.md` §2a says where each fact lives. Write it there once and link elsewhere; never copy requirement rows, status or check output.
- FRD: `docs/03-functional-requirements-specification.md`. Use stable requirement IDs. For stages 25–29 and 35 it is an index; the full text is in the stage doc.
- Decision history and owner wording: `docs/16-decision-log.md` (`docs/archive/21-…` is frozen).
- Requirement → code → test mapping: `docs/17-feature-status-and-traceability.md`. Task status lives only in `WorkLog/global-task.xml`.
- Read only what the task needs: grep large docs for the IDs you touch instead of reading them whole; never read `docs/archive/`.
- Open business questions: `docs/14-open-business-decisions.md`.
- Follow the canonical documentation index and precedence rules in `docs/00-documentation-governance.md`.
- Do not silently invent, reconcile, infer or change business rules. Mark information as confirmed, proposed, assumed for technical design, or unknown.
- When the source material is silent or ambiguous, record an open decision and ask the product owner before implementing irreversible or business-critical behavior.
- Every implementation must trace to approved requirement IDs or an explicitly approved technical task. Unapproved scope is not to be added.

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

## Required engineering workflow
1. Inspect the current GitHub repository state before changes; do not assume local, uncommitted or previously described files exist remotely.
2. Identify affected FRD requirement IDs, decision-log entries and current feature status.
3. State a small implementation plan and call out unknowns/assumptions before work.
4. Implement only the approved scope.
5. Add/modify SQL migrations for every schema change; do not rely on manual dashboard-only schema edits.
6. Add tests for business rules, authorization, concurrency and failure cases appropriate to the feature.
7. Run TypeScript checks, lint, tests and relevant migration checks when the environment permits. Report exact commands and actual results; never claim checks passed if not run.
8. Keep secrets out of source control. Maintain `.env.example` with placeholders only.
9. Avoid unnecessary dependencies and architectural complexity.
10. Before committing, update each affected fact in its one home (stage doc, docs/03 for new IDs, docs/16, docs/17 mapping) when affected. Update release notes only for a named release.
11. Review the diff for secrets, undocumented behavior, fabricated requirements and scope creep.
12. Commit focused changes to GitHub and report commit SHA, changed paths, tests and remaining work.

## Evidence and honesty
- Never claim a screen, endpoint, migration, policy, test, build or deployment exists without inspecting the repository or executing the relevant check.
- Never claim tests passed unless their output was observed.
- Do not treat mock data, TODOs, screenshots, design proposals or local uncommitted changes as implemented/verified functionality.
- If code and documentation disagree, report the discrepancy and resolve it through an explicit change; do not silently redefine the requirement.
- A feature is not Verified until acceptance tests pass and evidence is recorded.
- A commit is not a release. A rendered screen is not a completed feature.

## Scope exclusions unless approved
No .NET backend, microservices, Windows/web application, offline-first sync, machine/scale integration, AI forecasting or advanced accounting/purchasing/maintenance modules in the initial scope.

## Supabase approval boundary
The existing Supabase project is approved for development. Database design and security review are authorized, but applying migrations, changing grants/policies/functions, creating tables/buckets or altering project settings requires explicit product-owner approval.

## Definition of done
A feature is complete only when approved requirements, UI behavior, data contracts, authorization, error handling, tests and documentation agree. Report limitations and unverified items explicitly.
