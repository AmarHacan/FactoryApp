begin;

select plan(7);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.receiving_drafts'::regclass),
  'receiving drafts has row level security enabled'
);

select is(
  (select count(*)::integer from pg_policies
   where schemaname = 'public' and tablename = 'receiving_drafts'),
  4,
  'receiving drafts has four explicit owner-scoped policies'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'receiving_drafts'
      and indexname = 'receiving_drafts_coil_id_ci_uidx'
      and indexdef ilike '%lower(btrim(coil_id))%'
  ),
  'coil IDs have case-insensitive unique enforcement'
);

select ok(
  (select atttypid = 'numeric'::regtype and atttypmod = ((18 << 16) + 3 + 4)
   from pg_attribute
   where attrelid = 'public.receiving_drafts'::regclass
     and attname = 'weight_kg'
     and not attisdropped),
  'weight is stored as NUMERIC(18,3) kilograms'
);

select ok(
  (select attnotnull from pg_attribute
   where attrelid = 'public.receiving_drafts'::regclass
     and attname = 'created_by'
     and not attisdropped),
  'every draft has an authenticated owner'
);

select ok(
  has_table_privilege('authenticated', 'public.receiving_drafts', 'SELECT')
  and has_table_privilege('authenticated', 'public.receiving_drafts', 'INSERT')
  and not has_table_privilege('anon', 'public.receiving_drafts', 'SELECT'),
  'only authenticated API users receive direct table grants'
);

select ok(
  not has_schema_privilege('authenticated', 'private', 'USAGE'),
  'authenticated users cannot access internal private schema'
);

select * from finish();

rollback;
