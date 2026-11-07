# FactoryApp Product Requirements Document (PRD)

**Version:** 0.1 — baseline draft  
**Status:** Proposed baseline; product-owner review required  
**Source basis:** Supplied Factory ERP Complete Development Guide and explicit project decisions recorded in the repository/project conversation.

## 1. Product summary

FactoryApp is a mobile ERP for a steel/pipe manufacturing operation. It connects material receiving, stock, production, batch traceability, quality, wastage, finished goods, sales and dispatch through a shared cloud database.

The initial product is an Android application. iOS is a later target from the same codebase. It is not a web or Windows desktop ERP.

## 2. Problem and product intent

The factory needs a common operational record across departments so that authorized users can record material movements and manufacturing transformations, follow batches through production, maintain stock visibility and trace finished goods to dispatch.

The application must prioritize correctness, traceability, controlled access and practical factory-floor workflows over feature breadth.

## 3. Product goals

1. Centralize operational records in one shared database.
2. Make stock movements traceable and auditable.
3. Maintain batch genealogy from incoming material to finished goods and dispatch.
4. Record production inputs, outputs, QC and wastage.
5. Enforce role-based permissions at the database boundary.
6. Support multiple users working concurrently without duplicate posting or negative stock.
7. Provide reliable operational visibility and reports based on authoritative records.

## 4. Users and roles

Roles named in the supplied guide:
- Super Admin
- Boss
- Production Manager
- Operator
- Store Keeper
- QC
- Sales
- Dispatcher
- Accountant

The exact permission matrix, site scope and separation-of-duties rules are not yet approved. Role names alone do not grant assumed permissions.

## 5. Product scope

### Initial scope
- Authentication and user/role administration.
- Master data for materials, grades, suppliers, customers and locations.
- Receiving and coil/batch identification.
- Inventory ledger and balances.
- Production orders/runs and process handovers.
- Batch genealogy.
- QC records and dispositions.
- Wastage/scrap records.
- Sales orders, approvals and dispatch.
- Operational reporting and audit history.

### Explicitly out of scope unless approved
- Web/Windows desktop ERP.
- Offline-first synchronization or offline transaction posting.
- Microservices or a separate .NET backend.
- Machine/scale integrations.
- AI forecasting.
- Advanced accounting, payroll, maintenance or purchasing automation beyond the confirmed requirements.

## 6. Manufacturing context

The supplied guide describes receiving, coil/batch storage, big slitting, acid pickling, rolling, small slitting, pipe making, finished-goods warehousing, QC, wastage, sales and dispatch.

The actual route may differ by product. The application must not force every product through every stage until routes and exceptions are confirmed.

## 7. Product principles

- One shared PostgreSQL source of truth.
- Ledger-first inventory; balances are derived projections.
- Atomic posting and idempotent retries.
- No negative stock.
- Immutable posted history with reversal-based corrections.
- Batch genealogy is created with production posting.
- Database-enforced authorization; UI visibility is not security.
- Online-first behavior.
- Explicit business decisions; no invented tolerances, percentages or approvals.

## 8. Non-functional expectations

- Security: least-privilege grants, RLS, secure session handling and no privileged keys in the APK.
- Integrity: constraints, transactional posting, idempotency and concurrency protection.
- Traceability: actor, timestamp, source document and batch relationships.
- Reliability: backup/restore plan and tested recovery before production reliance.
- Usability: clear, low-friction mobile workflows appropriate to operational users.
- Maintainability: modular monolith, documented contracts and automated tests.

Specific performance, availability, recovery and retention targets remain open until workload and business criticality are confirmed.

## 9. Success measures

Proposed measures to baseline during pilot:
- Percentage of receipts, production runs and dispatches recorded in FactoryApp.
- Reconciliation variance between physical stock and ledger.
- Number of duplicate postings and negative-stock incidents (target zero).
- Percentage of finished goods with complete genealogy.
- QC and wastage record completeness.
- Time to locate a batch's source and descendants.
- Unauthorized access test pass rate (target 100%).
- Backup restore test success.

Numeric operational targets and reporting cadence require product-owner approval.

## 10. Constraints and dependencies

- Expo React Native + TypeScript + Expo Router.
- Supabase PostgreSQL/Auth/RLS.
- Existing connected Supabase project is for development.
- Production plan/uptime requirements are not yet defined; free tier is not a production reliability commitment.
- Factory stakeholders must confirm process, QC, stock, scrap, dispatch and approval rules.

## 11. Risks

- Incorrectly assumed manufacturing rules could corrupt stock or genealogy.
- Broad default database grants could expose future tables if not corrected.
- Concurrent postings could create incorrect balances without database serialization.
- Poor batch/grade/coil master data could undermine traceability.
- Free-tier limits or lack of recovery guarantees could disrupt factory operations.
- Incomplete role definitions could expose sensitive operational data.

## 12. Approval and change history

This is a proposed baseline, not a claim that every feature or business rule has been approved. Approved changes must be recorded in `16-decision-log.md`; requirement status and traceability must be updated with each implementation milestone.
