> **Archived 2026-11-28.** Initial scaffold notes. Current architecture: [30-system-architecture.md](../30-system-architecture.md). Do not use as a requirement source.

# Initial Application Foundation

## Core business modules

The documented ERP domains are identity and authorization, master data, receiving, inventory, production, batch genealogy, quality, wastage, sales and dispatch, reporting, and audit. The application keeps these as separate feature domains while deploying as one Expo application and one Supabase/PostgreSQL backend.

## Initial folder structure

```text
app/                         Expo Router routes only
  (auth)/                    unauthenticated routes
  (app)/                     authenticated routes
src/
  features/<domain>/         domain UI, queries, mutations and local types
  lib/                       shared integrations, including Supabase
  providers/                 app-wide React providers
supabase/
  migrations/                ordered SQL migrations
docs/                        requirements and decisions
```

Future domain folders are introduced only with their approved milestone: `master-data`, `receiving`, `inventory`, `production`, `genealogy`, `quality`, `wastage`, `sales`, `dispatch`, `reports`, and `audit`.

## Boundary responsibilities

Expo Router owns navigation. Feature modules own domain-specific screens and server interactions. TanStack Query owns server-state caching and mutation lifecycles. Supabase Auth supplies identity; PostgreSQL constraints, functions, transactions and RLS own authorization and all business-critical rules. The mobile application is not a security boundary.

## Scope

This foundation includes authentication navigation and a Supabase connection only. It includes no business tables, role interpretation, stock calculations, inventory posting, production workflows, or permission matrix.
