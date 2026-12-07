-- NTF-004 (PROP-035, docs/43 FR-NTF-001): Admin gets every kind of notification. Approved, sent back, rejected and
-- dispatched went only to the order's creator; they now go to active Admins as well. The other kinds already reach
-- Admin through key_holders (Admin holds every key). private.notify keeps one message per person, never the actor.
-- Only the trigger function changes: no table, grant or policy, so the app works the same before and after apply.

-- Active users with the Admin role.
create function private.admins()
returns uuid[] language sql stable security definer set search_path=''
as $$
  select coalesce(array_agg(distinct u.user_id), '{}')
  from public.app_users u join public.app_user_roles ur on ur.user_id = u.user_id join public.app_roles r on r.id = ur.role_id
  where u.is_active and r.is_admin
$$;
revoke all on function private.admins() from public, anon, authenticated;

create or replace function private.notify_from_sales_audit()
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
      -- N3 to the creator and Admins; N6 to Dispatch Ready when pipes were locked; N7 to Short orders per short size.
      perform private.notify(v_owner || private.admins(), null, 'order_approved', v_o.id, null,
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
      perform private.notify(v_owner || private.admins(), null, 'order_sent_back', v_o.id, null, jsonb_build_object('code', v_o.code, 'reason', new.note, 'to', 'owner'));
    when 'rejected' then
      perform private.notify(v_owner || private.admins(), null, 'order_rejected', v_o.id, null, jsonb_build_object('code', v_o.code, 'reason', new.note, 'to', 'owner'));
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
      perform private.notify(v_owner || private.admins(), null, 'order_dispatched', v_o.id, v_dispatch, jsonb_build_object('code', v_o.code,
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
