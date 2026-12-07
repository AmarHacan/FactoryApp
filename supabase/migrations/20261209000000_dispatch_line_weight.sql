-- Dispatch weight typed per size (PROP-037, SAL-007; docs/41 FR-DSP-008, 012, 013). Owner, 7 Dec 2026: "no need to write
-- actual bundle weight. Because when loading it's uncertain which bundle is being loaded. There may add weight cell to
-- manually enter the weight."
-- - dispatch_lines.weight_kg: typed by the dispatcher; may be empty on a draft, required to post.
-- - dispatches.actual_kg is now the sum of the line weights; the p_actual_kg parameter of save_dispatch / post_dispatch is
--   kept (same signatures and grants) and ignored.
-- - expected_kg is still worked out and saved; dispatch_stock_moves.kg stays the bundle kg.
-- - Dispatches posted before this have no line weights; their actual_kg total stays as typed.

alter table public.dispatch_lines add column weight_kg numeric(18,3) check (weight_kg > 0);

create or replace function private.write_dispatch(p_dispatch_id uuid, p_order_id uuid, p_date date, p_vehicle text, p_driver text,
  p_actual_kg text, p_front text, p_back text, p_lines jsonb)
returns public.dispatches language plpgsql security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_exists boolean;
  v_order public.sales_orders%rowtype;
  v_vehicle text := nullif(btrim(coalesce(p_vehicle, '')), '');
  v_driver text := nullif(btrim(coalesce(p_driver, '')), '');
  v_front text := nullif(btrim(coalesce(p_front, '')), '');
  v_back text := nullif(btrim(coalesce(p_back, '')), '');
  v_item jsonb;
  v_line record;
  v_pipes text;
  v_seen uuid[] := '{}';
  v_no integer;
  v_kg text;
  v_total numeric(18,3);
begin
  if p_dispatch_id is null then raise exception 'Dispatch ID missing'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dispatch:' || p_dispatch_id::text, 0));
  select * into v_d from public.dispatches where id = p_dispatch_id for update;
  v_exists := found;
  if v_exists and v_d.status <> 'draft' then return v_d; end if;
  if v_exists and v_d.order_id <> p_order_id then raise exception 'This dispatch belongs to another order'; end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status not in ('approved', 'partly') then raise exception 'Order % is not ready to dispatch', v_order.code; end if;
  if p_date is not null and p_date > public.pipe_factory_date() then raise exception 'The dispatch date can''t be after today'; end if;
  if char_length(v_vehicle) > 20 then raise exception 'Vehicle no needs at most 20 characters'; end if;
  if char_length(v_driver) > 40 then raise exception 'Driver needs at most 40 characters'; end if;
  if v_front is not null and not private.dispatch_photo_ok(p_dispatch_id, 'front', v_front) then raise exception 'Take the front photo again'; end if;
  if v_back is not null and not private.dispatch_photo_ok(p_dispatch_id, 'back', v_back) then raise exception 'Take the back photo again'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'Enter the pipes to send'; end if;
  perform private.sales_write(true);
  if not v_exists then
    if exists(select 1 from public.dispatches where order_id = v_order.id and status = 'draft') then
      raise exception 'Order % already has a draft dispatch. Open it from Ready.', v_order.code;
    end if;
    v_no := private.next_document_no('DSP');
    insert into public.dispatches(id, dsp_no, code, order_id, customer_name, customer_city, customer_address, customer_phone,
      dispatch_date, vehicle_no, driver, front_photo, back_photo, created_by, updated_by)
    values (p_dispatch_id, v_no, private.doc_code('DSP', v_no), v_order.id, v_order.customer_name, v_order.customer_city,
      v_order.customer_address, v_order.customer_phone, p_date, v_vehicle, v_driver, v_front, v_back, auth.uid(), auth.uid())
    returning * into v_d;
  else
    update public.dispatches set dispatch_date = p_date, vehicle_no = v_vehicle, driver = v_driver,
      front_photo = v_front, back_photo = v_back, updated_at = now(), updated_by = auth.uid()
    where id = v_d.id returning * into v_d;
  end if;
  delete from public.dispatch_lines where dispatch_id = v_d.id;
  for v_item in select value from jsonb_array_elements(p_lines) loop
    select l.*, m.code as mold_code, g.name as gauge_name into v_line from public.sales_order_lines l
      join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
    where l.id = nullif(v_item->>'line_id', '')::uuid and l.order_id = v_order.id;
    if not found then raise exception 'A size is not on order %', v_order.code; end if;
    if v_line.id = any(v_seen) then raise exception '% · % is on two lines', v_line.mold_code, v_line.gauge_name; end if;
    v_seen := v_seen || v_line.id;
    v_pipes := v_item->>'pipes';
    if v_pipes is null or v_pipes !~ '^[0-9]{1,5}$' then
      raise exception 'Pipes must be a whole number (% · %)', v_line.mold_code, v_line.gauge_name;
    end if;
    continue when v_pipes::integer = 0;
    v_kg := nullif(btrim(coalesce(v_item->>'weight_kg', '')), '');
    if v_kg is not null and (v_kg !~ '^[0-9]{1,13}(\.[0-9]{1,3})?$' or v_kg::numeric <= 0) then
      raise exception 'The weight for % · % must be more than 0 kg, up to 3 decimals', v_line.mold_code, v_line.gauge_name;
    end if;
    if v_pipes::integer > v_line.qty_pipes - v_line.sent_pipes then
      raise exception 'Only % pipes of % · % are left to send', v_line.qty_pipes - v_line.sent_pipes, v_line.mold_code, v_line.gauge_name;
    end if;
    insert into public.dispatch_lines(dispatch_id, line_id, mold_id, gauge_id, pipes, expected_kg, weight_kg)
    values (v_d.id, v_line.id, v_line.mold_id, v_line.gauge_id, v_pipes::integer,
      round(v_pipes::integer * private.size_avg_kg(v_line.mold_id, v_line.gauge_id), 3), v_kg::numeric);
  end loop;
  -- The loaded weight is the sum of the typed line weights, once every line has one (FR-DSP-008).
  select case when count(*) > 0 and count(weight_kg) = count(*) then sum(weight_kg) end into v_total
  from public.dispatch_lines where dispatch_id = v_d.id;
  update public.dispatches set actual_kg = v_total where id = v_d.id returning * into v_d;
  perform private.sales_write(false);
  return v_d;
end;
$$;

create or replace function public.post_dispatch(p_dispatch_id uuid, p_order_id uuid, p_date date, p_vehicle text, p_driver text,
  p_actual_kg text, p_front text, p_back text, p_lines jsonb, p_take_from uuid[])
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_order public.sales_orders%rowtype;
  v_dl record;
  v_res record;
  v_donor record;
  v_bundle record;
  v_stock integer;
  v_own integer;
  v_need integer;
  v_take integer;
  v_left integer;
  v_part uuid;
  v_short public.short_orders%rowtype;
  v_mine public.short_orders%rowtype;
  v_taken jsonb := '[]'::jsonb;
  v_no integer;
  v_pipes integer := 0;
  v_size text;
begin
  if not private.require_access('dispatch.post') then perform private.raise_no_access(); end if;
  v_d := private.write_dispatch(p_dispatch_id, p_order_id, p_date, p_vehicle, p_driver, p_actual_kg, p_front, p_back, p_lines);
  if v_d.status <> 'draft' then return private.dispatch_result(v_d.id, null) || jsonb_build_object('already', true); end if;
  v_order := private.order_for_update(v_d.order_id);
  if v_d.dispatch_date is null then raise exception 'Choose the dispatch date'; end if;
  if v_d.vehicle_no is null then raise exception 'Enter the vehicle no'; end if;
  if v_d.driver is null then raise exception 'Enter the driver'; end if;
  select m.code || ' · ' || g.name into v_size from public.dispatch_lines dl join public.pipe_molds m on m.id = dl.mold_id
    join public.pipe_gauges g on g.id = dl.gauge_id where dl.dispatch_id = v_d.id and dl.weight_kg is null
  order by m.code, g.name limit 1;
  if v_size is not null then raise exception 'Enter the weight for %', v_size; end if;
  if v_d.front_photo is null or not exists(select 1 from storage.objects where bucket_id = 'dispatch-photos' and name = v_d.front_photo) then
    raise exception 'Take the photo of the front of the truck';
  end if;
  if v_d.back_photo is null or not exists(select 1 from storage.objects where bucket_id = 'dispatch-photos' and name = v_d.back_photo) then
    raise exception 'Take the photo of the back of the loaded truck';
  end if;
  if not exists(select 1 from public.dispatch_lines where dispatch_id = v_d.id) then raise exception 'Enter the pipes to send'; end if;

  for v_dl in select dl.*, m.code as mold_code, g.name as gauge_name from public.dispatch_lines dl
    join public.pipe_molds m on m.id = dl.mold_id join public.pipe_gauges g on g.id = dl.gauge_id
    where dl.dispatch_id = v_d.id order by dl.mold_id, dl.gauge_id
  loop
    perform private.lock_size(v_dl.mold_id, v_dl.gauge_id);
    v_stock := coalesce((select s.in_stock_pipes from private.size_stock() s where s.mold_id = v_dl.mold_id and s.gauge_id = v_dl.gauge_id), 0);
    if v_dl.pipes > v_stock then
      raise exception 'Only % pipes of % · % are in stock', v_stock, v_dl.mold_code, v_dl.gauge_name;
    end if;
    perform private.sales_write(true);
    -- This order's locks, oldest first.
    select coalesce(sum(pipes), 0) into v_own from public.stock_reservations where line_id = v_dl.line_id and state = 'active';
    v_left := least(v_dl.pipes, v_own);
    for v_res in select id, pipes from public.stock_reservations where line_id = v_dl.line_id and state = 'active'
      order by created_at, id for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, v_res.pipes);
      v_part := private.split_reservation(v_res.id, v_take);
      update public.stock_reservations set state = 'consumed', dispatch_id = v_d.id where id = v_part;
      v_left := v_left - v_take;
    end loop;
    -- More than this order's lock: from other orders' locks, only those the dispatcher confirmed (FR-DSP-009).
    v_need := v_dl.pipes - least(v_dl.pipes, v_own);
    if v_need > 0 then
      select * into v_mine from public.short_orders where line_id = v_dl.line_id and status <> 'closed' for update;
      if not found then raise exception 'Only % pipes of % · % are locked to this order', v_own, v_dl.mold_code, v_dl.gauge_name; end if;
      for v_donor in select * from private.size_donors(v_dl.mold_id, v_dl.gauge_id, v_order.id) loop
        exit when v_need <= 0;
        if not (v_donor.order_id = any(coalesce(p_take_from, '{}'))) then
          raise exception 'Pipes locked to % are needed. Open the dispatch again to confirm.', v_donor.code using errcode = 'DSP01';
        end if;
        v_take := least(v_need, v_donor.pipes);
        v_left := v_take;
        for v_res in select * from public.stock_reservations where order_id = v_donor.order_id and mold_id = v_dl.mold_id
          and gauge_id = v_dl.gauge_id and state = 'active' order by created_at desc, id for update
        loop
          exit when v_left <= 0;
          v_part := private.split_reservation(v_res.id, least(v_left, v_res.pipes));
          update public.stock_reservations set state = 'released', released_at = now() where id = v_part;
          -- The giving order waits again, at the front of Short orders.
          if v_res.short_order_id is not null then
            update public.short_orders set status = 'open', queued_at = private.short_front(v_dl.mold_id, v_dl.gauge_id, id)
            where id = v_res.short_order_id;
          else
            select * into v_short from public.short_orders where line_id = v_res.line_id;
            if found then
              update public.short_orders set needed_pipes = needed_pipes + least(v_left, v_res.pipes), status = 'open',
                closed_at = null, queued_at = private.short_front(v_dl.mold_id, v_dl.gauge_id, id)
              where id = v_short.id;
            else
              insert into public.short_orders(line_id, order_id, mold_id, gauge_id, needed_pipes, queued_at)
              values (v_res.line_id, v_res.order_id, v_dl.mold_id, v_dl.gauge_id, least(v_left, v_res.pipes),
                private.short_front(v_dl.mold_id, v_dl.gauge_id, null));
            end if;
          end if;
          v_left := v_left - least(v_left, v_res.pipes);
        end loop;
        insert into public.stock_reservations(line_id, order_id, mold_id, gauge_id, pipes, source, short_order_id, state, dispatch_id, created_by)
        values (v_dl.line_id, v_order.id, v_dl.mold_id, v_dl.gauge_id, v_take, 'transfer', v_mine.id, 'consumed', v_d.id, auth.uid());
        insert into public.sales_audit(order_id, action, after, by) values
          (v_donor.order_id, 'lock_given', jsonb_build_object('pipes', v_take, 'mold_code', v_dl.mold_code, 'gauge_name', v_dl.gauge_name,
            'to_order', v_order.code, 'dispatch', v_d.code), auth.uid()),
          (v_order.id, 'lock_taken', jsonb_build_object('pipes', v_take, 'mold_code', v_dl.mold_code, 'gauge_name', v_dl.gauge_name,
            'from_order', v_donor.code, 'dispatch', v_d.code), auth.uid());
        v_taken := v_taken || jsonb_build_object('order_code', v_donor.code, 'pipes', v_take, 'mold_code', v_dl.mold_code,
          'gauge_name', v_dl.gauge_name);
        v_need := v_need - v_take;
      end loop;
      if v_need > 0 then
        raise exception 'Only % pipes of % · % are locked to orders', v_dl.pipes - v_need, v_dl.mold_code, v_dl.gauge_name;
      end if;
      if v_mine.needed_pipes <= coalesce((select sum(pipes) from public.stock_reservations where short_order_id = v_mine.id
        and state <> 'released'), 0) then
        update public.short_orders set status = 'filled' where id = v_mine.id;
      end if;
    end if;
    -- Off the bundles: opening stock first, then the oldest made (FR-DSP-011); a bundle may be taken in part. Pipe making's
    -- guard lets bundles change only with pipe_write on; private.pipe_bundle_pipes_left allows pipes_left with sales_write.
    v_left := v_dl.pipes;
    perform private.pipe_write(true);
    for v_bundle in select b.id, b.pipes_left, b.per_pipe_kg from public.pipe_bundles b left join public.pipe_runs r on r.id = b.run_id
      where not b.is_deleted and b.pipes_left > 0 and coalesce(b.mold_id, r.mold_id) = v_dl.mold_id
        and coalesce(b.gauge_id, r.gauge_id) = v_dl.gauge_id
      order by b.is_opening desc, b.created_at, b.id for update of b
    loop
      exit when v_left <= 0;
      v_take := least(v_left, v_bundle.pipes_left);
      update public.pipe_bundles set pipes_left = pipes_left - v_take where id = v_bundle.id;
      insert into public.dispatch_stock_moves(dispatch_id, dispatch_line_id, bundle_id, pipes, kg)
      values (v_d.id, v_dl.id, v_bundle.id, v_take, round(v_take * v_bundle.per_pipe_kg, 3));
      v_left := v_left - v_take;
    end loop;
    perform private.pipe_write(false);
    update public.sales_order_lines set sent_pipes = sent_pipes + v_dl.pipes where id = v_dl.line_id;
    v_pipes := v_pipes + v_dl.pipes;
  end loop;

  perform private.sales_write(true);
  v_no := private.next_document_no('CHL');
  update public.dispatches set status = 'posted', challan_no = v_no, challan_code = private.doc_code('CHL', v_no),
    expected_kg = (select coalesce(sum(expected_kg), 0) from public.dispatch_lines where dispatch_id = v_d.id),
    tolerance_pct = (select tolerance_pct from public.big_slitting_settings where id), posted_at = now(), posted_by = auth.uid(),
    updated_at = now(), updated_by = auth.uid()
  where id = v_d.id returning * into v_d;
  if not exists(select 1 from public.sales_order_lines where order_id = v_order.id and sent_pipes < qty_pipes) then
    -- Fully sent: nothing is left to lock or make for it.
    update public.stock_reservations set state = 'released', released_at = now() where order_id = v_order.id and state = 'active';
    update public.short_orders set status = 'closed', closed_at = now() where order_id = v_order.id and status = 'open';
    update public.sales_orders set status = 'closed', closed_at = now(), closed_by = auth.uid(), updated_at = now(), updated_by = auth.uid() where id = v_order.id;
  else
    update public.sales_orders set status = 'partly', updated_at = now(), updated_by = auth.uid() where id = v_order.id;
  end if;
  insert into public.sales_audit(order_id, action, after, by)
  values (v_order.id, 'dispatched', jsonb_build_object('dispatch', v_d.code, 'challan', v_d.challan_code, 'pipes', v_pipes,
    'actual_kg', v_d.actual_kg), auth.uid());
  perform private.sales_write(false);
  for v_dl in select distinct mold_id, gauge_id from public.dispatch_lines where dispatch_id = v_d.id order by mold_id, gauge_id loop
    perform private.allocate_production_pipes(v_dl.mold_id, v_dl.gauge_id);
  end loop;
  return private.dispatch_result(v_d.id, v_taken);
end;
$$;

create or replace function public.dispatch_options(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_draft public.dispatches%rowtype;
begin
  if not private.require_access('dispatch.create') then perform private.raise_no_access(); end if;
  select * into v_order from public.sales_orders where id = p_order_id;
  if not found then return null; end if;
  select * into v_draft from public.dispatches where order_id = v_order.id and status = 'draft';
  return jsonb_build_object('order_id', v_order.id, 'order_code', v_order.code, 'status', v_order.status,
    'customer_name', v_order.customer_name, 'customer_city', v_order.customer_city, 'customer_address', v_order.customer_address,
    'customer_phone', v_order.customer_phone, 'today', public.pipe_factory_date(),
    'next_challan', private.doc_code('CHL', (select last_no + 1 from public.document_counters where code = 'CHL')),
    'tolerance_pct', (select tolerance_pct from public.big_slitting_settings where id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', l.id, 'mold_id', l.mold_id, 'mold_code', m.code,
        'mold_width_mm', m.width_mm, 'mold_length_mm', m.length_mm, 'gauge_id', l.gauge_id, 'gauge_name', g.name, 'qty_pipes', l.qty_pipes,
        'sent_pipes', l.sent_pipes,
        'locked_pipes', (select coalesce(sum(r.pipes), 0) from public.stock_reservations r where r.line_id = l.id and r.state = 'active'),
        'in_stock', coalesce((select s.in_stock_pipes from private.size_stock() s where s.mold_id = l.mold_id and s.gauge_id = l.gauge_id), 0),
        'avg_kg_per_pipe', private.size_avg_kg(l.mold_id, l.gauge_id),
        'donors', coalesce((select jsonb_agg(jsonb_build_object('order_id', x.order_id, 'order_code', x.code, 'pipes', x.pipes)
          order by x.newest desc, x.code desc) from private.size_donors(l.mold_id, l.gauge_id, v_order.id) x), '[]'::jsonb))
      order by l.line_no)
      from public.sales_order_lines l join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
      where l.order_id = v_order.id), '[]'::jsonb),
    'draft', case when v_draft.id is null then null else jsonb_build_object('id', v_draft.id, 'code', v_draft.code,
      'dispatch_date', v_draft.dispatch_date, 'vehicle_no', v_draft.vehicle_no, 'driver', v_draft.driver, 'actual_kg', v_draft.actual_kg,
      'front_photo', v_draft.front_photo, 'back_photo', v_draft.back_photo,
      'lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', dl.line_id, 'pipes', dl.pipes, 'weight_kg', dl.weight_kg))
        from public.dispatch_lines dl where dl.dispatch_id = v_draft.id), '[]'::jsonb)) end);
end;
$$;

create or replace function public.get_dispatch(p_dispatch_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_order public.sales_orders%rowtype;
begin
  if not private.can_any(array['dispatch.ready', 'dispatch.dispatched', 'sales_orders.list', 'approvals.approved']) then
    perform private.raise_no_access();
  end if;
  select * into v_d from public.dispatches where id = p_dispatch_id;
  if not found then return null; end if;
  select * into v_order from public.sales_orders where id = v_d.order_id;
  if not (private.can_any(array['dispatch.ready', 'dispatch.dispatched']) or private.order_visible(v_order.status)) then return null; end if;
  return jsonb_build_object('id', v_d.id, 'code', v_d.code, 'status', v_d.status, 'order_id', v_d.order_id, 'order_code', v_order.code,
    'order_status', v_order.status, 'customer_name', v_d.customer_name, 'customer_city', v_d.customer_city,
    'customer_address', v_d.customer_address, 'customer_phone', v_d.customer_phone, 'dispatch_date', v_d.dispatch_date,
    'vehicle_no', v_d.vehicle_no, 'driver', v_d.driver, 'expected_kg', v_d.expected_kg, 'actual_kg', v_d.actual_kg,
    'tolerance_pct', v_d.tolerance_pct, 'front_photo', v_d.front_photo, 'back_photo', v_d.back_photo, 'challan_code', v_d.challan_code,
    'posted_at', v_d.posted_at, 'posted_by_name', (select first_name from public.app_users where user_id = v_d.posted_by),
    'cancelled_at', v_d.cancelled_at, 'cancelled_by_name', (select first_name from public.app_users where user_id = v_d.cancelled_by),
    'cancel_reason', v_d.cancel_reason,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', dl.line_id, 'mold_code', m.code, 'mold_width_mm', m.width_mm,
        'mold_length_mm', m.length_mm, 'gauge_name', g.name, 'pipes', dl.pipes, 'expected_kg', dl.expected_kg, 'weight_kg', dl.weight_kg) order by l.line_no)
      from public.dispatch_lines dl join public.sales_order_lines l on l.id = dl.line_id join public.pipe_molds m on m.id = dl.mold_id
      join public.pipe_gauges g on g.id = dl.gauge_id where dl.dispatch_id = v_d.id), '[]'::jsonb));
end;
$$;
