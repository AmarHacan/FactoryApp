-- PROP-033 (NTF-002; docs/43 FR-NTF-001 to FR-NTF-003, DEC-062; User Flow Design/notifications/, approved by the owner
-- 6 Dec 2026): Notifications part 1, the saved messages behind the Home bell.
--  * notifications: one row per person per event (kind N1–N11, order and dispatch refs, params with the figures shown,
--    created at, read at). Row security on; a user selects only their own rows; no client insert, update or delete.
--  * No money (FR-NTF-003): a CHECK refuses params with a price, rate, amount, tax or total key.
--  * Every N1–N11 action already writes a sales_audit row in its own transaction, so an AFTER INSERT trigger on
--    sales_audit writes the messages from it: same transaction as the action, and the action functions are unchanged.
--    Recipients come from the access ticks at that moment (private.user_has_key: Admin holds every key); the person who
--    did the action is never told; a person in two audiences gets one message (the order creator's).
--  * A message never stops an action: if writing one fails, the trigger raises a warning and the action saves.
--  * 30 days (FR-NTF-002): no nightly job exists (no pg_cron), so rows older than 30 days are deleted when new messages
--    are written; the app lists only the last 30 days.
--  * mark_notifications_read(ids) marks the caller's rows read (null: all of them).
--  * New table, functions and one trigger; nothing existing changes shape, so the app works before and after apply.
begin;

-- 1. Table ----------------------------------------------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('order_submitted','order_resubmitted','order_approved','order_sent_back','order_rejected',
    'dispatch_ready','short_order_new','short_order_filled','order_dispatched','pipes_taken','order_closed_short')),
  order_id uuid references public.sales_orders(id) on delete cascade,
  dispatch_id uuid references public.dispatches(id) on delete cascade,
  params jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint notifications_params check (jsonb_typeof(params) = 'object'),
  -- FR-NTF-003: messages show on the lock screen, so never money.
  constraint notifications_no_money check (not (params ?| array['price','price_pct','rate','rate_per_length','base_rate_per_length',
    'amount','subtotal','tax','tax_amount','tax_rate_pct','total','avg_rate_per_kg']))
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
create index notifications_unread_idx on public.notifications(user_id) where read_at is null;
create index notifications_created_idx on public.notifications(created_at);

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
create policy "Users read their own notifications" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

-- 2. Writing messages -----------------------------------------------------------------------------------------------------
-- Active users holding a key now (Admin holds every key).
create function private.key_holders(p_key text)
returns uuid[] language sql stable security definer set search_path=''
as $$ select coalesce(array_agg(u.user_id), '{}') from public.app_users u where u.is_active and private.user_has_key(u.user_id, p_key) $$;

-- One message per listed active user, never to the actor or to anyone in p_skip; clears rows older than 30 days.
create function private.notify(p_users uuid[], p_skip uuid[], p_kind text, p_order uuid, p_dispatch uuid, p_params jsonb)
returns void language sql security definer set search_path=''
as $$
  delete from public.notifications where created_at < now() - interval '30 days';
  insert into public.notifications(user_id, kind, order_id, dispatch_id, params)
  select distinct u.user_id, p_kind, p_order, p_dispatch, p_params
  from public.app_users u
  where u.is_active and u.user_id = any(p_users) and u.user_id is distinct from auth.uid() and not (u.user_id = any(coalesce(p_skip, '{}')));
$$;

-- N1–N11 from a sales_audit row (docs/43 FR-NTF-001; design table "Who gets what").
create function private.notify_from_sales_audit()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  v_o public.sales_orders%rowtype;
  v_owner uuid[];
  v_line record;
  v_locked integer;
  v_short integer;
  v_dispatch uuid;
begin
  begin
    select * into v_o from public.sales_orders where id = new.order_id;
    if not found then return null; end if;
    v_owner := array[v_o.salesperson_id];
    case new.action
    when 'submitted' then
      -- N1 New order to approve, or N2 resubmitted after a send back.
      perform private.notify(private.key_holders('approvals.decide'), null,
        case when exists(select 1 from public.sales_audit a where a.order_id = new.order_id and a.action = 'sent_back' and a.id < new.id)
          then 'order_resubmitted' else 'order_submitted' end,
        v_o.id, null, jsonb_build_object('code', v_o.code, 'customer', v_o.customer_name,
          'pipes', (select coalesce(sum(l.qty_pipes), 0) from public.sales_order_lines l where l.order_id = v_o.id),
          'from', (select u.first_name from public.app_users u where u.user_id = v_o.submitted_by)));
    when 'approved' then
      select coalesce(sum((x->>'locked')::integer), 0), coalesce(sum((x->>'short')::integer), 0) into v_locked, v_short
      from jsonb_array_elements(coalesce(new.after->'lines', '[]'::jsonb)) x;
      -- N3 to the creator; N6 to Dispatch Ready when pipes were locked; N7 to Short orders per short size.
      perform private.notify(v_owner, null, 'order_approved', v_o.id, null,
        jsonb_build_object('code', v_o.code, 'customer', v_o.customer_name, 'locked', v_locked, 'short', v_short, 'to', 'owner'));
      if v_locked > 0 then
        perform private.notify(private.key_holders('dispatch.ready'), v_owner, 'dispatch_ready', v_o.id, null,
          jsonb_build_object('code', v_o.code, 'customer', v_o.customer_name, 'locked', v_locked, 'to', 'dispatch'));
      end if;
      for v_line in
        select m.code as mold_code, g.name as gauge_name, (x->>'short')::integer as pipes
        from jsonb_array_elements(coalesce(new.after->'lines', '[]'::jsonb)) x
        join public.sales_order_lines l on l.id = (x->>'line_id')::uuid
        join public.pipe_molds m on m.id = l.mold_id join public.pipe_gauges g on g.id = l.gauge_id
        where (x->>'short')::integer > 0 order by l.line_no
      loop
        perform private.notify(private.key_holders('short_orders.list'), null, 'short_order_new', v_o.id, null,
          jsonb_build_object('code', v_o.code, 'mold', v_line.mold_code, 'gauge', v_line.gauge_name, 'pipes', v_line.pipes, 'to', 'short_orders'));
      end loop;
    when 'sent_back' then
      perform private.notify(v_owner, null, 'order_sent_back', v_o.id, null, jsonb_build_object('code', v_o.code, 'reason', new.note, 'to', 'owner'));
    when 'rejected' then
      perform private.notify(v_owner, null, 'order_rejected', v_o.id, null, jsonb_build_object('code', v_o.code, 'reason', new.note, 'to', 'owner'));
    when 'short_fill' then
      -- N8 only when production filled the short order (nothing left to make).
      if (new.after->>'left')::integer = 0 then
        select m.code as mold_code, g.name as gauge_name, s.needed_pipes as pipes into v_line
        from public.short_orders s join public.pipe_molds m on m.id = s.mold_id join public.pipe_gauges g on g.id = s.gauge_id
        where s.line_id = (new.after->>'line_id')::uuid;
        if found then
          perform private.notify(v_owner, null, 'short_order_filled', v_o.id, null, jsonb_build_object('code', v_o.code,
            'mold', v_line.mold_code, 'gauge', v_line.gauge_name, 'pipes', v_line.pipes, 'to', 'owner'));
          perform private.notify(private.key_holders('dispatch.ready'), v_owner, 'short_order_filled', v_o.id, null,
            jsonb_build_object('code', v_o.code, 'mold', v_line.mold_code, 'gauge', v_line.gauge_name, 'pipes', v_line.pipes, 'to', 'dispatch'));
        end if;
      end if;
    when 'dispatched' then
      select d.id into v_dispatch from public.dispatches d where d.code = new.after->>'dispatch';
      perform private.notify(v_owner, null, 'order_dispatched', v_o.id, v_dispatch, jsonb_build_object('code', v_o.code,
        'dispatch', new.after->>'dispatch', 'pipes', (new.after->>'pipes')::integer, 'kg', new.after->'actual_kg',
        'left', (select coalesce(sum(l.qty_pipes - l.sent_pipes), 0) from public.sales_order_lines l where l.order_id = v_o.id), 'to', 'owner'));
    when 'lock_given' then
      -- N10: this order's locked pipes went to another order's dispatch.
      perform private.notify(v_owner, null, 'pipes_taken', v_o.id, null, jsonb_build_object('code', v_o.code,
        'mold', new.after->>'mold_code', 'gauge', new.after->>'gauge_name', 'pipes', (new.after->>'pipes')::integer,
        'for_order', new.after->>'to_order', 'to', 'owner'));
      perform private.notify(private.key_holders('short_orders.list'), v_owner, 'pipes_taken', v_o.id, null, jsonb_build_object('code', v_o.code,
        'mold', new.after->>'mold_code', 'gauge', new.after->>'gauge_name', 'pipes', (new.after->>'pipes')::integer,
        'for_order', new.after->>'to_order', 'to', 'short_orders'));
    when 'closed_short' then
      perform private.notify(v_owner, null, 'order_closed_short', v_o.id, null, jsonb_build_object('code', v_o.code, 'reason', new.note, 'to', 'owner'));
      perform private.notify(private.key_holders('dispatch.ready'), v_owner, 'order_closed_short', v_o.id, null,
        jsonb_build_object('code', v_o.code, 'reason', new.note, 'to', 'dispatch'));
    else
      null;
    end case;
  exception when others then
    raise warning 'Notifications for % on order % were not saved: %', new.action, new.order_id, sqlerrm;
  end;
  return null;
end;
$$;

create trigger sales_audit_notify after insert on public.sales_audit
for each row execute function private.notify_from_sales_audit();

-- 3. Mark read (FR-NTF-005) -----------------------------------------------------------------------------------------------
-- The caller's listed messages, or all of them when p_ids is null. Returns how many were marked.
create function public.mark_notifications_read(p_ids uuid[])
returns integer language plpgsql security definer set search_path=''
as $$
declare v_n integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- 4. Grants ---------------------------------------------------------------------------------------------------------------
revoke all on function private.key_holders(text), private.notify(uuid[], uuid[], text, uuid, uuid, jsonb),
  private.notify_from_sales_audit() from public, anon, authenticated;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

commit;
