-- Captured from the remote migration history on 2026-11-21. This statement was applied to the
-- project directly (version 20261114024905) without a file in the repository. It removed a duplicate
-- one-operation-per-parent index; the remaining unique index is big_slitting_operations_parent_uidx
-- (20261113100000). On a database built from this repository the index never exists, so this is a no-op.
drop index if exists public.big_slitting_operations_parent_coil_uidx;
