begin;

-- A parent coil now remains available while a positive residual weight exists.
alter table public.inventory_coils
  add column remaining_weight_kg numeric(18,3);

update public.inventory_coils
set remaining_weight_kg = case when status = 'available' then weight_kg else 0 end
where remaining_weight_kg is null;

alter table public.inventory_coils
  alter column remaining_weight_kg set not null,
  add constraint inventory_coils_remaining_weight_nonnegative
    check (remaining_weight_kg >= 0 and remaining_weight_kg <= weight_kg);

-- Existing one-shot operations are preserved as completed historical operations.
alter table public.big_slitting_operations
  add column status text not null default 'completed'
    check (status in ('in_progress', 'completed')),
  add column completed_at timestamptz;

create unique index big_slitting_operations_parent_uidx
  on public.big_slitting_operations(parent_coil_id);

create table public.big_slitting_batches (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null references public.big_slitting_operations(id) on delete restrict,
  batch_number integer not null check (batch_number > 0),
  parent_weight_before_kg numeric(18,3) not null check (parent_weight_before_kg > 0),
  parent_weight_after_kg numeric(18,3) not null check (parent_weight_after_kg >= 0),
  consumed_weight_kg numeric(18,3) generated always as
    (parent_weight_before_kg - parent_weight_after_kg) stored,
  child_output_weight_kg numeric(18,3) not null check (child_output_weight_kg > 0),
  trim_width_mm numeric(12,3) not null default 0 check (trim_width_mm >= 0),
  trim_weight_kg numeric(18,3) not null default 0 check (trim_weight_kg >= 0),
  variance_kg numeric(18,3) generated always as
    (parent_weight_before_kg - parent_weight_after_kg - child_output_weight_kg - trim_weight_kg) stored,
  remarks text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  idempotency_key uuid not null unique,
  constraint big_slitting_batch_weight_decreases check (parent_weight_after_kg < parent_weight_before_kg),
  unique(operation_id, batch_number)
);

alter table public.big_slitting_outputs
  add column batch_id uuid references public.big_slitting_batches(id) on delete restrict;

-- Backfill each legacy operation as a single completed batch. The historical
-- operation's input/output/trim/variance values are preserved without rewriting them.
insert into public.big_slitting_batches(
  operation_id, batch_number, parent_weight_before_kg, parent_weight_after_kg,
  child_output_weight_kg, trim_width_mm, trim_weight_kg, remarks, created_by,
  created_at, idempotency_key
)
select o.id, 1, o.input_weight_kg, 0, o.child_output_weight_kg,
       o.trim_width_mm, o.trim_weight_kg, o.remarks, o.created_by,
       o.created_at, gen_random_uuid()
from public.big_slitting_operations o;

update public.big_slitting_outputs outp
set batch_id = b.id
from public.big_slitting_batches b
where b.operation_id = outp.operation_id and b.batch_number = 1;

alter table public.big_slitting_outputs alter column batch_id set not null;

alter table public.big_slitting_batches enable row level security;
create policy "Authenticated users can view Big Slitting batches"
  on public.big_slitting_batches for select to authenticated using (true);
revoke all on public.big_slitting_batches from anon, authenticated;
grant select on public.big_slitting_batches to authenticated;

-- Legacy completed parent coils have no remaining material.
update public.inventory_coils
set remaining_weight_kg = 0
where status = 'consumed';

commit;
