begin;

select plan(4);

select ok(
  not has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE'),
  'anon cannot execute the SECURITY DEFINER RLS event-trigger function'
);

select ok(
  not has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE'),
  'authenticated cannot execute the SECURITY DEFINER RLS event-trigger function'
);

select is(
  (select count(*)::integer from pg_event_trigger where evtname = 'ensure_rls' and evtenabled = 'O'),
  1,
  'the automatic RLS event trigger remains enabled'
);

select ok(
  has_schema_privilege('postgres', 'private', 'USAGE')
  and not has_schema_privilege('anon', 'private', 'USAGE')
  and not has_schema_privilege('authenticated', 'private', 'USAGE')
  and not has_schema_privilege('service_role', 'private', 'USAGE'),
  'private schema is restricted to the database owner by default'
);

select * from finish();

rollback;
