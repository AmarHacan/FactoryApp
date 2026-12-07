begin;

-- Daily report, small slitting (PROP-041, ANL-005; docs/42 FR-ANL-014): each small slitting row carries the parent kg,
-- the rolled coil's weight going in (small_slitting_operations.weight_in_kg), not strips + waste.
select plan(4);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_user_meta_data)
values ('d9300000-0000-4000-8000-000000000001','authenticated','authenticated','ss-report@example.test','',now(),'{}')
on conflict(id) do nothing;
insert into public.app_users(user_id, first_name, last_name, username)
values ('d9300000-0000-4000-8000-000000000001','Ss','Report','ss_report');
insert into public.app_user_roles(user_id, role_id) select 'd9300000-0000-4000-8000-000000000001', id from public.app_roles where is_admin;
select set_config('request.jwt.claim.sub','d9300000-0000-4000-8000-000000000001',true);

create temp table today_k as select (now() at time zone 'Asia/Karachi')::date as d;
create function pg_temp.child(p_code text) returns uuid language sql
as $$ select id from public.big_slitting_children where child_code = p_code $$;
create function pg_temp.run(p_code text) returns uuid language sql
as $$ select id from public.rolling_runs where child_id = pg_temp.child(p_code) $$;
grant select on today_k to authenticated;
grant execute on function pg_temp.child(text), pg_temp.run(text) to authenticated;
set local role authenticated;

-- SR-C1 is washed to 3931 kg, rolled to 3878 kg, then small slit into two widths with waste: 3850 kg, within 1% of 3878.
insert into public.receiving_drafts(id,coil_id,thickness_mm,width_mm,weight_kg,entry_date,created_by)
values('d9310000-0000-4000-8000-000000000001','SR-PARENT',2.5,1250,4000,(select d from today_k),auth.uid());
do $$
begin
  perform public.post_receiving_draft('d9310000-0000-4000-8000-000000000001');
  perform public.add_big_slitting_children((select d from today_k),'SR-SLIT',
    (select id from public.parent_coils where coil_code='SR-PARENT'),
    '[{"child_type":"coil","child_code":"SR-C1","width_mm":620,"weight_kg":3950},
      {"child_type":"waste","child_code":"SR-W1","width_mm":10,"weight_kg":50}]'::jsonb,
    null,'d9320000-0000-4000-8000-000000000001');
  perform public.start_washing(array[pg_temp.child('SR-C1')], now() - interval '4 hours','WSH-SR',null,
    'd9330000-0000-4000-8000-000000000001');
  perform public.save_washing_weights((select id from public.washing_runs where reference='WSH-SR'),
    jsonb_build_array(jsonb_build_object('child_id',pg_temp.child('SR-C1'),'out_at',now() - interval '3 hours','weight_after_kg','3931')),
    'd9340000-0000-4000-8000-000000000001');
  perform public.start_rolling(pg_temp.child('SR-C1'), now() - interval '2 hours','RW-SR',null,'d9350000-0000-4000-8000-000000000001');
  perform public.finish_rolling(pg_temp.run('SR-C1'), now() - interval '1 hour', 1.52, 620, 3878, 'd9360000-0000-4000-8000-000000000001');
  perform public.add_small_slitting_outputs((select d from today_k), null, pg_temp.child('SR-C1'),
    '[{"output_type":"strip","code":"SR-C1-1","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"SR-C1-2","width_mm":117,"weight_kg":1500,"weight_source":"typed"},
      {"output_type":"strip","code":"SR-C1-3","width_mm":97,"weight_kg":700,"weight_source":"typed"},
      {"output_type":"waste","code":"SR-C1-W","weight_kg":150}]'::jsonb, null, 'd9370000-0000-4000-8000-000000000001');
end $$;

create temp table report as select public.analytics_daily_report((select d from today_k)) as r;

select is((select jsonb_array_length(r->'small_slitting') from report), 5,
  'every strip and the waste of the day are listed, with the automatic tolerance waste (FR-SSL-009)');
select is((select count(distinct e->>'operation')::integer from report, jsonb_array_elements(r->'small_slitting') e), 1,
  'all from one small slitting');
select is((select array_agg(distinct (e->>'parent_kg')::numeric) from report, jsonb_array_elements(r->'small_slitting') e),
  array[3878::numeric], 'each row carries the parent kg: the weight after rolling going in');
select is((select (r->'small_slitting'->0->>'parent_kg')::numeric from report),
  (select weight_in_kg from public.small_slitting_operations where child_id = pg_temp.child('SR-C1')),
  'the parent kg is the operation''s recorded weight in');

select * from finish();
rollback;
