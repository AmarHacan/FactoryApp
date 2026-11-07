# FactoryApp

Android-first mobile ERP for steel/pipe manufacturing, built with Expo React Native, TypeScript and Supabase. iOS is a future target using the same codebase.

## Project documentation

**Start here:** [Documentation governance and source-of-truth rules](docs/00-documentation-governance.md)

### Product definition
- [Product Requirements Document (PRD)](docs/02-product-requirements-document.md)
- [Functional Requirements Specification (FRD)](docs/03-functional-requirements-specification.md)
- [Feature status and requirement traceability](docs/17-feature-status-and-traceability.md)
- [Decision log](docs/16-decision-log.md)
- [Open business decisions](docs/14-open-business-decisions.md)
- [Release notes](docs/18-release-notes.md)

### Architecture and domain specifications
- [Agent instructions](AGENTS.md)
- [Project overview](docs/01-project-overview.md)
- [Functional requirements](docs/02-functional-requirements.md)
- [System architecture](docs/03-system-architecture.md)
- [Database design](docs/04-database-design.md)
- [Inventory and stock ledger](docs/05-inventory-and-stock-ledger.md)
- [Production workflows](docs/06-production-workflows.md)
- [Batch genealogy](docs/07-batch-genealogy.md)
- [Quality and wastage](docs/08-quality-and-wastage.md)
- [Sales and dispatch](docs/09-sales-and-dispatch.md)
- [Roles and permissions](docs/10-roles-and-permissions.md)
- [Security and data integrity](docs/11-security-and-data-integrity.md)
- [Testing and acceptance criteria](docs/12-testing-and-acceptance-criteria.md)
- [Development roadmap](docs/13-development-roadmap.md)
- [Open business decisions](docs/14-open-business-decisions.md)
- [Database design overview](docs/04-database-design.md)
- [Detailed database schema specification](docs/16-database-schema-specification.md)
- [Security and data integrity requirements](docs/11-security-and-data-integrity.md)
- [Supabase security review](docs/17-supabase-security-review.md)
- [Deployment and environments](docs/15-deployment-and-environments.md)

## Approved technology direction
- Expo + React Native + TypeScript + Expo Router
- Supabase PostgreSQL, Auth and Row Level Security
- TanStack Query
- EAS Build
- GitHub

## Current status
Product governance, PRD, FRD, requirement IDs, feature traceability, decision log, release-note policy, domain specifications, proposed database schema and a read-only Supabase security review are maintained in this repository. The schema is not approved for migration. The existing Supabase project has not been modified. Do not implement unapproved business rules or mark a feature verified without test evidence.

## Security
Copy .env.example to your local environment configuration and fill in development project values. Never commit real credentials. Never include Supabase service-role keys or database passwords in the mobile app.
