# FactoryApp

Android-first mobile ERP for steel/pipe manufacturing, built with Expo React Native, TypeScript and Supabase. iOS is a future target using the same codebase.

## Project documentation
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
- [Deployment and environments](docs/15-deployment-and-environments.md)

## Approved technology direction
- Expo + React Native + TypeScript + Expo Router
- Supabase PostgreSQL, Auth and Row Level Security
- TanStack Query
- EAS Build
- GitHub

## Current status
Documentation and development guardrails have been added. Application implementation has not yet been started. Review the open business decisions and validate the proposed data model with factory stakeholders before implementing production-critical workflows.

## Security
Copy .env.example to your local environment configuration and fill in development project values. Never commit real credentials. Never include Supabase service-role keys or database passwords in the mobile app.
