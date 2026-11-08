begin;

select plan(4);

select ok(
  to_regprocedure('public.rls_auto_enable()') is null
  or (
    not has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE')
    and not has_function_privilege('service_role', 'public.rls_auto_enable()', 'EXECUTE')
  ),
  'client roles cannot execute the privileged RLS helper when it exists'
);

select ok(
  not exists (
    select 1
    from pg_event_trigger
    where evtname = 'ensure_rls'
      and evtenabled <> 'O'
  ),
  'the automatic RLS event trigger is not disabled when installed'
);

select ok(
  has_schema_privilege('postgres', 'private', 'USAGE')
  and not has_schema_privilege('anon', 'private', 'USAGE')
  and not has_schema_privilege('authenticated', 'private', 'USAGE')
  and not has_schema_privilege('service_role', 'private', 'USAGE'),
  'private schema is restricted to the database owner by default'
);

select ok(
  not has_table_privilege('anon', 'public', 'SELECT')
  or not has_table_privilege('authenticated', 'public', 'SELECT'),
  'client roles do not receive broad default table access through this baseline'
);

select * from finish();

rollback;
