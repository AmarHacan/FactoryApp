# Supabase CI/CD and migration workflow

## Source of truth

The Git repository is the source of truth for the Supabase schema. Every schema change is represented by a timestamped SQL migration under `supabase/migrations/`. App code and the migration it depends on are reviewed together.

Never edit an already-applied migration. Add a forward migration instead.

## Pull request validation

`.github/workflows/supabase-migrations.yml` starts a clean local Supabase stack, applies all migrations, runs database lint, and executes pgTAP tests under `supabase/tests/`. The validation job does not connect to or modify the hosted development project.

A new push to a pull request cancels that pull request's older validation run (`concurrency`). Runs on `main` and manual deploys are never stopped while running; one that is still queued can be replaced by a newer one of the same kind.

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

## Edge Functions and users (PROP-015)

- `supabase/functions/admin-users` (create user with roles and extra access, reset password, disable / enable) is type-checked with `deno check` in the validation job. The deploy job deploys it with `supabase functions deploy admin-users` only when **apply** is on, after the migrations.
- The function reads `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from the secrets Supabase gives every function. Nothing is added to GitHub, and the app never holds the service-role key. It runs the database checks as the signed-in caller; the service role is used only for `auth.admin`.
- Migration order: `20261129120000_app_users` (tables and functions), `20261129125000_access_catalog` (generated catalog), `20261129130000_app_users_switch` (back-fill of existing accounts, checks added to every save function), `20261129190000_users_audit_fixes` (USR-007). They apply together in one run.
- **First admin (USR-003).** The owner's named login gets the Admin role in the same run, through `supabase/scripts/first-admin.sh`:
  - Its sign-in email is the GitHub secret `FIRST_ADMIN_EMAIL` (repository or `development` environment). It is never in the repo, and GitHub masks it in the log. Set it before the apply run.
  - **Before** `db push`: `first-admin.sh check --remote` (read-only). It stops the run, before any migration, if the secret is missing, isn't an email, or no login has that email.
  - **After** `db push`: `first-admin.sh assign --remote`, one statement. It removes that login's back-filled extra access and gives it the Admin role alone, then logs `first_admin` in `app_access_log`. It changes nothing when the login already has Admin, so a re-run is safe. It still gives Admin when someone else is already an admin (for example from `pipe_admins`).
  - The validation job runs the same script against the local database on every pull request: give Admin, re-run, a missing login and a malformed email.
  - Both steps use `supabase db query --remote`. If the scoped access token above isn't allowed to run SQL, the check fails before any migration and nothing changes. The token would then need database query access.
- The app can ship before the migrations: while `my_access` is missing it keeps full work access with no admin screens.
- Changing the access catalog: edit `src/features/access/catalog.ts`, run `npm run access:sql` (writes a new migration and the snapshot), commit both. `npm test` fails until the snapshot matches.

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

After `db reset` there are no users. To sign in locally, create a user in the local Auth (Studio or the invite flow), then make it the admin with one statement (replace the id):

```sql
with u as (insert into public.app_users (user_id, first_name, last_name, username) values ('<auth user id>', 'Local', 'Admin', 'admin') returning user_id) insert into public.app_user_roles (user_id, role_id) select u.user_id, r.id from u, public.app_roles r where r.is_admin;
```

pgTAP tests create their own users inside each test and roll back, so no seed file holds user data.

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
