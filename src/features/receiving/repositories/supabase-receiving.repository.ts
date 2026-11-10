import type { CoilIdSource } from '@/src/domain/receiving/coil';
import type { ReceivingDraft, ReceivingDraftAuditEvent, UpdateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingRepository } from '@/src/features/receiving/repositories/receiving.repository';
import { supabase } from '@/src/lib/supabase';

type ReceivingDraftRow = {
  id: string; coil_id: string; coil_id_source: CoilIdSource;
  thickness_mm: number | string; width_mm: number | string; weight_kg: number | string;
  entry_date: string; source: string | null; bilty_number: string | null;
  certification_reference: string | null; created_at: string; updated_at: string; created_by: string; deleted_at: string | null;
};
type AuditRow = {
  id: string; receiving_draft_id: string; action: 'created' | 'updated' | 'deleted'; actor_id: string;
  actor_email: string | null; actor_name: string | null; occurred_at: string;
  old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null;
};
const draftColumns = 'id, coil_id, coil_id_source, thickness_mm, width_mm, weight_kg, entry_date, source, bilty_number, certification_reference, created_at, updated_at, created_by, deleted_at';
function mapReceivingDraft(row: ReceivingDraftRow): ReceivingDraft {
  return {
    id: row.id, coilId: row.coil_id, coilIdSource: row.coil_id_source,
    thicknessMm: String(row.thickness_mm), widthMm: String(row.width_mm), weightKg: String(row.weight_kg),
    entryDate: row.entry_date, source: row.source, biltyNumber: row.bilty_number,
    certificationReference: row.certification_reference, createdAt: row.created_at,
    updatedAt: row.updated_at, createdBy: row.created_by,
  };
}
function mapAudit(row: AuditRow): ReceivingDraftAuditEvent {
  return {
    id: row.id, receivingDraftId: row.receiving_draft_id, action: row.action,
    actorId: row.actor_id, actorEmail: row.actor_email, actorName: row.actor_name,
    occurredAt: row.occurred_at, oldValues: row.old_values, newValues: row.new_values,
  };
}
/** RLS exposes the shared authenticated list; database policies enforce owner-only updates. */
export class SupabaseReceivingRepository implements ReceivingRepository {
  async listDrafts(): Promise<ReceivingDraft[]> {
    const { data, error } = await supabase.from('receiving_drafts').select(draftColumns).order('entry_date', { ascending: false }).order('created_at', { ascending: false }).is('deleted_at', null);
    if (error) throw error;
    return (data ?? []).map((row) => mapReceivingDraft(row as ReceivingDraftRow));
  }
  async createDraft(draft: ReceivingDraft): Promise<ReceivingDraft> {
    const { data, error } = await supabase.from('receiving_drafts').insert({
      ...(draft.coilIdSource === 'user' ? { coil_id: draft.coilId } : {}),
      coil_id_source: draft.coilIdSource, thickness_mm: draft.thicknessMm, width_mm: draft.widthMm,
      weight_kg: draft.weightKg, entry_date: draft.entryDate, source: draft.source,
      bilty_number: draft.biltyNumber, certification_reference: draft.certificationReference,
    }).select(draftColumns).single();
    if (error) throw error;
    if (!data) throw new Error('Supabase did not return the saved receiving draft.');
    return mapReceivingDraft(data as ReceivingDraftRow);
  }
  async updateDraft(draft: UpdateReceivingDraftInput): Promise<ReceivingDraft> {
    const { data, error } = await supabase.from('receiving_drafts').update({
      coil_id: draft.coilId, coil_id_source: draft.coilIdSource, thickness_mm: draft.thicknessMm,
      width_mm: draft.widthMm, weight_kg: draft.weightKg, entry_date: draft.entryDate,
      source: draft.source, bilty_number: draft.biltyNumber, certification_reference: draft.certificationReference,
    }).eq('id', draft.id).select(draftColumns).single();
    if (error) throw error;
    if (!data) throw new Error('Draft update was not accepted. You may not own this record.');
    return mapReceivingDraft(data as ReceivingDraftRow);
  }
  async deleteDraft(id: string): Promise<void> {
    const { data, error } = await supabase.from('receiving_drafts').update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Delete was not accepted. Only the record owner can delete it.');
  }
  async listAuditEvents(draftId: string): Promise<ReceivingDraftAuditEvent[]> {
    const { data, error } = await supabase.from('receiving_draft_audit')
      .select('id, receiving_draft_id, action, actor_id, actor_email, actor_name, occurred_at, old_values, new_values')
      .eq('receiving_draft_id', draftId).order('occurred_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((row) => mapAudit(row as AuditRow));
  }
}
