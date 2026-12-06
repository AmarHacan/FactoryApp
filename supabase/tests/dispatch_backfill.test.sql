begin;

-- 20261208300000_dispatch.sql fills pipe_bundles.pipes_left for saved bundles (DR-12). Its first apply failed on the
-- remote database, where bundles exist, because Pipe making's guard refuses a bundle change without pipe_write; CI's
-- empty database had no rows to update. This runs the same fill on a saved bundle.
select plan(4);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
values ('d8300001-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'dspfill-1@example.test', '', now(), '{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
values ('d8300001-0000-4000-8000-000000000001', 'Admin', 'Test', 'dspfill_user_1');
insert into public.app_user_roles(user_id, role_id) select 'd8300001-0000-4000-8000-000000000001', id from public.app_roles where is_admin;

-- A saved opening bundle of 50 pipes (Admin).
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd8300001-0000-4000-8000-000000000001', true);
do $$
declare v_a uuid; v_g uuid;
begin
  v_a := public.save_pipe_mold(null, 'DF-A', 25, 6096, 200, true);
  perform public.save_pipe_gauge(null, v_a, 'DF 16 G', 1.2, 1.6, null, null, null, true);
  select id into v_g from public.pipe_gauges where name = 'DF 16 G';
  perform public.open_stock_save('bundles', jsonb_build_array(jsonb_build_object('code', '', 'pipes_qty', '50', 'weight_kg', '950',
    'mold_id', v_a, 'gauge_id', v_g)), gen_random_uuid());
end;
$$;
reset role;

-- 1
select ok((select count(*) from public.pipe_bundles) > 0, 'there is a saved bundle to fill');

-- 2–4: the fill as the migration runs it.
alter table public.pipe_bundles disable trigger pipe_bundles_immutable;
select throws_ok($$ update public.pipe_bundles set pipes_left = pipes_qty $$, 'P0001',
  'Pipe making records change only through their functions', 'without pipe_write, Pipe making''s guard refuses the fill');
select private.pipe_write(true);
select lives_ok($$ update public.pipe_bundles set pipes_left = pipes_qty $$, 'with pipe_write on, the fill runs on saved bundles');
select private.pipe_write(false);
alter table public.pipe_bundles enable trigger pipe_bundles_immutable;
select is((select count(*)::int from public.pipe_bundles where pipes_left <> pipes_qty), 0, 'every bundle has all its pipes left');

select * from finish();
rollback;
