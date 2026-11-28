# Supabase CI/CD and migration workflow

## Source of truth

The Git repository is the source of truth for the Supabase schema. Every schema change is represented by a timestamped SQL migration under `supabase/migrations/`. App code and the migration it depends on are reviewed together.

Never edit an already-applied migration. Add a forward migration instead.

## Pull request validation

`.github/workflows/supabase-migrations.yml` starts a clean local Supabase stack, applies all migrations, runs database lint, and executes pgTAP tests under `supabase/tests/`. The validation job does not connect to or modify the hosted development project.

## Development deployment

The deployment job is manual-only, runs only from `main`, and uses the protected GitHub Environment named `development`.

Configure GitHub repository settings:

- Settings → Environments → create `development`.
- Require a reviewer for deployments.
- Add environment secret `SUPABASE_ACCESS_TOKEN`.
- Add environment secret `SUPABASE_DB_PASSWORD`.
- Add environment variable `SUPABASE_PROJECT_REF` with the development project ref.

The workflow links the development project and previews pending migrations with `supabase db push --remote --dry-run`. `--remote` is required: newer Supabase CLI versions point `db push` at a local stack by default, and the first deploy attempt on 2026-11-21 failed for that reason without touching the database. It only applies them when the run is started with the **apply** input switched on (default off, added 2026-11-21). To deploy:

1. Run **Supabase migrations** (Actions → Run workflow) on `main` with apply off. Read-only steps first print local vs remote migration history (`supabase migration list --remote`) and the schema difference between the remote database and the repository's migrations (`supabase db diff --linked --schema public`). This shows any history mismatch or drift before anything is pushed.
2. Read the "Preview remote migrations" step. It lists every migration that would be applied.
3. If the list is what you expect, run the workflow again with apply on. The apply step passes `--yes`, because newer CLI versions otherwise wait for an interactive confirmation that CI can't give (seen 2026-11-21: nothing was applied). The `apply` input is that confirmation.

No production deployment is configured. The development project is the one the live app currently uses.

Repository configuration used by the deploy job: secrets `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`, and variable `SUPABASE_PROJECT_REF`. All three were set at repository level on 2026-11-20. The access token is scoped to this one project, with migrations read-write and no data, key or secret access.

## Local developer workflow

```bash
npx supabase init                 # only if supabase/config.toml is absent
npx supabase start
npx supabase migration new descriptive_change_name
# edit generated SQL
npx supabase db reset             # local database only
npx supabase db lint --fail-on error
npx supabase test db
```

## Safety

- Never run `db reset` against a hosted project.
- Never rewrite or delete an applied migration.
- Prefer additive changes (expand → deploy app → contract in a later migration).
- Destructive migrations require a verified backup/restore plan.
- Keep production in a separate Supabase project and protected GitHub Environment.
- A passing migration job does not replace RLS, authorization, concurrency, integration or recovery tests.

## Current security baseline

The first migration removes client EXECUTE on the Supabase-managed `public.rls_auto_enable()` SECURITY DEFINER event-trigger function while preserving its `ensure_rls` event trigger. It also removes implicit client grants from future `postgres`-created objects in `public` and creates a restricted `private` schema.

Business tables and their exact grants/RLS policies must be introduced with their respective feature migrations. This baseline does not make domain schema decisions.
