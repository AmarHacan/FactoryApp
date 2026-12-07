-- PROP-034 (NTF-003; docs/43 FR-NTF-007 to FR-NTF-010, DEC-062; User Flow Design/notifications/, approved by the owner
-- 6 Dec 2026): Notifications part 2, phone notifications.
--  * push_tokens: one row per phone (Expo push token), with its person, platform and app language. A token moves to the
--    person now signed in on that phone; it is removed on sign out. Closed to clients: functions only.
--  * notification_settings: a person's switch per kind (push on / off). The switches stop only the phone notification;
--    the bell list keeps everything (decision 4). No row means on.
--  * Sending (FR-NTF-009): an AFTER INSERT trigger on notifications (the rows NTF-002 writes) queues a POST of the row's
--    id to the send-push Edge Function through pg_net, when the person has a phone and the kind is not switched off.
--    pg_net sends after the transaction commits; a rolled-back action sends nothing. The function claims the row
--    (notifications.pushed_at, once only), builds the text in each phone's language and sends through Expo's push
--    service, then removes tokens Expo reports as no longer registered.
--  * The function's address is not written here: the apply workflow pings the deployed function once and the function
--    saves its own address (from its server settings) with push_set_url. Until then nothing is queued.
--  * A queued push never stops the action: a failure raises a warning only.
--  * push_claim, push_drop_tokens and push_set_url are for the Edge Function's service role only.
--  * New tables, functions and one trigger, and one new nullable column; the app works before and after apply.
begin;

create extension if not exists pg_net with schema extensions;

-- 1. Tables ---------------------------------------------------------------------------------------------------------------
create table public.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[^]]{1,200}\]$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  lang text not null check (lang in ('en', 'zh')),
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens(user_id);

create table public.notification_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('order_submitted','order_resubmitted','order_approved','order_sent_back','order_rejected',
    'dispatch_ready','short_order_new','short_order_filled','order_dispatched','pipes_taken','order_closed_short')),
  push boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

do $$
declare v_table text;
begin
  foreach v_table in array array['push_tokens','notification_settings'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
  end loop;
end;
$$;

-- When the phone notification for a message was claimed for sending (once only).
alter table public.notifications add column pushed_at timestamptz;

-- The send-push function's address, saved by the function itself (see the header).
create table private.push_settings (
  id boolean primary key default true check (id),
  function_url text check (function_url ~ '^https?://[^ ]+/functions/v1/send-push$'),
  updated_at timestamptz
);
insert into private.push_settings(id) values (true);
revoke all on private.push_settings from public, anon, authenticated;

-- 2. The phone and the switches (FR-NTF-008, 010) ------------------------------------------------------------------------
-- Registers this phone for the signed-in person (after Allow and on each app start); a token used by someone else
-- before moves to them, so only the person signed in on a phone gets its notifications.
create function public.register_push_token(p_token text, p_platform text, p_lang text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[^]]{1,200}\]$' then raise exception 'Not a phone notification token'; end if;
  if p_platform not in ('android', 'ios') then raise exception 'Unknown platform'; end if;
  insert into public.push_tokens(token, user_id, platform, lang, updated_at)
  values (p_token, auth.uid(), p_platform, case when p_lang = 'zh' then 'zh' else 'en' end, now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, lang = excluded.lang, updated_at = now();
end;
$$;

-- Sign out, or Phone notifications switched off: this phone stops getting the person's notifications.
create function public.remove_push_token(p_token text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
end;
$$;

-- The caller's switches; a kind with no row is on.
create function public.my_notification_settings()
returns table(kind text, push boolean) language plpgsql stable security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return query select s.kind, s.push from public.notification_settings s where s.user_id = auth.uid() order by s.kind;
end;
$$;

create function public.set_notification_push(p_kind text, p_push boolean)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_push is null then raise exception 'Choose on or off'; end if;
  insert into public.notification_settings(user_id, kind, push, updated_at) values (auth.uid(), p_kind, p_push, now())
  on conflict (user_id, kind) do update set push = excluded.push, updated_at = now();
end;
$$;

-- 3. Sending (FR-NTF-009) -------------------------------------------------------------------------------------------------
create function private.queue_push()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_url text;
begin
  begin
    select function_url into v_url from private.push_settings where id;
    if v_url is null
      or not exists(select 1 from public.push_tokens where user_id = new.user_id)
      or exists(select 1 from public.notification_settings where user_id = new.user_id and kind = new.kind and not push) then
      return null;
    end if;
    perform net.http_post(url := v_url, body := jsonb_build_object('id', new.id));
  exception when others then
    raise warning 'The phone notification for message % was not queued: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

create trigger notifications_push after insert on public.notifications
for each row execute function private.queue_push();

-- For send-push: claims a message once and returns it with the person's phones; null when already claimed, gone or
-- switched off.
create function public.push_claim(p_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_n public.notifications%rowtype;
begin
  update public.notifications set pushed_at = now() where id = p_id and pushed_at is null returning * into v_n;
  if not found then return null; end if;
  if exists(select 1 from public.notification_settings where user_id = v_n.user_id and kind = v_n.kind and not push) then return null; end if;
  return jsonb_build_object('id', v_n.id, 'kind', v_n.kind, 'params', v_n.params, 'order_id', v_n.order_id, 'dispatch_id', v_n.dispatch_id,
    'tokens', coalesce((select jsonb_agg(jsonb_build_object('token', t.token, 'lang', t.lang) order by t.updated_at desc)
      from public.push_tokens t where t.user_id = v_n.user_id), '[]'::jsonb));
end;
$$;

-- For send-push: tokens Expo reports as no longer registered.
create function public.push_drop_tokens(p_tokens text[])
returns integer language plpgsql security definer set search_path=''
as $$
declare v_n integer;
begin
  delete from public.push_tokens where token = any(coalesce(p_tokens, '{}'));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- For send-push: its own address, from its server settings.
create function public.push_set_url(p_url text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  update private.push_settings set function_url = p_url, updated_at = now() where id;
end;
$$;

-- 4. Grants ---------------------------------------------------------------------------------------------------------------
revoke all on function private.queue_push() from public, anon, authenticated;
revoke all on function public.push_claim(uuid), public.push_drop_tokens(text[]), public.push_set_url(text) from public, anon, authenticated;
grant execute on function public.push_claim(uuid), public.push_drop_tokens(text[]), public.push_set_url(text) to service_role;
revoke all on function public.register_push_token(text, text, text), public.remove_push_token(text), public.my_notification_settings(),
  public.set_notification_push(text, boolean) from public, anon;
grant execute on function public.register_push_token(text, text, text), public.remove_push_token(text), public.my_notification_settings(),
  public.set_notification_push(text, boolean) to authenticated;

commit;
