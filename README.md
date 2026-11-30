# FactoryApp

Android-first mobile ERP for steel/pipe manufacturing, built with Expo React Native, TypeScript and Supabase. iOS is a future target using the same codebase.

## Project documentation

**Start here:** [Documentation governance](docs/00-documentation-governance.md) — §2a lists the one home for each kind of fact. Task status and next tasks are tracked outside the repo in `WorkLog/global-task.xml`.

### Product definition

- [Product Requirements Document (PRD)](docs/02-product-requirements-document.md)
- [Functional Requirements Specification (FRD)](docs/03-functional-requirements-specification.md) — index for stages 25–29 and 35
- [Requirement traceability](docs/17-feature-status-and-traceability.md) — requirement → code → test
- [Decision log](docs/16-decision-log.md) — decisions and owner wording
- [Open business decisions](docs/14-open-business-decisions.md)
- [Release notes](docs/18-release-notes.md)

### Architecture and domain specifications

- [Agent instructions](AGENTS.md)
- [Project overview](docs/01-project-overview.md)
- [System architecture](docs/30-system-architecture.md)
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
- [Deployment and environments](docs/15-deployment-and-environments.md)
- [Coil-to-pipe production workflow](docs/19-coil-to-pipe-production-workflow.md)
- [Parent–child coil ledger (current schema)](docs/23-parent-child-coil-ledger.md)
- [Expo OTA release](docs/24-expo-ota-release.md)
- [Android preview build guide](docs/31-android-preview-builds.md)
- [Supabase migrations CI/CD](docs/32-supabase-cicd.md)
- [UI design system](docs/33-ui-design-system.md)
- [Supabase invitation deep link](docs/34-supabase-invitation-deep-link.md)
- [Raw coil receiving redesign](docs/25-raw-coil-receiving-redesign.md)
- [Big Slitting redesign](docs/26-big-slitting-redesign.md)
- [Acid pickling / washing](docs/27-acid-pickling-washing.md)
- [Cold rolling](docs/28-cold-rolling.md)
- [Small slitting](docs/29-small-slitting.md)
- [Pipe making](docs/35-pipe-making.md)
- [Molds](docs/36-molds.md)
- [Gauges](docs/37-gauges.md)
- [Manage machines](docs/38-manage-machines.md)
- [Opening stock](docs/39-opening-stock.md)
- [Archive](docs/archive/) — superseded documents, history only

## Current status

Receiving, Big Slitting, Acid pickling/washing, Cold rolling and Small slitting are built on the parent/child coil ledger in Supabase. Pipe making, roles, QC and sales are not built. Live task status: `WorkLog/global-task.xml`.

## Setup

1. Install Node.js 22.14 LTS or later and npm.
2. Install dependencies:

   ```sh
   npm install
   ```

3. Copy `.env.example` to `.env`, then set development-project values for `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Do not use a service-role key.
4. Configure the development Supabase project's approved Auth provider and create a controlled test user. The client does not expose self-registration.
5. Start the development server:

   ```sh
   npm start
   ```

## Android device development

1. Install Expo Go on the Android device.
2. Place the device and development machine on the same network.
3. Run `npm start`, then scan the QR code in Expo Go. Use `npx expo start --tunnel` when local network discovery is unavailable.
4. Use `npm run android` to open an emulator or attached Android device.

## Automated Android preview APK

GitHub Actions runs lint, type checks, tests, and an Android debug APK build for pull requests to `main` and pushes to `main`. Download the APK from the successful workflow run's Artifacts section. See [Android preview builds](docs/31-android-preview-builds.md) for setup and limitations.

For working Supabase authentication in the APK, configure the two repository Actions secrets documented there. Without them, the workflow uses placeholders and produces a UI/build smoke APK only.

## Quality commands

```sh
npm run lint
npm run typecheck
npm test
```

## Security

Copy `.env.example` to your local environment configuration and fill in development values. Never commit real credentials. Never include Supabase service-role keys, database passwords, signing keys, or production data in the mobile app or repository.
