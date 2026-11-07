# 13. Development Roadmap

## Milestone 0 — Repository and project foundation
Inspect repository; establish Expo TypeScript project; add project instructions; configure lint/type checks; create Supabase migration/test structure; document environment setup.

## Milestone 1 — Requirements and database design
Confirm business decisions; produce ERD, data dictionary, workflow/state diagrams, role-permission matrix and RLS plan. Review with factory stakeholders before irreversible schema choices.

## Milestone 2 — Authentication and master data
Implement auth, profiles, roles, permissions, materials, grades, suppliers, customers and locations as approved.

## Milestone 3 — Receiving and inventory
Implement receipt workflow, coil/batch creation, ledger, balances, atomic posting, idempotency and concurrency tests.

## Milestone 4 — Production and genealogy
Implement process orders/runs, inputs, outputs, handovers, batch relationships and mass-balance reporting under approved rules.

## Milestone 5 — QC and wastage
Implement QC checks, holds/disposition, wastage and scrap according to confirmed factory policy.

## Milestone 6 — Sales and dispatch
Implement orders, approvals, finished-goods allocation, dispatch verification and stock posting.

## Milestone 7 — Reporting, audit and realtime
Add operational reports, audit views and narrowly scoped realtime notifications.

## Milestone 8 — Pilot and release hardening
Test multiple concurrent users, RLS, backups/restores, device compatibility, error handling and APK distribution. Upgrade infrastructure before operational dependency requires production reliability.

## Delivery discipline
Complete, test and commit one milestone at a time. Do not build every screen before the data model and posting rules are validated.
