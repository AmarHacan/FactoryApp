# Supabase CI/CD and migration workflow

## Source of truth

The Git repository is the source of truth for the Supabase schema. Every schema change must be represented by a new, timestamped SQL migration under `supabase/migrations/`. Do not make untracked dashboard-only schema changes.

Application code and the migration it depends on should be reviewed in the same pull request. Never edit an already-applied migration; add a forward migration instead.

## Pull request validation

`.github/workflows/supabase-migrations.yml` validates database changes against a clean local Supabase stack:

1. Starts the local Supabase services.
2. Applies all checked-in migrations using `supabase db reset`.
3. Runs `supabase db lint`.
4. Runs SQL tests under `supabase/tests/` with `supabase test db`.

This job does not connect to or modify the hosted development project.

## Development deployment

The deployment job is manual-only (`workflow_dispatch`) and runs only from `main`. It uses the GitHub Environment named `development`.

Configure the following in GitHub repository settings:

- Settings → Environments → create `development`.
- Enable required reviewers / deployment protection for that environment where available.
- Add environment secret `SUPABASE_ACCESS_TOKEN` (Supabase personal access token).
- Add environment secret `SUPABASE_DB_PASSWORD` (database password for the development project).
- Add environment variable `SUPABASE_PROJECT_REF` with the development project ref.

The workflow links the project, runs `supabase db push --dry-run`, then applies pending migrations. The environment approval is the human gate before secrets become available to the deployment job. Do not place service-role keys or database passwords in Expo variables or the mobile app.

## Local developer workflow

```bash
npx supabase init                 # only if supabase/config.toml is not present
npx supabase start
npx supabase migration new descriptive_change_name
# edit the generated SQL file
npx supabase db reset             # rebuild local database from all migrations
npx supabase db lint --local --fail-on error
npx supabase test db
```

For the hosted development project, use the protected GitHub Actions deployment rather than running `db push` from an unreviewed local working tree.

## Safety and recovery

- Do not use `db reset` against hosted projects.
- Never rewrite or delete an applied migration.
- Prefer additive, backward-compatible migrations (expand → deploy app → contract in a later migration).
- For destructive changes, require a separately reviewed migration and a verified backup/restore plan.
- Keep production in a separate Supabase project and a separate protected GitHub Environment. Do not point the development workflow at production.
- A successful migration job does not replace RLS tests, security-advisor review, app integration tests or backup verification.

## Current approval boundary

This workflow scaffolding does not apply any migration to the hosted Supabase project. Remote deployment requires a deliberate manual workflow dispatch and approval through the GitHub `development` Environment. FactoryApp schema and security migrations still require product-owner review before the first deployment.
