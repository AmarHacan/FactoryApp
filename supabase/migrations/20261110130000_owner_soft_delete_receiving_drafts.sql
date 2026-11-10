begin;
alter table public.receiving_drafts add column if not exists deleted_at timestamptz;

-- Preserve the existing audit trail: a delete from the register is a soft-delete,
-- not a physical row removal. Only the creator may set deleted_at via existing UPDATE RLS.
alter table public.receiving_draft_audit drop constraint if exists receiving_draft_audit_action_check;
alter table public.receiving_draft_audit add constraint receiving_draft_audit_action_check
  check (action in ('created', 'updated', 'deleted'));

create or replace function public.record_receiving_draft_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := auth.uid();
  v_actor_email text := auth.jwt() ->> 'email';
  v_actor_name text := coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', auth.jwt() -> 'user_metadata' ->> 'name');
begin
  if old.deleted_at is null and new.deleted_at is not null then
    if v_actor_id is null then raise exception 'Authenticated actor is required'; end if;
    insert into public.receiving_draft_audit
      (receiving_draft_id, action, actor_id, actor_email, actor_name, old_values, new_values)
    values (new.id, 'deleted', v_actor_id, v_actor_email, v_actor_name,
      jsonb_build_object('coil_id', old.coil_id, 'thickness_mm', old.thickness_mm, 'width_mm', old.width_mm, 'weight_kg', old.weight_kg, 'entry_date', old.entry_date),
      jsonb_build_object('deleted_at', new.deleted_at));
  end if;
  return new;
end;
$function$;

revoke all on function public.record_receiving_draft_deletion() from public, anon, authenticated;
drop trigger if exists receiving_draft_deletion_audit_trigger on public.receiving_drafts;
create trigger receiving_draft_deletion_audit_trigger
after update of deleted_at on public.receiving_drafts
for each row execute function public.record_receiving_draft_deletion();
commit;
