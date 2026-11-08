# FactoryApp Feature Status and Traceability Register

**Last reviewed:** 2026-11-08  
**Rule:** Status reflects inspected and verified repository evidence, not intention or UI appearance.

## Status definitions

Proposed · Needs clarification · Approved · In progress · Implemented · Verified · Released · Deferred · Rejected · Retired.

## Product feature register

| Feature | Requirement IDs | Current status | Evidence / next gate |
|---|---|---|---|
| Authentication foundation | FR-AUTH-001–002; NFR-SEC-003 | Implemented (not verified) | Password sign-in, session restoration, sign-out and route protection: app/(auth)/sign-in.tsx, src/features/auth/auth-provider.tsx, src/lib/supabase.ts, src/lib/secure-storage.ts, app/_layout.tsx, app/(app)/settings.tsx and app/index.tsx. Supabase session persistence uses Expo SecureStore. Auth initialization race and sign-in submission cleanup addressed. Android/Supabase runtime verification remains outstanding. |
| User/site/role administration | FR-AUTH-003–005, NFR-SEC-004 | Proposed | Requires approved identity model and provisioning workflow. |
| Master data | FR-MD-001–005 | Proposed | No committed implementation evidence reviewed in this register. |
| Receiving | FR-REC-001–008 | In progress | app/(app)/receiving.tsx provides a mobile draft form with editable user-defined or temporary generated coil IDs and session-only drafts. New domain types, validation, repository contract, application service and TanStack Query hooks establish a reusable boundary. Hooks are not yet wired to a concrete repository. No durable persistence, stock creation or posting exists. Supabase schema/RLS/posting remain unimplemented and require separate approval. |
| Inventory ledger | FR-INV-001–009 | Proposed | Critical database posting design and concurrency tests required. |
| Production workflow baseline | FR-PROD-001–016 | Approved (requirements baseline only) | Six-stage route, stage fields and open decisions documented in docs/19 and docs/06. No production UI, schema, RPC or posting implementation exists. |
| Batch genealogy | FR-GEN-001–008 | Approved (requirements baseline only) | Parent/root lineage and one-to-many split requirements documented in docs/07 and docs/19. No genealogy implementation exists. |
| QC | FR-QC-001–004 | Proposed | QC dispositions and partial acceptance need confirmation. |
| Wastage/scrap | FR-WST-001–005 | Needs clarification | Small-slitting remainder is recorded as a dimensional value; stock/scrap disposition and weight calculation are not approved. |
| Sales | FR-SAL-001–002 | Proposed | Approval matrix and order lifecycle need confirmation. |
| Dispatch | FR-DSP-001–005 | Proposed | Weight verification and variance rules need confirmation. |
| Reporting/audit | FR-RPT-001–004, FR-AUD-001–002 | Proposed | Depends on posted data model and authorization. |
| Database schema | NFR-SEC-001–002, FR-INV-001 etc. | Design proposed; not migrated | See 16-database-schema-specification.md; no migrations applied. |
| Supabase security remediation | NFR-SEC-001–004 | Review complete; remediation not applied | See 17-supabase-security-review.md; explicit approval required before changes. |

## Important limitation

The authentication client foundation has been exercised by the product owner on an Android device against the configured Supabase project: sign-in, sign-out and session restoration after app restart were reported successful. Database-backed profiles, site memberships, roles, RLS policies and authorization controls are not yet implemented. No Supabase project changes or migrations were made.
