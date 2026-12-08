-- PROP-042 · SAL-008 · Order price % per pipe size (docs/41 FR-SAL-032; DEC-068). Owner 7 Dec 2026: "approve" (sales flow rev 17,
-- Decision 17). Lead 7 Dec 2026 (DEC-068): on a 'line' order sales_orders.price_pct is null; the overall % is worked out when
-- read (total ÷ base total − 1, one decimal, before tax) and never stored; existing lines take their order's %.
--  1. sales_order_lines.price_pct (−20 … 15) and sales_orders.price_mode ('order' | 'line', default 'order'); back-fill.
--  2. private.price_order prices each line at its own %: one % for the order (as before) or p_line_pcts, one per size.
--  3. submit_order and ceo_edit_order take p_line_pcts ([{mold_id, gauge_id, pct}]; optional, so older apps still work).
--     Sizes, not line ids: a CEO edit rewrites the lines. The audit snapshot keeps the mode and each line's %.
--  4. list_sales_orders and get_sales_order return price_mode, each line's % and the overall %; sales_order_options says
--     per-size pricing is there (the app shows the Per size chip only then).
-- Money and % still never leave Sales (FR-SAL-024).
begin;

-- 1. Columns and back-fill -------------------------------------------------------------------------------------------------
alter table public.sales_order_lines add column price_pct integer check (price_pct between -20 and 15);
alter table public.sales_orders add column price_mode text not null default 'order' check (price_mode in ('order', 'line'));

-- Every priced line has its %: the order's one % (the only kind until now). The lines' guard needs the write flag; it is the
-- only trigger on the table.
select private.sales_write(true);
update public.sales_order_lines l set price_pct = o.price_pct
from public.sales_orders o where o.id = l.order_id and o.price_pct is not null and l.price_pct is null;
select private.sales_write(false);

alter table public.sales_order_lines add constraint sales_order_lines_pct_priced check (rate_per_length is null or price_pct is not null);
-- A submitted order carries one % ('order') or a % per line ('line', order % null).
alter table public.sales_orders drop constraint sales_orders_priced;
alter table public.sales_orders add constraint sales_orders_priced check (status in ('draft','cancelled')
  or ((price_pct is not null or price_mode = 'line') and subtotal is not null and tax_amount is not null and total is not null
    and submitted_at is not null));
alter table public.sales_orders add constraint sales_orders_price_mode check (price_mode = 'order' or price_pct is null);

-- 2. Pricing -----------------------------------------------------------------------------------------------------------------
-- The overall % of an order: subtotal ÷ base total − 1, one decimal (before tax); null until priced.
create function private.order_overall_pct(p_order_id uuid)
returns numeric language sql stable security definer set search_path=''
as $$
  select round((o.subtotal / nullif(sum(l.base_rate_per_length * l.qty_pipes), 0) - 1) * 100, 1)
  from public.sales_orders o join public.sales_order_lines l on l.order_id = o.id
  where o.id = p_order_id and o.subtotal is not null
  group by o.id, o.subtotal
$$;

-- From 20261208200000_sales_orders.sql; adds each line's % and the mode.
create or replace function private.order_snapshot(p_order_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('price_pct', o.price_pct, 'price_mode', o.price_mode, 'with_tax', o.with_tax, 'total', o.total,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('mold_code', m.code, 'gauge_name', g.name, 'pipes', l.qty_pipes,
      'price_pct', l.price_pct) order by l.line_no)
      from public.sales_order_lines l join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
      where l.order_id = o.id), '[]'::jsonb))
  from public.sales_orders o where o.id = p_order_id
$$;

-- From 20261208200000_sales_orders.sql (FR-SAL-013); adds a % per line (FR-SAL-032). p_line_pcts null: p_pct for every line
-- (mode 'order'); otherwise [{mold_id, gauge_id, pct}] with one whole % from −20 to +15 for every line (mode 'line', order %
-- null). Rate per length = base × (100 + line %) / 100 in whole rupees; tax, total kg and average Rs/kg as before.
drop function private.price_order(uuid, integer);
create function private.price_order(p_order_id uuid, p_pct integer, p_line_pcts jsonb default null)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_line record;
  v_base numeric;
  v_pct integer;
  v_raw text;
  v_mode text := case when p_line_pcts is null then 'order' else 'line' end;
  v_with_tax boolean;
  v_tax numeric;
  v_sub numeric;
  v_kg numeric;
  v_kg_amount numeric;
begin
  if v_mode = 'order' then
    if p_pct is null then raise exception 'Enter the %%'; end if;
    if p_pct < -20 or p_pct > 15 then raise exception 'Use −20%% to +15%%.'; end if;
  elsif jsonb_typeof(p_line_pcts) <> 'array' then
    raise exception 'Enter the %% for every size';
  end if;
  perform private.sales_write(true);
  for v_line in select l.id, l.mold_id, l.gauge_id, l.qty_pipes, m.code, g.name from public.sales_order_lines l
    join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id where l.order_id = p_order_id
    order by l.line_no
  loop
    if v_mode = 'order' then
      v_pct := p_pct;
    else
      select e->>'pct' into v_raw from jsonb_array_elements(p_line_pcts) e
      where e->>'mold_id' = v_line.mold_id::text and e->>'gauge_id' = v_line.gauge_id::text limit 1;
      if v_raw is null or v_raw !~ '^-?[0-9]{1,3}$' then raise exception 'Enter the %% for % · %', v_line.code, v_line.name; end if;
      v_pct := v_raw::integer;
      if v_pct < -20 or v_pct > 15 then raise exception 'Use −20%% to +15%%. (% · %)', v_line.code, v_line.name; end if;
    end if;
    v_base := private.price_today(v_line.mold_id, v_line.gauge_id);
    if v_base is null then raise exception '% · % has no price. Ask Admin to add one.', v_line.code, v_line.name; end if;
    update public.sales_order_lines set price_pct = v_pct, base_rate_per_length = v_base,
      rate_per_length = round(v_base * (100 + v_pct) / 100, 0),
      amount = round(v_base * (100 + v_pct) / 100, 0) * qty_pipes,
      weight_kg = round(qty_pipes * private.size_avg_kg(mold_id, gauge_id), 3)
    where id = v_line.id;
  end loop;
  select with_tax into v_with_tax from public.sales_orders where id = p_order_id;
  v_tax := case when v_with_tax then (select tax_rate_pct from public.sales_settings where id) end;
  select sum(amount), sum(weight_kg), sum(amount) filter (where weight_kg is not null)
  into v_sub, v_kg, v_kg_amount from public.sales_order_lines where order_id = p_order_id;
  update public.sales_orders set price_pct = case when v_mode = 'order' then p_pct end, price_mode = v_mode, tax_rate_pct = v_tax,
    subtotal = v_sub, tax_amount = coalesce(round(v_sub * v_tax / 100, 2), 0), total = v_sub + coalesce(round(v_sub * v_tax / 100, 2), 0),
    total_kg = v_kg, avg_rate_per_kg = round(v_kg_amount / nullif(v_kg, 0), 2),
    kg_unknown_lines = (select count(*) from public.sales_order_lines where order_id = p_order_id and weight_kg is null)
  where id = p_order_id;
  perform private.sales_write(false);
end;
$$;

-- 3. Submit and CEO edit -------------------------------------------------------------------------------------------------------
-- From 20261208200000_sales_orders.sql (FR-SAL-013); adds p_line_pcts (FR-SAL-032).
drop function public.submit_order(uuid, integer);
create function public.submit_order(p_order_id uuid, p_pct integer, p_line_pcts jsonb default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_order public.sales_orders%rowtype;
begin
  if not private.require_access('sales_orders.submit') then perform private.raise_no_access(); end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status not in ('draft', 'sent_back') then raise exception 'Only a draft or sent-back order can be submitted'; end if;
  perform private.price_order(v_order.id, p_pct, p_line_pcts);
  perform private.sales_write(true);
  update public.sales_orders set status = 'pending', submitted_at = now(), submitted_by = auth.uid(), decision_reason = null,
    updated_at = now(), updated_by = auth.uid()
  where id = v_order.id;
  insert into public.sales_audit(order_id, action, after, by) values (v_order.id, 'submitted', private.order_snapshot(v_order.id), auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

-- From 20261208200000_sales_orders.sql (FR-SAL-017); adds p_line_pcts (FR-SAL-032). The history keeps before → after of each
-- line's %.
drop function public.ceo_edit_order(uuid, jsonb, integer, boolean);
create function public.ceo_edit_order(p_order_id uuid, p_lines jsonb, p_pct integer, p_with_tax boolean, p_line_pcts jsonb default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.sales_orders%rowtype;
  v_before jsonb;
begin
  if not private.require_access('approvals.decide') then perform private.raise_no_access(); end if;
  v_order := private.order_for_update(p_order_id);
  if v_order.status <> 'pending' then raise exception 'Only a pending order can be edited here'; end if;
  v_before := private.order_snapshot(v_order.id);
  perform private.write_order_lines(v_order.id, p_lines);
  perform private.sales_write(true);
  update public.sales_orders set with_tax = coalesce(p_with_tax, false), updated_at = now(), updated_by = auth.uid() where id = v_order.id;
  perform private.price_order(v_order.id, p_pct, p_line_pcts);
  perform private.sales_write(true);
  insert into public.sales_audit(order_id, action, before, after, by)
  values (v_order.id, 'ceo_edit', v_before, private.order_snapshot(v_order.id), auth.uid());
  perform private.sales_write(false);
  return jsonb_build_object('id', v_order.id, 'code', v_order.code);
end;
$$;

-- 4. Reads -------------------------------------------------------------------------------------------------------------------
-- From 20261208200000_sales_orders.sql (FR-SAL-012); adds 'per_size': the app offers the Per size chip only when it is true.
create or replace function public.sales_order_options()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.can_any(array['sales_orders.edit', 'approvals.decide']) then perform private.raise_no_access(); end if;
  return jsonb_build_object(
    'per_size', true,
    'tax_rate_pct', (select tax_rate_pct from public.sales_settings where id),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'city', c.city, 'phone', c.phone)
      order by c.name) from public.customers c where c.is_active), '[]'::jsonb),
    'sizes', coalesce((select jsonb_agg(jsonb_build_object('mold_id', m.id, 'mold_code', m.code, 'mold_width_mm', m.width_mm,
      'mold_length_mm', m.length_mm, 'gauge_id', g.id, 'gauge_name', g.name, 'in_stock', coalesce(s.in_stock_pipes, 0),
      'locked', coalesce(l.locked_pipes, 0), 'free', greatest(0, coalesce(s.in_stock_pipes, 0) - coalesce(l.locked_pipes, 0)),
      'avg_kg_per_pipe', s.avg_kg_per_pipe, 'base_rate_per_length', private.price_today(m.id, g.id),
      'active', m.is_active and g.is_active) order by m.code, g.thickness_from_mm, g.name)
      from public.pipe_gauges g join public.pipe_molds m on m.id = g.mold_id
      left join private.size_stock() s on s.mold_id = m.id and s.gauge_id = g.id
      left join private.size_locked() l on l.mold_id = m.id and l.gauge_id = g.id
      where coalesce(s.in_stock_pipes, 0) > 0
        or (m.is_active and g.is_active and private.price_today(m.id, g.id) is not null)), '[]'::jsonb));
end;
$$;

-- From 20261208300000_dispatch.sql; adds price_mode and overall_pct (last columns, so the older app's columns stay).
drop function public.list_sales_orders();
create function public.list_sales_orders()
returns table(id uuid, code text, status text, customer_name text, customer_city text, salesperson_name text, mine boolean,
  required_on date, reference text, price_pct integer, with_tax boolean, total numeric, total_kg numeric, kg_unknown_lines integer,
  avg_rate_per_kg numeric, sizes integer, pipes integer, short_sizes integer, locked_pipes integer, sent_pipes integer,
  lock_since timestamptz, decision_reason text, submitted_at timestamptz, approved_at timestamptz, created_at timestamptz,
  updated_at timestamptz, price_mode text, overall_pct numeric)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.can_any(array['sales_orders.list', 'approvals.pending', 'approvals.approved']) then perform private.raise_no_access(); end if;
  return query
  with stock as (select * from private.size_stock()),
  held as (select * from private.size_locked()),
  lines as (
    select l.order_id, count(*)::integer as sizes, sum(l.qty_pipes)::integer as pipes, sum(l.sent_pipes)::integer as sent,
      sum(l.qty_pipes * a.avg_kg_per_pipe) as live_kg, count(*) filter (where a.avg_kg_per_pipe is null)::integer as live_unknown,
      count(*) filter (where l.qty_pipes > greatest(0, coalesce(a.in_stock_pipes, 0) - coalesce(h.locked_pipes, 0)))::integer as not_free,
      count(*) filter (where exists(select 1 from public.short_orders so where so.line_id = l.id and so.status = 'open'))::integer as short_open,
      sum(l.base_rate_per_length * l.qty_pipes) as base_total
    from public.sales_order_lines l left join stock a on a.mold_id = l.mold_id and a.gauge_id = l.gauge_id
    left join held h on h.mold_id = l.mold_id and h.gauge_id = l.gauge_id
    group by l.order_id),
  locks as (
    select r.order_id, sum(r.pipes)::integer as locked, min(r.created_at) as since from public.stock_reservations r
    where r.state = 'active' group by r.order_id)
  select o.id, o.code, o.status, o.customer_name, o.customer_city, u.first_name, o.salesperson_id = auth.uid(), o.required_on, o.reference,
    o.price_pct, o.with_tax, o.total, case when o.submitted_at is null then round(li.live_kg, 3) else o.total_kg end,
    case when o.submitted_at is null then coalesce(li.live_unknown, 0) else o.kg_unknown_lines end, o.avg_rate_per_kg,
    coalesce(li.sizes, 0), coalesce(li.pipes, 0),
    case when o.status in ('approved', 'partly') then coalesce(li.short_open, 0)
      when o.status in ('draft', 'pending', 'sent_back') then coalesce(li.not_free, 0) else 0 end,
    coalesce(k.locked, 0), coalesce(li.sent, 0), k.since, o.decision_reason, o.submitted_at, o.approved_at, o.created_at, o.updated_at,
    o.price_mode, case when o.subtotal is not null then round((o.subtotal / nullif(li.base_total, 0) - 1) * 100, 1) end
  from public.sales_orders o left join lines li on li.order_id = o.id left join locks k on k.order_id = o.id
  left join public.app_users u on u.user_id = o.salesperson_id
  where private.order_visible(o.status)
  order by o.created_at desc;
end;
$$;

-- From 20261208200000_sales_orders.sql; adds overall_pct and each line's price_pct (price_mode comes with the order row).
create or replace function public.get_sales_order(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_order public.sales_orders%rowtype;
begin
  if not private.can_any(array['sales_orders.list', 'approvals.pending', 'approvals.approved']) then perform private.raise_no_access(); end if;
  select * into v_order from public.sales_orders where id = p_order_id;
  if not found or not private.order_visible(v_order.status) then return null; end if;
  return to_jsonb(v_order) || jsonb_build_object(
    'salesperson_name', (select first_name from public.app_users where user_id = v_order.salesperson_id),
    'mine', v_order.salesperson_id = auth.uid(),
    'overall_pct', private.order_overall_pct(v_order.id),
    'lock_since', (select min(created_at) from public.stock_reservations where order_id = v_order.id and state = 'active'),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'line_no', l.line_no, 'mold_id', l.mold_id, 'mold_code', m.code,
      'mold_width_mm', m.width_mm, 'mold_length_mm', m.length_mm, 'gauge_id', l.gauge_id, 'gauge_name', g.name,
      -- A draft shows today's weight; a submitted line keeps the weight saved at submit, none included (FR-SAL-012).
      'qty_pipes', l.qty_pipes, 'weight_kg', case when v_order.submitted_at is null
        then round(l.qty_pipes * private.size_avg_kg(l.mold_id, l.gauge_id), 3) else l.weight_kg end,
      'avg_kg_per_pipe', private.size_avg_kg(l.mold_id, l.gauge_id), 'price_pct', l.price_pct,
      'base_rate_per_length', l.base_rate_per_length, 'rate_per_length', l.rate_per_length, 'amount', l.amount, 'sent_pipes', l.sent_pipes,
      'locked_pipes', coalesce((select sum(r.pipes) from public.stock_reservations r where r.line_id = l.id and r.state = 'active'), 0),
      'short_left', coalesce((select so.needed_pipes - coalesce((select sum(r.pipes) from public.stock_reservations r
        where r.short_order_id = so.id and r.state <> 'released'), 0) from public.short_orders so where so.line_id = l.id and so.status = 'open'), 0),
      'free_pipes', private.size_free(l.mold_id, l.gauge_id)) order by l.line_no)
      from public.sales_order_lines l join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
      where l.order_id = v_order.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'at', a.at, 'by_name', u.first_name, 'before', a.before,
      'after', a.after, 'note', a.note) order by a.at, a.id)
      from public.sales_audit a left join public.app_users u on u.user_id = a.by where a.order_id = v_order.id), '[]'::jsonb));
end;
$$;

-- 5. Grants --------------------------------------------------------------------------------------------------------------------
revoke all on function private.order_overall_pct(uuid), private.price_order(uuid, integer, jsonb) from public, anon, authenticated;
revoke all on function public.submit_order(uuid, integer, jsonb), public.ceo_edit_order(uuid, jsonb, integer, boolean, jsonb),
  public.list_sales_orders() from public, anon;
grant execute on function public.submit_order(uuid, integer, jsonb), public.ceo_edit_order(uuid, jsonb, integer, boolean, jsonb),
  public.list_sales_orders() to authenticated;

commit;
