import type { CoilIdSource } from '@/src/domain/receiving/coil';
import type {
  CreateReceivingDraftInput, ParentCoilLink, ReceiptMovement, ReceivingDraft, ReceivingDraftAuditEvent, ReceivingRegisterEntry,
} from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingRepository } from '@/src/features/receiving/repositories/receiving.repository';
import { isNotApplied } from '@/src/features/opening/repository';
import { isCoilIdTaken } from '@/src/lib/coil-id-lookup';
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
async function withRequestTimeout<T>(request: PromiseLike<T>, timeoutMs = 12000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(request),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Request timed out. Check your connection and retry.')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
/** The factory day (PKT, GMT+5) of a timestamp, as receiving entry dates are kept. */
const factoryDate = (at: string) => new Date(new Date(at).getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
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
/** Authenticated clients can read and create receiving entries; database grants deny direct update/delete. */
export class SupabaseReceivingRepository implements ReceivingRepository {
  async listDrafts(): Promise<ReceivingDraft[]> {
    const { data, error } = await withRequestTimeout(supabase.from('receiving_drafts').select(draftColumns)
      .is('deleted_at', null).order('entry_date', { ascending: false }).order('created_at', { ascending: false }));
    if (error) throw error;
    return (data ?? []).map((row) => mapReceivingDraft(row as ReceivingDraftRow));
  }
  async listParentCoilLinks(): Promise<ParentCoilLink[]> {
    const { data, error } = await withRequestTimeout(supabase.from('parent_coils')
      .select('id, source_receiving_draft_id, status').eq('is_deleted', false).not('source_receiving_draft_id', 'is', null));
    if (error) throw error;
    return (data ?? []).map((row) => ({
      parentCoilId: String(row.id), receivingDraftId: String(row.source_receiving_draft_id),
      status: row.status as ParentCoilLink['status'],
    }));
  }
  async listOpeningCoils(): Promise<ReceivingRegisterEntry[]> {
    const { data, error } = await withRequestTimeout(supabase.from('parent_coils')
      .select('id, coil_code, thickness_mm, width_mm, original_weight_kg, status, created_at, created_by')
      .eq('is_opening', true).eq('is_deleted', false));
    if (isNotApplied(error)) return [];
    if (error) throw error;
    type Row = { id: string; coil_code: string; thickness_mm: unknown; width_mm: unknown; original_weight_kg: unknown;
      status: ParentCoilLink['status']; created_at: string; created_by: string };
    return ((data ?? []) as Row[]).map((row) => ({
      id: String(row.id), coilId: String(row.coil_code), coilIdSource: 'user', thicknessMm: String(row.thickness_mm),
      widthMm: String(row.width_mm), weightKg: String(row.original_weight_kg), entryDate: factoryDate(String(row.created_at)),
      source: null, biltyNumber: null, certificationReference: null, createdAt: String(row.created_at),
      updatedAt: String(row.created_at), createdBy: String(row.created_by),
      status: row.status, parentCoilId: String(row.id), isOpening: true,
    }));
  }
  isCoilIdTaken(coilId: string): Promise<boolean> {
    return withRequestTimeout(isCoilIdTaken(coilId));
  }
  async createDraft(input: CreateReceivingDraftInput): Promise<ReceivingDraft> {
    const coilId = input.coilId.trim();
    const { data, error } = await withRequestTimeout(supabase.from('receiving_drafts').insert({
      ...(coilId ? { coil_id: coilId } : {}),
      coil_id_source: coilId ? 'user' : 'system', thickness_mm: input.thicknessMm.trim(), width_mm: input.widthMm.trim(),
      weight_kg: input.weightKg.trim(), entry_date: input.entryDate, source: input.source,
      bilty_number: input.biltyNumber, certification_reference: input.certificationReference,
    }).select(draftColumns).single());
    if (error) throw error;
    if (!data) throw new Error('Supabase did not return the saved receiving entry.');
    return mapReceivingDraft(data as ReceivingDraftRow);
  }
  async postDraft(draftId: string): Promise<string> {
    const { data, error } = await withRequestTimeout(supabase.rpc('post_receiving_draft', { p_receiving_draft_id: draftId }));
    if (error) throw error;
    if (!data) throw new Error('The coil was saved but not made available for Big Slitting.');
    return data as string;
  }
  async listAuditEvents(draftId: string): Promise<ReceivingDraftAuditEvent[]> {
    const { data, error } = await withRequestTimeout(supabase.from('receiving_draft_audit')
      .select('id, receiving_draft_id, action, actor_id, actor_email, actor_name, occurred_at, old_values, new_values')
      .eq('receiving_draft_id', draftId).order('occurred_at', { ascending: false }));
    if (error) throw error;
    return (data ?? []).map((row) => mapAudit(row as AuditRow));
  }
  async getReceiptMovement(parentCoilId: string): Promise<ReceiptMovement | null> {
    const { data, error } = await withRequestTimeout(supabase.from('coil_movements')
      .select('occurred_at, quantity_kg').eq('parent_coil_id', parentCoilId).eq('movement_type', 'receipt')
      .order('occurred_at', { ascending: true }).limit(1).maybeSingle());
    if (error) throw error;
    return data ? { occurredAt: String(data.occurred_at), quantityKg: String(data.quantity_kg) } : null;
  }
}
