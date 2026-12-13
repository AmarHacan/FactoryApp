-- SAL-009 (PROP-059, DEC-081; sales-frd 2b FR-DSP-015–019, 028; docs/41): partial dispatch counts and the driver phone.
-- Owner, 12 Dec: "will the dispatch show actual quantity and loaded quantiy?"; approved 13 Dec ("PPROVE"), resumed 13 Dec
-- ("3 CONTINUE"); driver phone 13 Dec ("6 YES"). Partial dispatch itself is unchanged.
--  * "Left" and the challan balance are what the order still waits for, per size: ordered − sent − released − short
--    cancelled (SAL-010; released pipes are not sent). A size under-loaded with More trucks off has left 0 (its ready pipes
--    were released and its short cancelled); a size loaded with all its ready pipes keeps its short as left.
--  * dispatch_lines.sent_before / balance_after: written by post_dispatch after the release step, inside its transaction
--    and under the order lock, so a challan's "Order · this delivery · balance" never changes after posting (FR-DSP-018).
--    Cancel (private.del_dispatch) never touches dispatch_lines, so a later cancel leaves older challans as they were.
--  * Back-fill, once, in posting order (L-56): each posted or cancelled dispatch gets the counts it had when posted; earlier
--    dispatches not yet cancelled at that moment count as sent before.
--  * dispatches.driver_phone (FR-DSP-028): optional, digits, spaces and a leading +, 7–15 digits. write_dispatch,
--    save_dispatch and post_dispatch gain p_driver_phone text default null (old calls still resolve, L-42); dispatch_options
--    says the server takes it ('driver_phone_on', L-45) and returns the draft's phone.
--  * Reads add fields only: list_dispatch_ready (ordered, sent and waiting per order), get_dispatch (driver phone, the
--    order's sent, and per line ordered, sent before and balance).
-- Version 20261215700000 (placeholder; ACT-001 holds 20261215600000; final number from the lead at merge, L-55).
begin;

-- 1. Columns --------------------------------------------------------------------------------------------------------------
alter table public.dispatch_lines
  add column sent_before integer check (sent_before >= 0),
  add column balance_after integer check (balance_after >= 0);
alter table public.dispatches add column driver_phone text check (char_length(driver_phone) <= 20);

-- 2. Back-fill (also called by pgTAP after clearing saved counts) -----------------------------------------------------------
create function private.dispatch_counts_backfill()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_n integer;
begin
  perform private.sales_write(true);
  update public.dispatch_lines dl set sent_before = x.before, balance_after = greatest(0, x.qty - x.before - dl.pipes - x.gone)
  from (
    select me.id, l.qty_pipes as qty,
      coalesce((select sum(e.pipes) from public.dispatch_lines e join public.dispatches ed on ed.id = e.dispatch_id
        where e.line_id = me.line_id and ed.status <> 'draft' and ed.id <> d.id and (ed.posted_at, ed.code) < (d.posted_at, d.code)
          and (ed.cancelled_at is null or ed.cancelled_at > d.posted_at)), 0)::integer as before,
      -- Released and short cancelled (SAL-010) by this dispatch and the earlier ones still standing when it was posted.
      coalesce((select sum(z.released_pipes + z.short_cancelled_pipes) from public.dispatch_sizes z join public.dispatches zd on zd.id = z.dispatch_id
        where z.line_id = me.line_id and (zd.id = d.id or ((zd.posted_at, zd.code) < (d.posted_at, d.code)
          and (zd.cancelled_at is null or zd.cancelled_at > d.posted_at)))), 0)::integer as gone
    from public.dispatch_lines me join public.dispatches d on d.id = me.dispatch_id
    join public.sales_order_lines l on l.id = me.line_id
    where d.status <> 'draft' and me.sent_before is null
  ) x
  where dl.id = x.id;
  get diagnostics v_n = row_count;
  perform private.sales_write(false);
  return v_n;
end;
$$;
revoke all on function private.dispatch_counts_backfill() from public, anon, authenticated;
select private.dispatch_counts_backfill();

-- 3. Patches. Exact matches, counted; dropped afterwards (L-38, P-26). tmp_redefine also drops the old signature and grants. --
create function private.tmp_patch(p_fn regprocedure, p_old text, p_new text, p_count integer)
returns void language plpgsql set search_path=''
as $$
declare v_def text := pg_get_functiondef(p_fn); v_count integer;
begin
  select count(*) into v_count from regexp_matches(v_def, p_old, 'g');
  if v_count <> p_count then raise exception 'Patch of %: expected % of "%", found %', p_fn, p_count, p_old, v_count; end if;
  execute regexp_replace(v_def, p_old, p_new, 'g');
end;
$$;
create function private.tmp_redefine(p_fn regprocedure, p_old text[], p_new text[], p_count integer[])
returns void language plpgsql set search_path=''
as $$
declare v_def text := pg_get_functiondef(p_fn); v_name text := p_fn::text; v_count integer; i integer;
begin
  for i in 1 .. array_length(p_old, 1) loop
    select count(*) into v_count from regexp_matches(v_def, p_old[i], 'g');
    if v_count <> p_count[i] then raise exception 'Patch of %: expected % of "%", found %', v_name, p_count[i], p_old[i], v_count; end if;
    v_def := regexp_replace(v_def, p_old[i], p_new[i], 'g');
  end loop;
  execute 'drop function ' || v_name;
  execute v_def;
end;
$$;

-- write_dispatch: checks and stores the driver phone (FR-DSP-028).
select private.tmp_redefine('private.write_dispatch(uuid,uuid,date,text,text,text,text,text,jsonb)',
  array[$o$p_lines jsonb\)$o$,
    $o$v_driver text := nullif\(btrim\(coalesce\(p_driver, ''\)\), ''\);$o$,
    $o$if char_length\(v_driver\) > 40 then raise exception 'Driver needs at most 40 characters'; end if;$o$,
    $o$dispatch_date, vehicle_no, driver, front_photo, back_photo, created_by, updated_by\)$o$,
    $o$p_date, v_vehicle, v_driver, v_front, v_back, auth\.uid\(\), auth\.uid\(\)\)$o$,
    $o$driver = v_driver,$o$],
  array[$n$p_lines jsonb, p_driver_phone text DEFAULT NULL::text)$n$,
    $n$v_driver text := nullif(btrim(coalesce(p_driver, '')), '');
  v_phone text := nullif(btrim(coalesce(p_driver_phone, '')), '');$n$,
    $n$if char_length(v_driver) > 40 then raise exception 'Driver needs at most 40 characters'; end if;
  if v_phone is not null and (char_length(v_phone) > 20 or v_phone !~ '^[+]?[0-9 ]+$'
      or char_length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 7 and 15) then
    raise exception 'Enter the driver phone with 7 to 15 digits';
  end if;$n$,
    $n$dispatch_date, vehicle_no, driver, driver_phone, front_photo, back_photo, created_by, updated_by)$n$,
    $n$p_date, v_vehicle, v_driver, v_phone, v_front, v_back, auth.uid(), auth.uid())$n$,
    $n$driver = v_driver, driver_phone = v_phone,$n$],
  array[1, 1, 1, 1, 1, 1]);
revoke all on function private.write_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb, text) from public, anon, authenticated;

-- save_dispatch: passes the phone.
select private.tmp_redefine('public.save_dispatch(uuid,uuid,date,text,text,text,text,text,jsonb)',
  array[$o$p_lines jsonb\)$o$, $o$p_front, p_back, p_lines\);$o$],
  array[$n$p_lines jsonb, p_driver_phone text DEFAULT NULL::text)$n$, $n$p_front, p_back, p_lines, p_driver_phone);$n$],
  array[1, 1]);
revoke all on function public.save_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb, text) from public, anon;
grant execute on function public.save_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb, text) to authenticated;

-- post_dispatch: passes the phone, and after the release step (SAL-010) freezes each line's counts (FR-DSP-017, 018):
-- sent before = sent on the order's posted dispatches before this truck; balance = ordered − sent − released − short
-- cancelled after it.
select private.tmp_redefine('public.post_dispatch(uuid,uuid,date,text,text,text,text,text,jsonb,uuid[],boolean)',
  array[$o$p_more_trucks boolean DEFAULT NULL::boolean\)$o$, $o$p_front, p_back, p_lines\);$o$,
    $o$  select coalesce\(sum\(qty_pipes\), 0\) into v_ordered from public\.sales_order_lines where order_id = v_order\.id;$o$],
  array[$n$p_more_trucks boolean DEFAULT NULL::boolean, p_driver_phone text DEFAULT NULL::text)$n$,
    $n$p_front, p_back, p_lines, p_driver_phone);$n$,
    $n$  -- SAL-009 (FR-DSP-017, 018): the counts of this truck, frozen on its lines.
  update public.dispatch_lines dl set sent_before = l.sent_pipes - dl.pipes,
    balance_after = l.qty_pipes - l.sent_pipes - l.released_pipes - l.short_cancelled_pipes
  from public.sales_order_lines l where dl.dispatch_id = v_d.id and l.id = dl.line_id;
  select coalesce(sum(qty_pipes), 0) into v_ordered from public.sales_order_lines where order_id = v_order.id;$n$],
  array[1, 1, 1]);
revoke all on function public.post_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb, uuid[], boolean, text) from public, anon;
grant execute on function public.post_dispatch(uuid, uuid, date, text, text, text, text, text, jsonb, uuid[], boolean, text) to authenticated;

-- dispatch_options: the app shows and sends the phone only when this key is there (L-45); the draft's phone.
select private.tmp_patch('public.dispatch_options(uuid)',
  $o$'release_on_post', true,$o$, $n$'release_on_post', true, 'driver_phone_on', true,$n$, 1);
select private.tmp_patch('public.dispatch_options(uuid)',
  $o$'driver', v_draft\.driver,$o$, $n$'driver', v_draft.driver, 'driver_phone', v_draft.driver_phone,$n$, 1);

-- list_dispatch_ready (FR-DSP-015): ordered and sent over all the order's sizes; waiting = what the order still waits for
-- that no lock covers (short).
select private.tmp_patch('public.list_dispatch_ready()',
  $o$'draft_id', d\.id, 'draft_code', d\.code,$o$,
  $n$'draft_id', d.id, 'draft_code', d.code,
    'ordered_pipes', (select coalesce(sum(x.qty_pipes), 0) from public.sales_order_lines x where x.order_id = o.id),
    'sent_pipes', (select coalesce(sum(x.sent_pipes), 0) from public.sales_order_lines x where x.order_id = o.id),
    'waiting_pipes', (select coalesce(sum(greatest(0, x.qty_pipes - x.sent_pipes - x.released_pipes - x.short_cancelled_pipes
        - coalesce((select sum(r.pipes) from public.stock_reservations r where r.line_id = x.id and r.state = 'active'), 0))), 0)
      from public.sales_order_lines x where x.order_id = o.id),$n$, 1);

-- get_dispatch (FR-DSP-017, 018, 014, 028): the phone, the order's sent now (ordered is there since SAL-010), and per line the frozen counts.
select private.tmp_patch('public.get_dispatch(uuid)',
  $o$'cancel_reason', v_d\.cancel_reason,$o$,
  $n$'cancel_reason', v_d.cancel_reason, 'driver_phone', v_d.driver_phone,
    'order_sent_pipes', (select coalesce(sum(l.sent_pipes), 0) from public.sales_order_lines l where l.order_id = v_d.order_id),$n$, 1);
select private.tmp_patch('public.get_dispatch(uuid)',
  $o$'weight_kg', dl\.weight_kg\)$o$,
  $n$'weight_kg', dl.weight_kg, 'qty_pipes', l.qty_pipes, 'sent_before', dl.sent_before, 'balance_after', dl.balance_after)$n$, 1);

drop function private.tmp_patch(regprocedure, text, text, integer);
drop function private.tmp_redefine(regprocedure, text[], text[], integer[]);

commit;
