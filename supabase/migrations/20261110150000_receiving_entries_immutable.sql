begin;

-- Receiving entries are immutable to ordinary authenticated clients.
-- Corrections must enter through receiving_edit_requests; privileged resolution
-- is intentionally deferred until the role/permission model is approved.
drop policy if exists "Users can update their own receiving drafts" on public.receiving_drafts;
drop policy if exists "Users can delete their own receiving drafts" on public.receiving_drafts;
drop policy if exists "Authenticated users can update receiving drafts" on public.receiving_drafts;
drop policy if exists "Authenticated users can delete receiving drafts" on public.receiving_drafts;

revoke update, delete on table public.receiving_drafts from public, anon, authenticated;
grant select, insert on table public.receiving_drafts to authenticated;

comment on table public.receiving_drafts is
  'Unposted raw-coil receiving drafts. Authenticated clients may read and create; direct update and delete are prohibited. Corrections are requested through receiving_edit_requests.';

commit;
