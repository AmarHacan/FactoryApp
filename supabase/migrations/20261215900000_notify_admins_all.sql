-- NTF-006 (PROP-063, DEC-085; owner rule DR-21, 13 Dec 2026): every notification kind also reaches every active Admin, one
-- message per person, and an Admin is told even about their own action (owner: "Yes, alert me too"). Non-Admin actors are
-- still never told. Replaces (DR-19): FR-NTF-001 "the actor is excluded" (for Admins), FR-ACT-005 (invoice_issued to the
-- salesperson only), the dispatch_ready "skip the order's creator" rule (for Admins). No table, grant or app change.

-- 1. private.notify: the actor is skipped unless they are an Admin. Still one row per person (distinct), active users only.
create or replace function private.notify(p_users uuid[], p_skip uuid[], p_kind text, p_order uuid, p_dispatch uuid, p_params jsonb)
returns void language sql security definer set search_path=''
as $$
  delete from public.notifications where created_at < now() - interval '30 days';
  insert into public.notifications(user_id, kind, order_id, dispatch_id, params)
  select distinct u.user_id, p_kind, p_order, p_dispatch, p_params
  from public.app_users u
  where u.is_active and u.user_id = any(p_users) and not (u.user_id = any(coalesce(p_skip, '{}')))
    and (u.user_id is distinct from auth.uid() or u.user_id = any(private.admins()));
$$;
revoke all on function private.notify(uuid[], uuid[], text, uuid, uuid, jsonb) from public, anon, authenticated;

-- Exact matches, counted; dropped afterwards (L-38, P-26).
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

-- 2. dispatch_ready skips the order's creator (they get order_approved), but not an Admin creator: an Admin gets every kind once.
select private.tmp_patch('private.notify_from_sales_audit()'::regprocedure,
  $o$private\.key_holders\('dispatch\.ready'\), v_owner, 'dispatch_ready'$o$,
  $n$private.key_holders('dispatch.ready'), array(select unnest(v_owner) except select unnest(private.admins())), 'dispatch_ready'$n$, 1);

-- 3. invoice_issued: the order's salesperson and every active Admin (FR-ACT-005 changed).
select private.tmp_patch('public.issue_invoice(uuid)'::regprocedure,
  $o$array\[v_o\.salesperson_id\], null, 'invoice_issued'$o$,
  $n$array[v_o.salesperson_id] || private.admins(), null, 'invoice_issued'$n$, 1);

drop function private.tmp_patch(regprocedure, text, text, integer);
