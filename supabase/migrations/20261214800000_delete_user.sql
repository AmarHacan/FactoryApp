begin;

-- USR-009 (PROP-056, DEC-078; users-frd FR-USR-020-023, U1-U6). Owner, 12 Dec 2026: "DELETE USER OPTION". It replaces
-- the 28 Nov decision "No delete of users: Disable / Enable": Disable stays, Delete is added.
--  * A soft delete: app_users keeps the row (names on past work, U3) with is_deleted, deleted_at, deleted_by and
--    delete_reason. The user is made inactive, so every access check refuses them, and their sessions end. The
--    admin-users function then bans the login, as Disable does.
--  * They leave the Users list and its count (the select policy hides deleted rows), the role screens and the role
--    counts (their roles and extra access are removed; the audit keeps them), and the machine operator pickers (inactive),
--    and their machine assignments end (logged like an unassign).
--  * The username stays reserved forever (U4): the row and its unique username are kept, and so is the login, so a new
--    user with it is refused as already used. No restore (U2): a deleted row can't change again.
--  * Guards (U6): not yourself, not the last active Admin. A reason is required and kept in the users audit (U5).

-- 1. Columns ----------------------------------------------------------------------------------------------------------
alter table public.app_users
  add column is_deleted boolean not null default false,
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users(id) on delete set null,
  add column delete_reason text check (delete_reason is null or length(delete_reason) between 1 and 200);
alter table public.app_users add constraint app_users_deleted check (
  (is_deleted = (deleted_at is not null)) and (is_deleted = (delete_reason is not null)) and (not is_deleted or not is_active));

-- 2. A deleted user never changes again (no restore, no edit, no enable) ----------------------------------------------
create function private.guard_deleted_app_user()
returns trigger language plpgsql set search_path=''
as $$
begin
  if old.is_deleted then raise exception 'This user was deleted.'; end if;
  return new;
end;
$$;
create trigger app_users_deleted_guard before update on public.app_users
for each row execute function private.guard_deleted_app_user();

-- 3. Hidden from every list read through the table (Users list, its count, the user screen) ---------------------------
drop policy "Users see themselves; admins and Users list see everyone" on public.app_users;
create policy "Users see themselves; admins and Users list see everyone not deleted" on public.app_users for select to authenticated
  using (not is_deleted and (user_id = (select auth.uid()) or private.is_admin((select auth.uid())) or private.can_read(array['users.list'])));

-- 4. Delete --------------------------------------------------------------------------------------------------------------
create function public.delete_app_user(p_user_id uuid, p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_admin_id uuid;
  v_user public.app_users;
  v_old jsonb;
  v_machines jsonb;
begin
  perform private.require_admin();
  if v_reason = '' then raise exception using message = 'Type a reason.', errcode = '22023'; end if;
  if length(v_reason) > 200 then raise exception using message = 'Keep the reason to 200 characters.', errcode = '22023'; end if;
  select id into v_admin_id from public.app_roles where is_admin;
  -- Lock the Admin holders first, then the user (as Disable and Save do), so two deletes can't remove the last admins.
  perform 1 from public.app_user_roles where role_id = v_admin_id order by user_id for update;
  select * into v_user from public.app_users where user_id = p_user_id for update;
  if not found or v_user.is_deleted then raise exception 'User not found'; end if;
  if p_user_id = auth.uid() then raise exception 'You can''t delete yourself.'; end if;
  if exists(select 1 from public.app_user_roles where user_id = p_user_id and role_id = v_admin_id)
     and not exists(select 1 from public.app_user_roles ur join public.app_users u on u.user_id = ur.user_id
                    where ur.role_id = v_admin_id and u.is_active and not u.is_deleted and ur.user_id <> p_user_id) then
    raise exception 'There must be at least one admin.';
  end if;

  v_old := private.user_state(p_user_id);
  select coalesce(jsonb_agg(o.machine_id order by o.machine_id), '[]'::jsonb) into v_machines
  from public.pipe_machine_operators o where o.user_id = p_user_id;

  -- Machine assignments end, logged as unassigns.
  perform private.pipe_write(true);
  insert into public.pipe_machine_operator_log(user_id, from_machine_id, by)
  select o.user_id, o.machine_id, auth.uid() from public.pipe_machine_operators o where o.user_id = p_user_id;
  delete from public.pipe_machine_operators where user_id = p_user_id;
  perform private.pipe_write(false);

  -- Roles and extra access go (role screens and counts; Delete role is no longer blocked by them).
  delete from public.app_user_roles where user_id = p_user_id;
  delete from public.app_user_access where user_id = p_user_id;
  update public.app_users set is_active = false, is_deleted = true, deleted_at = now(), deleted_by = auth.uid(),
    delete_reason = v_reason, updated_at = now(), updated_by = auth.uid()
  where user_id = p_user_id;
  perform private.end_user_sessions(p_user_id);
  perform private.access_log('user', p_user_id, 'delete', v_old || jsonb_build_object('machine_ids', v_machines),
    jsonb_build_object('is_deleted', true, 'reason', v_reason));
end;
$$;
revoke all on function public.delete_app_user(uuid, text) from public, anon;
grant execute on function public.delete_app_user(uuid, text) to authenticated;
revoke all on function private.guard_deleted_app_user() from public, anon, authenticated;

commit;
