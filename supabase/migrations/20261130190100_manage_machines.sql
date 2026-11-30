-- PROP-019 (PIP-024 with USR-008; docs/38 FR-SET-010, FR-PIP-021, 023, FR-SET-003, 008): Manage machines.
-- Runs after 20261130190000_access_catalog_manage_machines (generated), which puts operators.assign under the process
-- Manage machines with machines.list as its view, and makes operators.list inactive.

begin;

-- 1. Grants -----------------------------------------------------------------------------------------------------------
-- Moves every role and user extra grant of one key to another (no duplicates) and removes the old rows. Kept (not
-- dropped) so pgTAP can prove it on fixture grants; callable by no app user.
create or replace function private.move_access_grants(p_from text, p_to text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  insert into public.app_role_access(role_id, access_key)
  select role_id, p_to from public.app_role_access where access_key = p_from
  on conflict do nothing;
  delete from public.app_role_access where access_key = p_from;
  insert into public.app_user_access(user_id, access_key)
  select user_id, p_to from public.app_user_access where access_key = p_from
  on conflict do nothing;
  delete from public.app_user_access where access_key = p_from;
end;
$$;
revoke all on function private.move_access_grants(text, text) from public, anon, authenticated;
select private.move_access_grants('operators.list', 'machines.list');

-- 2. Inactive machine (FR-SET-010) ---------------------------------------------------------------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.set_machine_setup(uuid,uuid,uuid)'::regprocedure);
  v_new text := replace(v_def, 'if not found then raise exception ''Machine not found''; end if;',
    'if not found then raise exception ''Machine not found''; end if;' || chr(10)
    || '  if not v_machine.is_active then raise exception ''% is inactive. Turn it on in Edit machine first.'', v_machine.name; end if;');
begin
  if v_new = v_def then raise exception 'set_machine_setup: machine check not found'; end if;
  if v_new not like '%from public.pipe_molds where id = p_mold_id for share;%' then
    raise exception 'set_machine_setup: the mold share lock is missing (R-66-1)';
  end if;
  if strpos(v_new, 'from public.pipe_molds where id = p_mold_id') > strpos(v_new, 'from public.pipe_gauges where id = p_gauge_id') then
    raise exception 'set_machine_setup: the mold must be read before the gauge (R-66-1)';
  end if;
  execute v_new;
end;
$$;

-- Assign an operator to a machine (Assign operators; FR-PIP-023): adds it to his machines; his others stay.
create or replace function public.assign_pipe_operator(p_user_id uuid, p_machine_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_machine public.pipe_machines%rowtype;
begin
  if not private.require_access('operators.assign') then perform private.raise_no_access(); end if;
  if not exists(select 1 from auth.users where id = p_user_id) then raise exception 'User not found'; end if;
  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  if not v_machine.is_active then raise exception '% is inactive. Turn it on in Edit machine first.', v_machine.name; end if;
  if exists(select 1 from public.pipe_machine_operators where user_id = p_user_id and machine_id = p_machine_id) then return; end if;
  perform private.pipe_write(true);
  insert into public.pipe_machine_operators(user_id, machine_id, assigned_by) values (p_user_id, p_machine_id, auth.uid());
  insert into public.pipe_machine_operator_log(user_id, to_machine_id, by) values (p_user_id, p_machine_id, auth.uid());
  perform private.pipe_write(false);
end;
$$;

-- Remove one machine from an operator (Assign operators); a running process is not affected.
create or replace function public.unassign_pipe_operator(p_user_id uuid, p_machine_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_machine public.pipe_machines%rowtype;
begin
  if not private.require_access('operators.assign') then perform private.raise_no_access(); end if;
  select * into v_machine from public.pipe_machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  if not v_machine.is_active then raise exception '% is inactive. Turn it on in Edit machine first.', v_machine.name; end if;
  if not exists(select 1 from public.pipe_machine_operators where user_id = p_user_id and machine_id = p_machine_id) then return; end if;
  perform private.pipe_write(true);
  delete from public.pipe_machine_operators where user_id = p_user_id and machine_id = p_machine_id;
  insert into public.pipe_machine_operator_log(user_id, from_machine_id, by) values (p_user_id, p_machine_id, auth.uid());
  perform private.pipe_write(false);
end;
$$;

-- 3. Operator candidates (FR-USR-012): active users with Load strip; Admin needs no machine, so it isn't listed.
-- The picker shows the username under the name (PM, PIP-024 note 2); never the email. The return type changes, so
-- the function is dropped first and its grants are given again below.
drop function public.list_pipe_operator_candidates();
create function public.list_pipe_operator_candidates()
returns table(user_id uuid, display_name text, username text, machine_ids uuid[], machine_names text[])
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('operators.assign') then perform private.raise_no_access(); end if;
  return query
  select a.user_id, a.first_name || ' ' || a.last_name, a.username,
    coalesce(array_agg(m.id order by m.name) filter (where m.id is not null), '{}'),
    coalesce(array_agg(m.name order by m.name) filter (where m.id is not null), '{}')
  from public.app_users a
  left join public.pipe_machine_operators o on o.user_id = a.user_id
  left join public.pipe_machines m on m.id = o.machine_id
  where a.is_active and private.user_has_key(a.user_id, 'pipe_making.load_strip') and not private.is_admin(a.user_id)
  group by a.user_id, a.first_name, a.last_name, a.username
  order by count(m.id) > 0, 2;
end;
$$;
revoke all on function public.list_pipe_operator_candidates() from public, anon;
grant execute on function public.list_pipe_operator_candidates() to authenticated;

-- 4. People on machines (FR-SET-003, FR-PIP-023, FR-SET-008): kind 'operator' with assigned_at, and kind 'started_run'
-- (who started the running process) with started_at. A user with no app_users row shows as null; the app words it.
create or replace function public.list_pipe_machine_people()
returns table(machine_id uuid, user_id uuid, first_name text, last_name text, kind text, at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not private.require_access('machines.list') then perform private.raise_no_access(); end if;
  return query
  select o.machine_id, o.user_id, a.first_name, a.last_name, 'operator'::text, o.assigned_at
  from public.pipe_machine_operators o left join public.app_users a on a.user_id = o.user_id
  union all
  select r.machine_id, r.started_by, a.first_name, a.last_name, 'started_run'::text, r.started_at
  from public.pipe_runs r left join public.app_users a on a.user_id = r.started_by
  where r.status = 'in_process';
end;
$$;
revoke all on function public.list_pipe_machine_people() from public, anon;
grant execute on function public.list_pipe_machine_people() to authenticated;

commit;
