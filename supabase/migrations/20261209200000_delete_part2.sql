-- PROP-039 · DEL-003 · Delete from Inventory, part 2 (docs/44 FR-DEL-007–010, 013; DEC-065). Owner 7 Dec 2026: "approve
-- delete" (D8–D13); lead 7 Dec 2026: soft-deleted customers keep their name, no new unique-name rule.
--  1. The six cards join delete_record / delete_states / process_activity: molds, gauges, machines, sales_orders,
--     customers, dispatch. Each needs the card's Delete key (Admin has every key) and a reason, and writes delete_log.
--  2. D8–D10 Molds, Gauges, Machines: hard delete as before (FRD Decision 8), only when never used; the key moves from
--     Add / edit to Delete. The old settings_delete_state / settings_delete stay for older apps: Delete key, and a reason
--     (an older app sends none and is told to update).
--  3. D11 Approved order: cancelled (kept), only while nothing is dispatched; locks released, short orders closed,
--     sales_audit and delete_log; the freed pipes go to the next short orders. cancel_order takes this case too.
--  4. D12 Customer: soft delete (Decisions 6–7) when it has no order at all; the lists, the order form and edits skip it.
--  5. D13 Cancel dispatch: dispatch.delete instead of Admin only; writes delete_log.
--  6. Activity for the six cards; dispatches cancelled before this show as Changed.
begin;

-- 1. Customers: soft delete columns (Decision 6) ---------------------------------------------------------------------------
alter table public.customers
  add column is_deleted boolean not null default false,
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users(id) on delete restrict,
  add column delete_reason text,
  add column delete_log_id uuid references public.delete_log(id) on delete restrict,
  add constraint customers_deleted check (is_deleted = (deleted_at is not null) and is_deleted = (delete_log_id is not null)
    and (not is_deleted or not is_active));

-- 2. Why a record can't be deleted: the new reasons ------------------------------------------------------------------------
-- From 20261209100000_delete_from_inventory.sql; adds gauges, settings_used, has_orders, order_dispatched.
create or replace function private.del_use_text(p_use jsonb)
returns text language sql immutable set search_path=''
as $$
  select case p_use->>'reason'
    when 'opening' then format('%s was entered as opening stock. Delete it in Opening stock.', p_use->>'ref')
    when 'slit' then format('%s has been slit. Delete its slitting first in Big slitting › Inventory.', p_use->>'ref')
    when 'in_washing' then format('%s is in washing. Weigh it out, then delete that washing in Washing › Inventory.', p_use->>'ref')
    when 'washed' then format('%s has been washed. Delete that washing first in Washing › Inventory.', p_use->>'ref')
    when 'in_rolling' then format('%s is in rolling. Finish it, then delete that rolling in Cold rolling › Inventory.', p_use->>'ref')
    when 'rolled' then format('%s has been rolled. Delete that rolling first in Cold rolling › Inventory.', p_use->>'ref')
    when 'small_slit' then format('%s has been small slit. Delete that small slitting first in Small slitting › Inventory.', p_use->>'ref')
    when 'on_machine' then format('%s was loaded on %s. Take it off in Pipe making first.', p_use->>'ref', p_use->>'place')
    when 'bundles' then format('Pipes were made from %s on %s. Delete those bundles first in Pipe making › Inventory.', p_use->>'ref', p_use->>'place')
    when 'dispatched' then format('Pipes of bundle %s are on dispatch %s. Cancel that dispatch first.', p_use->>'ref', p_use->>'place')
    when 'locked' then format('%s pipes are locked to orders (%s), and they need this bundle. Cancel the order first.', p_use->>'ref', p_use->>'place')
    when 'next_process' then format('The rest of strip %s went on to the next process on %s. Delete that process''s bundles first.', p_use->>'ref', p_use->>'place')
    when 'corrected' then format('Bundle %s was corrected, so it can''t be deleted.', p_use->>'ref')
    when 'worked' then format('%s was worked on after it was entered, so it can''t be deleted.', p_use->>'ref')
    when 'gauges' then format('%s has gauges. Delete its gauges first.', p_use->>'ref')
    when 'settings_used' then format('%s is used, so it can''t be deleted. Turn Active off to hide it.', p_use->>'ref')
    when 'has_orders' then 'Has orders, so it can''t be deleted. Turn Active off to hide it.'
    when 'order_dispatched' then format('Pipes of %s have been dispatched, so it can''t be cancelled. Close it short instead.', p_use->>'ref')
    else format('%s is used by a later step.', p_use->>'ref')
  end
$$;

-- 3. D8–D10 Molds, Gauges, Machines ------------------------------------------------------------------------------------------
-- The kind's Delete key: molds.delete, gauges.delete or machines.delete (was settings_edit_key, the Add / edit key).
create function private.settings_delete_key(p_kind text)
returns text language plpgsql immutable set search_path=''
as $$
begin
  if p_kind is null or p_kind not in ('mold','gauge','machine') then raise exception 'Unknown kind'; end if;
  return p_kind || 's.delete';
end;
$$;

-- settings_use's answer as a delete reason: null, or {reason gauges | settings_used, ref label}.
create function private.del_use_settings(p_kind text, p_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select case when u.reason is null then null
    when u.reason = 'gauges' then private.del_use('gauges', private.settings_label(p_kind, p_id))
    else private.del_use('settings_used', private.settings_label(p_kind, p_id)) end
  from (select private.settings_use(p_kind, p_id) as reason) u
$$;

-- The delete itself, as settings_delete did (PROP-023): lock, re-check, audit row, hard delete; now with a reason and a
-- copy in delete_log.
create function private.del_settings(p_kind text, p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_old jsonb;
  v_label text;
  v_use jsonb;
  v_card text := p_kind || 's';
begin
  -- The lock: a process, gauge or operator can't take the item (their foreign keys need a key-share lock) until this ends.
  execute format('select to_jsonb(t) from %s t where t.id = $1 for update', private.settings_table(p_kind)) into v_old using p_id;
  if v_old is null then perform private.del_gone(); end if;
  v_label := private.settings_label(p_kind, p_id);
  v_use := private.del_use_settings(p_kind, p_id);
  if v_use is not null then perform private.del_refuse(v_use); end if;
  perform private.access_log(p_kind, p_id, 'delete', v_old || jsonb_build_object('label', v_label), null);
  perform private.pipe_write(true);
  perform set_config('factoryapp.settings_delete', 'on', true);
  begin
    execute format('delete from %s where id = $1', private.settings_table(p_kind)) using p_id;
  exception when foreign_key_violation then
    perform private.del_refuse(private.del_use('settings_used', v_label));
  end;
  perform set_config('factoryapp.settings_delete', 'off', true);
  perform private.pipe_write(false);
  return private.del_log(v_card, case p_kind when 'mold' then 'D8' when 'gauge' then 'D9' else 'D10' end, p_id, v_label,
    jsonb_build_object(private.settings_table(p_kind)::text, jsonb_build_array(v_old)), 'removed',
    jsonb_build_object('label', v_label), p_reason);
end;
$$;

-- Older apps (DEL-001): the same lists and delete, now on the Delete key; the delete needs a reason.
create or replace function public.settings_delete_state(p_kind text)
returns table (id uuid, can_delete boolean, reason text) language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access(private.settings_delete_key(p_kind)) then perform private.raise_no_access(); end if;
  return query execute format(
    'select t.id, u.reason is null, u.reason from %s t cross join lateral (select private.settings_use($1, t.id) as reason) u',
    private.settings_table(p_kind)) using p_kind;
end;
$$;

drop function public.settings_delete(text, uuid);
create function public.settings_delete(p_kind text, p_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
  if not private.require_access(private.settings_delete_key(p_kind)) then perform private.raise_no_access(); end if;
  return private.del_settings(p_kind, p_id, private.del_reason(p_reason));
end;
$$;

-- 4. D11 Approved order ------------------------------------------------------------------------------------------------------
-- Approved with nothing dispatched: no line has sent pipes (a cancelled dispatch gives its pipes back).
create function private.del_use_order(p_order public.sales_orders)
returns jsonb language sql stable security definer set search_path=''
as $$
  select case when p_order.status = 'partly'
      or exists(select 1 from public.sales_order_lines l where l.order_id = p_order.id and l.sent_pipes > 0)
    then private.del_use('order_dispatched', p_order.code) end
$$;

-- Cancel an approved order (FR-DEL-008): its locks are released, its short orders closed and it is kept as Cancelled; the
-- freed pipes go to the next short orders of their sizes (as close_order_short). A draft dispatch stays a draft and can't
-- be posted (the order is no longer approved).
create function private.del_order(p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_size record;
  v_use jsonb;
  v_removed jsonb;
  v_released integer;
  v_log jsonb;
begin
  select * into v_order from public.sales_orders where id = p_id for update;
  if not found then perform private.del_gone(); end if;
  if v_order.status not in ('approved', 'partly') then raise exception 'Only an approved order with nothing dispatched can be cancelled here'; end if;
  for v_size in select distinct mold_id, gauge_id from public.sales_order_lines where order_id = v_order.id order by mold_id, gauge_id loop
    perform private.lock_size(v_size.mold_id, v_size.gauge_id);
  end loop;
  v_use := private.del_use_order(v_order);
  if v_use is not null then perform private.del_refuse(v_use); end if;
  select coalesce(sum(pipes), 0) into v_released from public.stock_reservations where order_id = v_order.id and state = 'active';
  v_removed := jsonb_build_object(
    'sales_orders', jsonb_build_array(to_jsonb(v_order)),
    'stock_reservations', (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from public.stock_reservations r
      where r.order_id = v_order.id and r.state = 'active'),
    'short_orders', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.short_orders s
      where s.order_id = v_order.id and s.status <> 'closed'));
  perform private.sales_write(true);
  update public.stock_reservations set state = 'released', released_at = now() where order_id = v_order.id and state = 'active';
  update public.short_orders set status = 'closed', closed_at = now() where order_id = v_order.id and status <> 'closed';
  update public.sales_orders set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = p_reason,
    updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, before, after, note, by)
  values (v_order.id, 'cancelled', jsonb_build_object('status', v_order.status), jsonb_build_object('released', v_released), p_reason, auth.uid());
  perform private.sales_write(false);
  v_log := private.del_log('sales_orders', 'D11', v_order.id, v_order.code, v_removed, 'order_cancelled',
    jsonb_build_object('label', v_order.code, 'pipes', v_released), p_reason);
  for v_size in select distinct mold_id, gauge_id from public.sales_order_lines where order_id = v_order.id order by mold_id, gauge_id loop
    perform private.allocate_production_pipes(v_size.mold_id, v_size.gauge_id);
  end loop;
  return v_log;
end;
$$;

-- From 20261208200000_sales_orders.sql (FR-SAL-014); adds: an approved order is cancelled by FR-DEL-008 (sales_orders.delete
-- or Admin, a reason). Draft, sent-back and pending orders as before.
create or replace function public.cancel_order(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_reason text;
begin
  if (select status from public.sales_orders where id = p_order_id) in ('approved', 'partly') then
    if not private.require_access('sales_orders.delete') then perform private.raise_no_access(); end if;
    perform private.del_order(p_order_id, private.del_reason(p_reason));
    return (select jsonb_build_object('id', id, 'code', code) from public.sales_orders where id = p_order_id);
  end if;
  v_reason := private.check_reason(p_reason, false);
  if not private.require_access('sales_orders.edit') and not private.is_admin(auth.uid()) then perform private.raise_no_access(); end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status not in ('draft', 'sent_back', 'pending') then raise exception 'Only a draft, pending or sent-back order can be cancelled'; end if;
  if v_order.status = 'pending' and not private.is_admin(auth.uid()) then raise exception 'Only Admin can cancel a pending order'; end if;
  perform private.sales_write(true);
  update public.sales_orders set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason,
    updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, before, note, by)
  values (v_order.id, 'cancelled', jsonb_build_object('status', v_order.status), v_reason, auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

-- 5. D12 Customer ------------------------------------------------------------------------------------------------------------
create function private.del_use_customer(p_customer public.customers)
returns jsonb language sql stable security definer set search_path=''
as $$
  select case when exists(select 1 from public.sales_orders o where o.customer_id = p_customer.id)
    then private.del_use('has_orders', p_customer.name) end
$$;

-- Soft delete (Decisions 6–7): marked deleted and inactive, kept with its name and code; the code is never issued again
-- (CUST numbers only go up). Its orders' foreign key and save_order's lock wait on this row lock.
create function private.del_customer(p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_customer public.customers%rowtype;
  v_use jsonb;
  v_log jsonb;
begin
  select * into v_customer from public.customers where id = p_id and not is_deleted for update;
  if not found then perform private.del_gone(); end if;
  v_use := private.del_use_customer(v_customer);
  if v_use is not null then perform private.del_refuse(v_use); end if;
  v_log := private.del_log('customers', 'D12', v_customer.id, v_customer.code,
    jsonb_build_object('customers', jsonb_build_array(to_jsonb(v_customer))), 'removed',
    jsonb_build_object('label', v_customer.name), p_reason);
  perform private.sales_write(true);
  update public.customers set is_deleted = true, is_active = false, deleted_at = now(), deleted_by = auth.uid(), delete_reason = p_reason,
    delete_log_id = (v_log->>'id')::uuid, updated_at = now(), updated_by = auth.uid()
  where id = v_customer.id;
  insert into public.sales_settings_log(entity, entity_id, action, data, by)
  values ('customer', v_customer.id, 'updated', jsonb_build_object('deleted', true, 'reason', p_reason), auth.uid());
  perform private.sales_write(false);
  return v_log;
end;
$$;

-- From 20261208100000_sales_customers_prices.sql (FR-SAL-003); adds: deleted customers are left out.
create or replace function public.list_customers()
returns table(id uuid, code text, name text, city text, address text, phone text, is_active boolean)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('customers.list') then perform private.raise_no_access(); end if;
  return query select c.id, c.code, c.name, c.city, c.address, c.phone, c.is_active from public.customers c where not c.is_deleted
    order by c.code;
end;
$$;

-- From 20261208100000_sales_customers_prices.sql (FR-SAL-004); adds: a deleted customer can't be edited.
create or replace function public.save_customer(p_customer_id uuid, p_name text, p_city text, p_address text, p_phone text, p_is_active boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_active boolean := coalesce(p_is_active, true);
  v_id uuid := p_customer_id;
  v_code text;
  v_no integer;
  v_data jsonb;
begin
  if not private.require_access('customers.edit') then perform private.raise_no_access(); end if;
  if v_name is null then raise exception 'Enter the name'; end if;
  if char_length(v_name) > 60 then raise exception 'Name needs at most 60 characters'; end if;
  if v_city is null then raise exception 'Enter the city'; end if;
  if char_length(v_city) > 40 then raise exception 'City needs at most 40 characters'; end if;
  if v_address is not null and char_length(v_address) > 200 then raise exception 'Address needs at most 200 characters'; end if;
  if v_phone is null then raise exception 'Enter the phone number'; end if;
  if v_phone !~ '^[0-9+() -]{1,20}$' or v_phone !~ '[0-9]' then
    raise exception 'Phone number: up to 20 digits, spaces and + - ( )';
  end if;
  v_data := jsonb_build_object('name', v_name, 'city', v_city, 'address', v_address, 'phone', v_phone, 'is_active', v_active);
  perform private.sales_write(true);
  if v_id is null then
    v_no := private.next_document_no('CUST');
    v_code := 'CUST-' || case when v_no < 10000 then lpad(v_no::text, 4, '0') else v_no::text end;
    insert into public.customers(code, name, city, address, phone, is_active, created_by, updated_by)
    values (v_code, v_name, v_city, v_address, v_phone, v_active, auth.uid(), auth.uid()) returning id into v_id;
    insert into public.sales_settings_log(entity, entity_id, action, data, by)
    values ('customer', v_id, 'created', v_data || jsonb_build_object('code', v_code), auth.uid());
  else
    select code into v_code from public.customers where id = v_id and not is_deleted for update;
    if not found then raise exception 'Customer not found'; end if;
    update public.customers set name = v_name, city = v_city, address = v_address, phone = v_phone, is_active = v_active,
      updated_at = now(), updated_by = auth.uid() where id = v_id;
    insert into public.sales_settings_log(entity, entity_id, action, data, by) values ('customer', v_id, 'updated', v_data, auth.uid());
  end if;
  perform private.sales_write(false);
  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;

-- 6. D13 Cancel dispatch -------------------------------------------------------------------------------------------------------
-- From 20261208300000_dispatch.sql cancel_dispatch (FR-DSP-014): pipes back to their bundles and locked again to the order
-- (released when the order was closed short); the order returns to Approved or Partly; the challan stays void; the
-- record stays. Now also a copy in delete_log.
create function private.del_dispatch(p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_d public.dispatches%rowtype;
  v_order public.sales_orders%rowtype;
  v_size record;
  v_move record;
  v_line record;
  v_relock boolean;
  v_removed jsonb;
  v_pipes integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('dispatch:' || p_id::text, 0));
  select * into v_d from public.dispatches where id = p_id for update;
  if not found then raise exception 'Dispatch not found'; end if;
  if v_d.status <> 'posted' then raise exception 'Only a posted dispatch can be cancelled'; end if;
  v_order := private.order_for_update(v_d.order_id);
  for v_size in select distinct mold_id, gauge_id from public.dispatch_lines where dispatch_id = v_d.id order by mold_id, gauge_id loop
    perform private.lock_size(v_size.mold_id, v_size.gauge_id);
  end loop;
  v_removed := jsonb_build_object('dispatches', jsonb_build_array(to_jsonb(v_d)),
    'dispatch_lines', (select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) from public.dispatch_lines l where l.dispatch_id = v_d.id));
  select coalesce(sum(pipes), 0) into v_pipes from public.dispatch_lines where dispatch_id = v_d.id;
  v_relock := v_order.status in ('approved', 'partly', 'closed');
  perform private.sales_write(true);
  perform private.pipe_write(true);
  for v_move in select bundle_id, pipes from public.dispatch_stock_moves where dispatch_id = v_d.id order by bundle_id loop
    update public.pipe_bundles set pipes_left = pipes_left + v_move.pipes where id = v_move.bundle_id;
  end loop;
  perform private.pipe_write(false);
  if v_relock then
    update public.stock_reservations set state = 'active', dispatch_id = null where dispatch_id = v_d.id and state = 'consumed';
  else
    update public.stock_reservations set state = 'released', released_at = now() where dispatch_id = v_d.id and state = 'consumed';
  end if;
  for v_line in select line_id, pipes from public.dispatch_lines where dispatch_id = v_d.id loop
    update public.sales_order_lines set sent_pipes = sent_pipes - v_line.pipes where id = v_line.line_id;
  end loop;
  if v_relock then
    update public.sales_orders set status = case when exists(select 1 from public.sales_order_lines where order_id = v_order.id
      and sent_pipes > 0) then 'partly' else 'approved' end, closed_at = null, closed_by = null, updated_at = now(), updated_by = auth.uid()
    where id = v_order.id;
  end if;
  update public.dispatches set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = p_reason,
    updated_at = now(), updated_by = auth.uid()
  where id = v_d.id;
  insert into public.sales_audit(order_id, action, after, note, by)
  values (v_order.id, 'dispatch_cancelled', jsonb_build_object('dispatch', v_d.code, 'challan', v_d.challan_code,
    'pipes', v_pipes, 'relocked', v_relock), p_reason, auth.uid());
  perform private.sales_write(false);
  if not v_relock then
    for v_size in select distinct mold_id, gauge_id from public.dispatch_lines where dispatch_id = v_d.id order by mold_id, gauge_id loop
      perform private.allocate_production_pipes(v_size.mold_id, v_size.gauge_id);
    end loop;
  end if;
  return private.del_log('dispatch', 'D13', v_d.id, v_d.code, v_removed, 'dispatch_cancelled',
    jsonb_build_object('label', v_d.code, 'back', v_d.challan_code, 'pipes', v_pipes), p_reason);
end;
$$;

-- FR-DEL-010: dispatch.delete (Admin has it) instead of Admin only; the same reason check as before.
create or replace function public.cancel_dispatch(p_dispatch_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
  if not private.require_access('dispatch.delete') then perform private.raise_no_access(); end if;
  perform private.del_dispatch(p_dispatch_id, private.check_reason(p_reason, true));
  return private.dispatch_result(p_dispatch_id, null);
end;
$$;

-- 7. App functions -------------------------------------------------------------------------------------------------------------
-- From 20261209100000_delete_from_inventory.sql; adds the six cards of part 2.
create or replace function private.del_card(p_card text)
returns text language plpgsql immutable set search_path=''
as $$
begin
  if p_card is null or p_card not in ('receiving','big_slitting','washing','cold_rolling','small_slitting','pipe_making','opening_stock',
    'molds','gauges','machines','sales_orders','customers','dispatch') then
    raise exception using errcode = '22023', message = 'Nothing can be deleted here.';
  end if;
  return p_card;
end;
$$;

create or replace function public.delete_record(p_card text, p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_reason text;
begin
  perform private.del_card(p_card);
  if not private.require_access(private.del_key(p_card)) then perform private.raise_no_access(); end if;
  v_reason := private.del_reason(p_reason);
  return case p_card
    when 'receiving' then private.del_receiving(p_id, v_reason)
    when 'big_slitting' then private.del_big_slitting(p_id, v_reason)
    when 'washing' then private.del_washing(p_id, v_reason)
    when 'cold_rolling' then private.del_rolling(p_id, v_reason)
    when 'small_slitting' then private.del_small_slitting(p_id, v_reason)
    when 'pipe_making' then private.del_bundle(p_id, v_reason)
    when 'opening_stock' then private.del_opening(p_id, v_reason)
    when 'molds' then private.del_settings('mold', p_id, v_reason)
    when 'gauges' then private.del_settings('gauge', p_id, v_reason)
    when 'machines' then private.del_settings('machine', p_id, v_reason)
    when 'sales_orders' then private.del_order(p_id, v_reason)
    when 'customers' then private.del_customer(p_id, v_reason)
    when 'dispatch' then private.del_dispatch(p_id, v_reason)
  end;
end;
$$;

-- From 20261209100000_delete_from_inventory.sql; adds rows for the six cards: every mold, gauge or machine; every live
-- customer; approved and partly dispatched orders (pipes = locked pipes freed); posted dispatches (back = challan).
create or replace function public.delete_states(p_card text)
returns table(id uuid, can_delete boolean, reason text, ref text, place text, label text, items jsonb, kg numeric, pipes integer,
  back text)
language plpgsql stable security definer set search_path=''
as $$
#variable_conflict use_column
begin
  perform private.del_card(p_card);
  if not private.require_access(private.del_key(p_card)) then perform private.raise_no_access(); end if;
  if p_card = 'receiving' then
    return query select p.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', p.coil_code::text, null::jsonb,
      p.original_weight_kg::numeric, null::integer, null::text
    from public.parent_coils p cross join lateral (select private.del_use_receiving(p) as u) x
    where not p.is_deleted and p.status = 'available';
  elsif p_card = 'big_slitting' then
    return query select c.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', coalesce(p.coil_code, c.child_code)::text,
      (select coalesce(jsonb_agg(s.child_code order by s.child_code), '[]'::jsonb) from public.big_slitting_children s
        where s.operation_id = c.operation_id and s.child_type = 'coil' and not s.is_deleted),
      (select coalesce(sum(s.weight_kg), 0) from public.big_slitting_children s
        where s.operation_id = c.operation_id and s.child_type = 'waste' and not s.is_deleted)::numeric,
      null::integer, p.coil_code::text
    from public.big_slitting_children c
    left join public.big_slitting_operations o on o.id = c.operation_id
    left join public.parent_coils p on p.id = o.parent_coil_id
    cross join lateral (select case when c.operation_id is null then private.del_use('opening', c.child_code)
      else private.del_use_big_slitting(c.operation_id) end as u) x
    where c.child_type = 'coil' and c.status = 'available' and not c.is_deleted
      and not exists(select 1 from public.washing_run_coils w where w.child_id = c.id and not w.is_deleted);
  elsif p_card = 'washing' then
    return query select w.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', c.child_code::text, null::jsonb,
      w.weight_before_kg::numeric, null::integer, null::text
    from public.washing_run_coils w join public.big_slitting_children c on c.id = w.child_id
    cross join lateral (select private.del_use_washing(w) as u) x
    where w.out_at is not null and not w.is_deleted and not c.is_deleted
      and not exists(select 1 from public.rolling_runs r where r.child_id = w.child_id and not r.is_deleted);
  elsif p_card = 'cold_rolling' then
    return query select r.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', c.child_code::text, null::jsonb,
      r.weight_in_kg::numeric, null::integer, null::text
    from public.rolling_runs r join public.big_slitting_children c on c.id = r.child_id
    cross join lateral (select private.del_use_rolling(r) as u) x
    where r.status = 'finished' and not r.is_deleted and not c.is_deleted
      and not exists(select 1 from public.small_slitting_operations o where o.child_id = r.child_id and not o.is_deleted);
  elsif p_card = 'small_slitting' then
    return query select s.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', coalesce(c.child_code, s.code)::text,
      (select coalesce(jsonb_agg(t.code order by t.code), '[]'::jsonb) from public.small_slitting_outputs t
        where t.operation_id = s.operation_id and t.output_type = 'strip' and not t.is_deleted),
      (select coalesce(sum(t.weight_kg), 0) from public.small_slitting_outputs t
        where t.operation_id = s.operation_id and t.output_type = 'waste' and not t.is_deleted)::numeric,
      null::integer, c.child_code::text
    from public.small_slitting_outputs s
    left join public.small_slitting_operations o on o.id = s.operation_id
    left join public.big_slitting_children c on c.id = o.child_id
    cross join lateral (select case when s.operation_id is null then private.del_use('opening', s.code)
      else private.del_use_small_slitting(s.operation_id) end as u) x
    where s.output_type = 'strip' and s.status = 'available' and not s.is_deleted;
  elsif p_card = 'pipe_making' then
    return query select b.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', b.bundle_code::text, null::jsonb,
      b.weight_kg::numeric, b.pipes_qty::integer,
      case when r.status = 'in_process' then 'strips'
        when r.status = 'finished' and not exists(select 1 from public.pipe_bundles o where o.run_id = r.id and o.id <> b.id and not o.is_deleted)
          then 'ready_strips'
        when r.status = 'finished' then 'waste' end::text
    from public.pipe_bundles b left join public.pipe_runs r on r.id = b.run_id
    cross join lateral (select private.del_use_bundle(b) as u) x
    where not b.is_deleted and b.pipes_left > 0;
  elsif p_card = 'opening_stock' then
    return query select i.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', i.code::text, null::jsonb,
      i.weight_kg::numeric, null::integer, i.stage::text
    from public.opening_stock_items i cross join lateral (select private.del_use_opening(i) as u) x
    where i.deleted_at is null;
  elsif p_card in ('molds', 'gauges', 'machines') then
    return query execute format(
      'select t.id, x.u is null, x.u->>''reason'', x.u->>''ref'', x.u->>''place'', private.settings_label($1, t.id), null::jsonb,
        null::numeric, null::integer, null::text
      from %s t cross join lateral (select private.del_use_settings($1, t.id) as u) x',
      private.settings_table(rtrim(p_card, 's'))) using rtrim(p_card, 's');
  elsif p_card = 'customers' then
    return query select c.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', c.name::text, null::jsonb,
      null::numeric, null::integer, c.code::text
    from public.customers c cross join lateral (select private.del_use_customer(c) as u) x
    where not c.is_deleted;
  elsif p_card = 'sales_orders' then
    return query select o.id, x.u is null, x.u->>'reason', x.u->>'ref', x.u->>'place', o.code::text, null::jsonb, null::numeric,
      (select coalesce(sum(r.pipes), 0) from public.stock_reservations r where r.order_id = o.id and r.state = 'active')::integer,
      null::text
    from public.sales_orders o cross join lateral (select private.del_use_order(o) as u) x
    where o.status in ('approved', 'partly');
  else
    return query select d.id, true, null::text, null::text, null::text, d.code::text, null::jsonb, null::numeric,
      (select coalesce(sum(l.pipes), 0) from public.dispatch_lines l where l.dispatch_id = d.id)::integer, d.challan_code::text
    from public.dispatches d where d.status = 'posted';
  end if;
end;
$$;

-- From 20261209100000_delete_from_inventory.sql (FR-DEL-013); adds: dispatches cancelled before PROP-039 (no delete_log row)
-- show for Dispatch as Changed.
create or replace function public.process_activity(p_card text)
returns table(id uuid, happened_at timestamptz, kind text, action text, code text, by_name text, reason text, effect text, summary jsonb,
  removed jsonb)
language plpgsql stable security definer set search_path=''
as $$
#variable_conflict use_column
begin
  if p_card is null or not private.card_can_view(p_card) then perform private.raise_no_access(); end if;
  return query
  select * from (
    select l.id, l.created_at, 'deleted'::text, 'deleted'::text, l.record_code, private.analytics_name(l.created_by), l.reason, l.effect,
      l.summary, l.removed
    from public.delete_log l where l.card = p_card
    union all
    select c.id, c.corrected_at, 'changed'::text, 'corrected'::text, b.bundle_code, private.analytics_name(c.corrected_by), c.reason,
      c.booked_to, jsonb_build_object('old_pipes', c.old_pipes_qty, 'new_pipes', c.new_pipes_qty, 'old_kg', c.old_weight_kg,
        'new_kg', c.new_weight_kg), null::jsonb
    from public.pipe_bundle_corrections c join public.pipe_bundles b on b.id = c.bundle_id
    where p_card = 'pipe_making'
    union all
    select r.id, r.cancelled_at, 'changed'::text, 'cancelled'::text, m.name, private.analytics_name(r.cancelled_by), null::text,
      null::text, jsonb_build_object('machine', m.name, 'size', concat_ws(' ', r.mold_code, r.gauge_name)), null::jsonb
    from public.pipe_runs r join public.pipe_machines m on m.id = r.machine_id
    where p_card = 'pipe_making' and r.status = 'cancelled'
    union all
    select d.id, d.cancelled_at, 'changed'::text, 'dispatch_cancelled'::text, d.code, private.analytics_name(d.cancelled_by), d.cancel_reason,
      null::text, jsonb_build_object('back', d.challan_code), null::jsonb
    from public.dispatches d
    where p_card = 'dispatch' and d.status = 'cancelled'
      and not exists(select 1 from public.delete_log l where l.card = 'dispatch' and l.record_id = d.id)
  ) a order by 2 desc, 1 limit 300;
end;
$$;

revoke all on function private.settings_delete_key(text), private.del_use_settings(text, uuid), private.del_settings(text, uuid, text),
  private.del_use_order(public.sales_orders), private.del_order(uuid, text), private.del_use_customer(public.customers),
  private.del_customer(uuid, text), private.del_dispatch(uuid, text)
  from public, anon, authenticated;
revoke all on function public.settings_delete(text, uuid, text) from public, anon;
grant execute on function public.settings_delete(text, uuid, text) to authenticated;

commit;
