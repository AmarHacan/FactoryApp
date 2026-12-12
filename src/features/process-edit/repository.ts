import { isNotApplied } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import { toRecordHistory, type EditCard, type RecordHistory } from './edit-logic';

/**
 * Edit process records (EDT-001, PROP-050): the record history, the edited records (Edited tag) and each process's edit.
 * Before the migration is applied the reads give nothing, so the screens work as before (L-46).
 */
export const processEditRepository = {
  async history(card: EditCard, recordId: string): Promise<RecordHistory | null> {
    const { data, error } = await supabase.rpc('process_record_history', { p_card: card, p_record_id: recordId });
    if (error) { if (isNotApplied(error)) return null; throw error; }
    return toRecordHistory(data);
  },
  async editedIds(card: EditCard): Promise<string[]> {
    const { data, error } = await supabase.rpc('process_edited_ids', { p_card: card });
    if (error) { if (isNotApplied(error)) return []; throw error; }
    return Array.isArray(data) ? data.map(String) : [];
  },
  /** Acid washing (FR-EDT-005): one washed coil. */
  async editWashedCoil(input: { coilId: string; changes: Record<string, string>; reason: string; editId: string }): Promise<unknown> {
    const { data, error } = await supabase.rpc('edit_washed_coil', {
      p_coil_id: input.coilId, p_changes: input.changes, p_reason: input.reason.trim(), p_edit_id: input.editId,
    });
    if (error) throw error;
    return data;
  },
  /** Cold rolling (FR-EDT-005): one rolled coil. */
  async editRolledCoil(input: { runId: string; changes: Record<string, string>; reason: string; editId: string }): Promise<unknown> {
    const { data, error } = await supabase.rpc('edit_rolled_coil', {
      p_run_id: input.runId, p_changes: input.changes, p_reason: input.reason.trim(), p_edit_id: input.editId,
    });
    if (error) throw error;
    return data;
  },
  /** Big slitting (FR-EDT-005): one slitting, its lines and its date, reference and remarks. */
  async editBigSlitting(input: { operationId: string; changes: Record<string, unknown>; reason: string; editId: string }): Promise<unknown> {
    const { data, error } = await supabase.rpc('edit_big_slitting', {
      p_operation_id: input.operationId, p_changes: input.changes, p_reason: input.reason.trim(), p_edit_id: input.editId,
    });
    if (error) throw error;
    return data;
  },
  /** Small slitting (FR-EDT-005): one slitting, its strips and waste and its date, reference and remarks. */
  async editSmallSlitting(input: { operationId: string; changes: Record<string, unknown>; reason: string; editId: string }): Promise<unknown> {
    const { data, error } = await supabase.rpc('edit_small_slitting', {
      p_operation_id: input.operationId, p_changes: input.changes, p_reason: input.reason.trim(), p_edit_id: input.editId,
    });
    if (error) throw error;
    return data;
  },
  /** Pipe making (FR-EDT-005, 008): one bundle's pipes and kg. */
  async editPipeBundle(input: { bundleId: string; changes: Record<string, string>; reason: string; editId: string }): Promise<unknown> {
    const { data, error } = await supabase.rpc('edit_pipe_bundle', {
      p_bundle_id: input.bundleId, p_changes: input.changes, p_reason: input.reason.trim(), p_edit_id: input.editId,
    });
    if (error) throw error;
    return data;
  },
};
