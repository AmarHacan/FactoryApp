-- FactoryApp security baseline.
-- Restricts client execution of privileged helpers and future object grants.
-- This migration intentionally creates no business tables; domain-specific grants
-- and RLS policies are added alongside each feature migration.

begin;

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated, service_role';
  end if;
end
$$;

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;

create schema if not exists private authorization postgres;
revoke all on schema private from public, anon, authenticated, service_role;

comment on schema private is
  'FactoryApp internal schema. Not exposed through the Supabase Data API; access is granted only by reviewed migrations.';

commit;
