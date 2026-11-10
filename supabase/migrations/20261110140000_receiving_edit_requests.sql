begin;
create table if not exists public.receiving_edit_requests (
  id uuid primary key default gen_random_uuid(),
  receiving_draft_id uuid not null references public.receiving_drafts(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  reason text not null check (length(trim(reason)) between 5 and 2000),
  requested_changes jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open','under_review','approved','rejected','completed')),
  created_at timestamptz not null default now()
);
create index if not exists receiving_edit_requests_draft_created_idx
  on public.receiving_edit_requests(receiving_draft_id, created_at desc);
alter table public.receiving_edit_requests enable row level security;
drop policy if exists "Authenticated users can create receiving edit requests" on public.receiving_edit_requests;
create policy "Authenticated users can create receiving edit requests"
  on public.receiving_edit_requests for insert to authenticated
  with check (auth.uid() = requested_by);
drop policy if exists "Authenticated users can view receiving edit requests" on public.receiving_edit_requests;
create policy "Authenticated users can view receiving edit requests"
  on public.receiving_edit_requests for select to authenticated using (true);
revoke all on public.receiving_edit_requests from anon, public;
grant select, insert on public.receiving_edit_requests to authenticated;
commit;
