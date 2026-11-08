begin;

create table public.receiving_drafts (
  id uuid primary key default gen_random_uuid(),
  coil_id text not null default (
    'COIL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
  ),
  coil_id_source text not null default 'system'
    check (coil_id_source in ('user', 'system')),
  thickness_mm numeric(12,3) not null check (thickness_mm > 0),
  width_mm numeric(12,3) not null check (width_mm > 0),
  weight_kg numeric(18,3) not null check (weight_kg > 0),
  entry_date date not null,
  source text,
  bilty_number text,
  certification_reference text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint receiving_drafts_coil_id_nonblank check (length(btrim(coil_id)) > 0)
);

comment on table public.receiving_drafts is
  'Unposted raw-coil receiving drafts. Does not create batches or stock ledger movements.';
comment on column public.receiving_drafts.coil_id is
  'User-entered text identifier or database-generated COIL- identifier; uniqueness is case-insensitive.';
comment on column public.receiving_drafts.weight_kg is
  'Measured weight in kilograms; numeric precision 18,3.';
comment on column public.receiving_drafts.created_by is
  'Authenticated user who owns this draft until the factory site/role authorization model is approved.';

create unique index receiving_drafts_coil_id_ci_uidx
  on public.receiving_drafts (lower(btrim(coil_id)));
create index receiving_drafts_created_by_created_at_idx
  on public.receiving_drafts (created_by, created_at desc);

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public, anon, authenticated, service_role;

create trigger receiving_drafts_set_updated_at
before update on public.receiving_drafts
for each row execute function private.set_updated_at();

alter table public.receiving_drafts enable row level security;

create policy "Users can read their own receiving drafts"
  on public.receiving_drafts
  for select to authenticated
  using ((select auth.uid()) = created_by);

create policy "Users can create their own receiving drafts"
  on public.receiving_drafts
  for insert to authenticated
  with check ((select auth.uid()) = created_by);

create policy "Users can update their own receiving drafts"
  on public.receiving_drafts
  for update to authenticated
  using ((select auth.uid()) = created_by)
  with check ((select auth.uid()) = created_by);

create policy "Users can delete their own receiving drafts"
  on public.receiving_drafts
  for delete to authenticated
  using ((select auth.uid()) = created_by);

grant select, insert, update, delete on public.receiving_drafts to authenticated;
revoke all on public.receiving_drafts from anon;

commit;
