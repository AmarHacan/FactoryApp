-- PROP-022 (PIP-021 chunk 3; docs/35 FR-PIP-006, 016b, 042): the names Pipe making shows next to its records
-- ("10:40 · Kashif", "started by", bundle history). app_users is readable only by the user themselves and admins, so
-- one read-only function returns first and last name of the people who appear in Pipe making records (FRD §5): who
-- started, finished or cancelled a process, loaded or removed a strip, saved or corrected a bundle. No username, no
-- email, nothing from auth.users. Needs any Pipe making view.

begin;

create or replace function public.list_pipe_people()
returns table(user_id uuid, first_name text, last_name text)
language plpgsql stable security definer set search_path=''
as $$
begin
  if not (private.require_access('pipe_making.my_machines') or private.require_access('pipe_making.on_machine')
          or private.require_access('pipe_making.inventory')) then
    perform private.raise_no_access();
  end if;
  return query
  select a.user_id, a.first_name, a.last_name
  from public.app_users a
  where a.user_id in (
    select r.started_by from public.pipe_runs r
    union select r.finished_by from public.pipe_runs r
    union select r.cancelled_by from public.pipe_runs r
    union select s.loaded_by from public.pipe_run_strips s
    union select s.removed_by from public.pipe_run_strips s
    union select b.created_by from public.pipe_bundles b
    union select c.corrected_by from public.pipe_bundle_corrections c);
end;
$$;
revoke all on function public.list_pipe_people() from public, anon;
grant execute on function public.list_pipe_people() to authenticated;

commit;
