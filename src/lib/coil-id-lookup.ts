import { isNotApplied } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';

/** Escape LIKE wildcards so ilike behaves as a case-insensitive equality check. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/**
 * True when an ID is already used by a receiving entry, a parent coil, a child coil or waste record, or a Small slitting
 * strip or waste record, ignoring case (FR-SLT-005, FR-SLT-028, FR-SSL-014).
 * Mirrors coil_code_in_use() and the checks in post_receiving_draft() and add_big_slitting_children(), so the app can
 * show the error on the field before the database rejects the save. The database remains the authority.
 * USR-004 (PROP-044): a process can't read the other processes' tables, so it asks coil_code_in_use(); until that is
 * granted (migration not applied) it reads the four tables as before.
 */
export async function isCoilIdTaken(coilId: string): Promise<boolean> {
  const pattern = escapeLike(coilId.trim());
  if (!pattern) return false;
  const asked = await supabase.rpc('coil_code_in_use', { p_code: coilId.trim() });
  if (!asked.error) return asked.data === true;
  if (asked.error.code !== '42501' && !isNotApplied(asked.error)) throw asked.error;
  const [drafts, parents, children, outputs] = await Promise.all([
    supabase.from('receiving_drafts').select('id').ilike('coil_id', pattern).is('deleted_at', null).limit(1),
    supabase.from('parent_coils').select('id').ilike('coil_code', pattern).eq('is_deleted', false).limit(1),
    supabase.from('big_slitting_children').select('id').ilike('child_code', pattern).eq('is_deleted', false).limit(1),
    supabase.from('small_slitting_outputs').select('id').ilike('code', pattern).limit(1),
  ]);
  for (const result of [drafts, parents, children, outputs]) if (result.error) throw result.error;
  return [drafts, parents, children, outputs].some((result) => (result.data ?? []).length > 0);
}
