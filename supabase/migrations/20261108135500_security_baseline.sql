-- FactoryApp security baseline.
-- Restricts client execution of privileged helpers and future object grants.
-- This migration intentionally creates no business tables; domain-specific grants
-- and RLS policies are added alongside each feature migration.

begin;

-- Hosted projects may already have the FactoryApp/Supabase-managed automatic
-- RLS event trigger, while a clean local Supabase stack does not. If present,
-- preserve the trigger and remove only client RPC execution on its function.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated, service_role';
  end if;
end
$$;

-- Migrations are applied as postgres. Remove implicit client privileges from
-- objects that this role creates in the exposed public schema.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;

-- PostgreSQL grants EXECUTE on new functions to PUBLIC by default. Remove
-- that global default for postgres-created functions, then explicitly remove
-- schema-scoped client defaults as defense in depth.
alter default privileges for role postgres
  revoke execute on functions from public;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;

-- Internal schema is not exposed through the Supabase Data API.
create schema if not exists private authorization postgres;
revoke all on schema private from public, anon, authenticated, service_role;

comment on schema private is
  'FactoryApp internal schema. Not exposed through the Supabase Data API; access is granted only by reviewed migrations.';

commit;
