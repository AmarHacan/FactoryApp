# FactoryApp Feature Status and Traceability Register

**Last reviewed:** 2026-11-07  
**Rule:** Status reflects inspected and verified repository evidence, not intention or UI appearance.

## Status definitions

Proposed · Needs clarification · Approved · In progress · Implemented · Verified · Released · Deferred · Rejected · Retired.

## Product feature register

| Feature | Requirement IDs | Current status | Evidence / next gate |
|---|---|---|---|
| Authentication foundation | FR-AUTH-001–002; NFR-SEC-003 | Implemented (not verified) | Password sign-in, session restoration, sign-out and route protection: app/(auth)/sign-in.tsx, src/features/auth/auth-provider.tsx, src/lib/supabase.ts, src/lib/secure-storage.ts, app/_layout.tsx, app/(app)/settings.tsx and app/index.tsx. Supabase session persistence uses Expo SecureStore. Auth initialization race and sign-in submission cleanup addressed. Android/Supabase runtime verification remains outstanding. |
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
| Database schema | NFR-SEC-001–002, FR-INV-001 etc. | Design proposed; not migrated | See 16-database-schema-specification.md; no migrations applied. |
| Supabase security remediation | NFR-SEC-001–004 | Review complete; remediation not applied | See 17-supabase-security-review.md; explicit approval required before changes. |

## Important limitation

The authentication client foundation is implemented, but not Verified: it has not been exercised against a configured Supabase development project or Android device. No database-backed profiles, site memberships, roles, RLS policies or authorization controls exist yet. No Supabase project changes or migrations were made.
