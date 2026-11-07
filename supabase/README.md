# Supabase database changes

All database changes must be represented by ordered SQL files in `migrations/` and applied through the Supabase CLI or the project's reviewed deployment process.

This milestone deliberately adds no database schema, role matrix, or RLS policy: those are part of the approved requirements-and-design milestone and require factory confirmation. Do not create business tables in the Supabase dashboard without an accompanying migration.

When database work is approved, initialize/link the local project with the Supabase CLI and create a timestamped migration, for example:

```sh
supabase migration new create_identity_schema
```

Keep local Supabase configuration, generated types, and database tests under this directory as they are introduced.
