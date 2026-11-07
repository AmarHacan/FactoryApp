# FactoryApp Feature Status and Traceability Register

**Last reviewed:** 2026-11-07  
**Rule:** Status reflects inspected and verified repository evidence, not intention or UI appearance.

## Status definitions

Proposed · Needs clarification · Approved · In progress · Implemented · Verified · Released · Deferred · Rejected · Retired.

## Product feature register

| Feature | Requirement IDs | Current status | Evidence / next gate |
|---|---|---|---|
| Authentication foundation | FR-AUTH-001–002; NFR-SEC-003 | In progress (foundation only) | `app/(auth)/sign-in.tsx`, `src/features/auth/auth-provider.tsx`, `src/lib/supabase.ts`, and `app/_layout.tsx` provide password sign-in, session restoration, sign-out and route protection. Static checks passed on 2026-11-07 (`npm run typecheck`, `npm run lint`, `npm test`; zero tests discovered). Commit `af65c53`. Android/Supabase integration verification remains required. FR-AUTH-003–005 are not implemented. |
| User/site/role administration | FR-AUTH-003–005, NFR-SEC-004 | Proposed | Requires approved identity model and provisioning workflow. |
| Master data | FR-MD-001–005 | Proposed | No committed implementation evidence reviewed in this register. |
| Receiving | FR-REC-001–005 | Proposed | Blocked by schema and receipt workflow approval. |
| Inventory ledger | FR-INV-001–009 | Proposed | Critical database posting design and concurrency tests required. |
| Production | FR-PROD-001–008 | Proposed | Blocked by process-route and mass-balance decisions. |
| Batch genealogy | FR-GEN-001–006 | Proposed | Data model and split/combine rules require approval. |
| QC | FR-QC-001–004 | Proposed | QC dispositions and partial acceptance need confirmation. |
| Wastage/scrap | FR-WST-001–004 | Proposed | Scrap disposition and loss policy need confirmation. |
| Sales | FR-SAL-001–002 | Proposed | Approval matrix and order lifecycle need confirmation. |
| Dispatch | FR-DSP-001–005 | Proposed | Weight verification and variance rules need confirmation. |
| Reporting/audit | FR-RPT-001–004, FR-AUD-001–002 | Proposed | Depends on posted data model and authorization. |
| Database schema | NFR-SEC-001–002, FR-INV-001 etc. | Design proposed; not migrated | See `16-database-schema-specification.md`; no migrations applied. |
| Supabase security remediation | NFR-SEC-001–004 | Review complete; remediation not applied | See `17-supabase-security-review.md`; explicit approval required before changes. |

## Requirement-to-implementation traceability template

For each feature, add/update a row with:
- Requirement ID(s)
- Screen/route/component paths
- Query/mutation/RPC or Edge Function
- Tables and constraints
- RLS policy / permission
- Unit, database, integration and E2E test paths
- Actual test command/result/date
- Commit SHA
- Release/build identifier (only after release)

## Change log

| Date | Change | Commit / evidence |
|---|---|---|
| 2026-11-07 | Established initial PRD/FRD and traceability baseline. | Documentation commit(s); see Git history. |
| 2026-11-07 | Rebasing confirmed the Expo authentication foundation as committed implementation evidence; no database migration or Supabase project change was made. | `af65c53`; static check output recorded above. |

## Important limitation

The authentication foundation is committed, but it is not Verified: it has not been exercised against a configured Supabase development project or on an Android device. No database-backed profiles, site memberships, roles, RLS policies or authorization controls exist yet.
