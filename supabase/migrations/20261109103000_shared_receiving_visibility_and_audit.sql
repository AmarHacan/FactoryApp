begin;

-- Keep the receiving register visible to every signed-in user. Mutations remain owner-only.
drop policy if exists "Users can read their own receiving drafts" on public.receiving_drafts;
drop policy if exists "Authenticated users can view all receiving drafts" on public.receiving_drafts;
create policy "Authenticated users can view all receiving drafts"
  on public.receiving_drafts
  for select to authenticated
  using (true);

create table if not exists public.receiving_draft_audit (
  id uuid primary key default gen_random_uuid(),
  receiving_draft_id uuid not null references public.receiving_drafts(id) on delete restrict,
  action text not null check (action in ('created', 'updated')),
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_email text,
  actor_name text,
  occurred_at timestamptz not null default now(),
  old_values jsonb,
  new_values jsonb
);

create index if not exists receiving_draft_audit_draft_occurred_idx
  on public.receiving_draft_audit (receiving_draft_id, occurred_at desc);

alter table public.receiving_draft_audit enable row level security;
drop policy if exists "Authenticated users can view receiving audit" on public.receiving_draft_audit;
create policy "Authenticated users can view receiving audit"
  on public.receiving_draft_audit
  for select to authenticated
  using (true);

revoke all on public.receiving_draft_audit from public, anon, authenticated;
grant select on public.receiving_draft_audit to authenticated;

create or replace function public.record_receiving_draft_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := auth.uid();
  v_actor_email text := auth.jwt() ->> 'email';
  v_actor_name text := coalesce(
    auth.jwt() -> 'user_metadata' ->> 'full_name',
    auth.jwt() -> 'user_metadata' ->> 'name'
  );
begin
  if v_actor_id is null then
    raise exception 'Authenticated actor is required for receiving draft changes';
  end if;

  if tg_op = 'INSERT' then
    insert into public.receiving_draft_audit
      (receiving_draft_id, action, actor_id, actor_email, actor_name, new_values)
    values
      (new.id, 'created', v_actor_id, v_actor_email, v_actor_name,
       jsonb_build_object(
         'coil_id', new.coil_id,
         'coil_id_source', new.coil_id_source,
         'thickness_mm', new.thickness_mm,
         'width_mm', new.width_mm,
         'weight_kg', new.weight_kg,
         'entry_date', new.entry_date,
         'source', new.source,
         'bilty_number', new.bilty_number,
         'certification_reference', new.certification_reference
       ));
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.receiving_draft_audit
      (receiving_draft_id, action, actor_id, actor_email, actor_name, old_values, new_values)
    values
      (new.id, 'updated', v_actor_id, v_actor_email, v_actor_name,
       jsonb_build_object(
         'coil_id', old.coil_id,
         'coil_id_source', old.coil_id_source,
         'thickness_mm', old.thickness_mm,
         'width_mm', old.width_mm,
         'weight_kg', old.weight_kg,
         'entry_date', old.entry_date,
         'source', old.source,
         'bilty_number', old.bilty_number,
         'certification_reference', old.certification_reference
       ),
       jsonb_build_object(
         'coil_id', new.coil_id,
         'coil_id_source', new.coil_id_source,
         'thickness_mm', new.thickness_mm,
         'width_mm', new.width_mm,
         'weight_kg', new.weight_kg,
         'entry_date', new.entry_date,
         'source', new.source,
         'bilty_number', new.bilty_number,
         'certification_reference', new.certification_reference
       ));
    return new;
  end if;
  return null;
end;
$function$;

revoke all on function public.record_receiving_draft_audit() from public, anon, authenticated;

drop trigger if exists receiving_draft_audit_trigger on public.receiving_drafts;
create trigger receiving_draft_audit_trigger
after insert or update on public.receiving_drafts
for each row execute function public.record_receiving_draft_audit();

commit;
