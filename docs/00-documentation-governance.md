# FactoryApp Documentation Governance

**Status:** Active project rule  
**Owner:** Product owner (factory/business decisions) and development agent (technical documentation and implementation)  
**Repository:** `AmarHacan/FactoryApp`

## 1. Purpose

This repository is the single source of truth for FactoryApp requirements, decisions, architecture, functionality, implementation status, tests and release history. The purpose is to prevent undocumented scope changes, invented business rules, contradictory implementation and work drifting away from the approved product.

The code must implement approved documentation. Documentation must describe actual code and tested behavior. Neither may silently drift from the other.

## 2. Authority and precedence

When sources conflict, apply this order:

1. Explicit, current decisions made by the product owner in the project conversation and recorded in the decision log.
2. Approved PRD and FRD requirements.
3. Approved domain/workflow specifications and acceptance criteria.
4. Approved architecture, database and security specifications.
5. Current implementation and tests (evidence of what exists, not authority to redefine requirements).
6. Original supplied guide and other reference material.
7. Developer assumptions or general industry practice.

A lower-level source cannot silently override a higher-level one. If the conversation confirms a decision that is not yet in Git, record it in the product-owner requirements register and decision log, then update affected canonical docs before implementation.

## 3. Required documentation set

| Document | Purpose | Update trigger |
|---|---|---|
| `00-documentation-governance.md` | Rules, authority and change process | Governance changes |
| `01-project-overview.md` | Product scope, users and constraints | Scope/vision changes |
| `02-product-requirements-document.md` | Product goals, outcomes, boundaries and success measures (PRD) | Product-level change |
| `03-functional-requirements-specification.md` | Detailed functional behavior and stable requirement IDs (FRD) | Feature/workflow change |
| `03-system-architecture.md` | Runtime architecture and technology choices (legacy numbering retained) | Architecture change |
| `04-database-design.md` and `16-database-schema-specification.md` | High-level domain inventory and detailed proposed schema | Data model change |
| `05-inventory-and-stock-ledger.md` | Stock rules and posting contracts | Inventory behavior change |
| `06-production-workflows.md` | Production stages and transitions | Production workflow change |
| `07-batch-genealogy.md` | Traceability rules | Genealogy change |
| `08-quality-and-wastage.md` | QC, scrap and loss behavior | QC/wastage change |
| `09-sales-and-dispatch.md` | Order, approval and dispatch behavior | Sales/dispatch change |
| `10-roles-and-permissions.md` | Authorization matrix | Role/permission change |
| `11-security-and-data-integrity.md` and `17-supabase-security-review.md` | Security requirements and current project assessment | Security change |
| `12-testing-and-acceptance-criteria.md` | Verification and release gates | Test/acceptance change |
| `13-development-roadmap.md` | Milestones and dependencies | Delivery plan change |
| `14-open-business-decisions.md` | Unresolved business/technical questions | Decision resolved/new question |
| `16-decision-log.md` | Decision history and rationale | Every approved decision |
| `21-product-owner-requirements-register.md` | Chronological register of every direct product-owner requirement and clarification | Every direct requirement or change of direction |
| `17-feature-status-and-traceability.md` | Feature status, requirement-to-code-to-test links | Every implementation change |
| `18-release-notes.md` | User-visible changes by release | Each release |
| `15-deployment-and-environments.md` | Environment and deployment procedure | Deployment change |

Legacy documents may be retained for history, but the index and README must point to the canonical current document. Do not maintain two competing documents for the same subject. If a canonical document replaces a legacy one, mark the legacy file as superseded and link to the replacement.

## 4. Requirement IDs and traceability

Every functional requirement must have a stable ID:
- `FR-AUTH-###` authentication and identity
- `FR-MD-###` master data
- `FR-REC-###` receiving
- `FR-INV-###` inventory
- `FR-PROD-###` production
- `FR-GEN-###` genealogy
- `FR-QC-###` quality
- `FR-WST-###` wastage/scrap
- `FR-SAL-###` sales
- `FR-DSP-###` dispatch
- `FR-RPT-###` reporting
- `FR-AUD-###` audit
- `NFR-SEC-###`, `NFR-PERF-###`, `NFR-REL-###`, `NFR-UX-###` non-functional requirements.

IDs are never reused. A changed requirement keeps its ID and gets a revision note. A removed requirement is marked retired, not deleted.

For every implemented feature, trace:
**Requirement ID → user workflow/screen → data model/API/RPC → authorization rule → test case → release note.**

If any link is not applicable, state why. If a requirement has no test, it is not verified. If code has no requirement or approved technical task, it is unapproved scope.

## 5. Status vocabulary

Use only these statuses:
- **Proposed:** suggested; not approved.
- **Needs clarification:** blocked by missing information.
- **Approved:** explicitly accepted by product owner.
- **In progress:** implementation has started.
- **Implemented:** code exists; verification not yet complete.
- **Verified:** acceptance tests passed and evidence recorded.
- **Released:** included in a named build/release.
- **Deferred:** intentionally postponed.
- **Rejected:** explicitly not proceeding.
- **Retired:** previously approved but removed through a recorded decision.

Never describe Proposed, Implemented or locally tested functionality as Verified or Released.

## 6. Change-control workflow

Before coding:
1. Read AGENTS.md and relevant canonical docs.
2. Identify affected requirement IDs and current feature status.
3. Check the decision log and open decisions.
4. Write a concise implementation plan and note assumptions.
5. Ask the product owner if a business rule, permission, calculation, approval, data retention or irreversible behavior is unclear.

During coding:
1. Work only on the approved scope.
2. Keep business logic at the correct authoritative layer.
3. Add tests for the requirement and failure/security cases.
4. Do not silently introduce new modules, screens, fields, workflows or dependencies.
5. Do not use fabricated factory rules or demo data as if they were real.

Before commit:
1. Record every direct product-owner requirement or clarification in `21-product-owner-requirements-register.md`.
2. Update FRD/domain docs if behavior changed.
2. Update feature traceability and status.
3. Update architecture/schema/security docs if affected.
4. Record approved decisions.
5. Record actual test commands and results.
6. Update release notes only for a release, not merely a commit.
7. Review the diff for secrets, undocumented behavior and scope creep.

## 7. Documentation is mandatory for every code change

**No code change may be committed or merged without its corresponding documentation in the same commit or pull request.** This applies to application code, tests, database migrations, RLS/policies, configuration, CI/CD workflows, dependencies, scripts and infrastructure.

Required practice:
1. Identify the requirement ID(s) or approved technical change that justify the code change.
2. Update the relevant canonical documentation in the same commit/PR. Document behavior and contracts for code changes; schema/security docs for migrations and authorization changes; architecture/configuration/deployment docs for infrastructure and configuration changes; testing docs for test strategy or acceptance changes.
3. Update `17-feature-status-and-traceability.md` so the requirement, implementation paths, migration/API, authorization, tests and status remain traceable.
4. Add or update tests and record the exact checks run and their observed outcomes. Do not write planned checks as passed.
5. Include a documentation section in the PR description listing the docs updated, or explain why no existing canonical document needs a content change. A README-only or commit-message-only note does not replace substantive documentation.
6. Keep documentation and code changes together: do not defer required documentation to a later PR or follow-up commit after the code has already been merged.

A documentation-only change is allowed. A code-only change is not considered ready for review or merge.

## 8. Evidence and anti-hallucination rules

- Distinguish **confirmed**, **proposed**, **assumed for technical design**, and **unknown**.
- Every business rule must cite a requirement ID or decision-log entry.
- Never claim a screen, endpoint, migration, policy, test, build or deployment exists without inspecting the repository or executing the relevant check.
- Never claim tests passed unless they were run and their output was observed.
- Never infer that a feature is complete from a TODO, mock, screenshot or UI shell.
- If documentation and code disagree, report the discrepancy; do not silently choose one.
- If the original guide is silent, record an open decision rather than filling the gap with a plausible-sounding rule.
- Keep a source/reference note for requirements originating in the supplied Factory ERP guide.

## 9. Git and review workflow

- GitHub `main` is the shared source of truth.
- User can review the latest committed code and docs with `git pull`.
- Keep commits focused and descriptive.
- Do not overwrite user changes or force-push.
- Before editing existing files, fetch their current content and SHA.
- Do not commit secrets, local environment files, signing keys or production data.
- Each milestone should be reviewable independently.

## 10. Current scope guardrails

- Android APK first; iOS later from the same Expo React Native codebase.
- Mobile-only; no web/Windows application unless explicitly approved.
- Expo + React Native + TypeScript + Expo Router.
- Supabase PostgreSQL/Auth/RLS; modular monolith.
- Online-first; offline-first sync is not approved.
- No microservices or .NET backend in the initial scope.
- Existing Supabase project is approved for development, but schema/security changes are not approved until separately authorized.

## 11. Definition of done

A feature is complete only when its approved requirements, UI behavior, data contracts, authorization, error handling, tests, documentation and release status agree. A commit is not a release; a rendered screen is not a verified feature.
