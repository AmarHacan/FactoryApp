import { supabase } from '@/src/lib/supabase';
import type { BigSlittingOperation, CreateBigSlittingInput, ParentCoil } from './models';

type ParentCoilRow = {
  id: string; coil_code: string; thickness_mm: number | string; width_mm: number | string;
  original_weight_kg: number | string; status: ParentCoil['status'];
  source_receiving_draft_id: string | null; created_at: string;
};
const mapParentCoil = (row: ParentCoilRow, remainingWeightKg?: number): ParentCoil => ({
  id: row.id, coilId: row.coil_code, thicknessMm: String(row.thickness_mm), widthMm: String(row.width_mm),
  originalWeightKg: String(row.original_weight_kg),
  remainingWeightKg: String(remainingWeightKg ?? row.original_weight_kg),
  status: row.status, sourceReceivingDraftId: row.source_receiving_draft_id, createdAt: row.created_at,
});
export class SlittingRepository {
  async listAvailableCoils(): Promise<ParentCoil[]> { return this.listParentCoils(true); }
  async listParentCoils(availableOnly = false): Promise<ParentCoil[]> {
    let query = supabase.from('parent_coils')
      .select('id,coil_code,thickness_mm,width_mm,original_weight_kg,status,source_receiving_draft_id,created_at,big_slitting_operations!big_slitting_operations_parent_coil_id_fkey(id,big_slitting_children(weight_kg,is_deleted))')
      .eq('is_deleted', false).order('created_at', { ascending: false });
    if (availableOnly) query = query.eq('status', 'available');
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((raw) => {
      const row = raw as unknown as ParentCoilRow & { big_slitting_operations?: Array<{ big_slitting_children?: Array<{ weight_kg: number | string; is_deleted: boolean }> }> };
      const operation = row.big_slitting_operations?.[0];
      const used = (operation?.big_slitting_children ?? []).filter((child) => !child.is_deleted)
        .reduce((sum, child) => sum + Number(child.weight_kg), 0);
      return mapParentCoil(row, Math.max(0, Number(row.original_weight_kg) - used));
    });
  }
  async postReceivingDraft(id: string): Promise<string> {
    const { data, error } = await supabase.rpc('post_receiving_draft', { p_receiving_draft_id: id });
    if (error) throw error;
    if (!data) throw new Error('Receiving entry was not posted as a parent coil.');
    return data as string;
  }
  async createOperation(input: CreateBigSlittingInput): Promise<string> {
    const { data, error } = await supabase.rpc('add_big_slitting_children', {
      p_operation_date: input.operationDate,
      p_reference: input.reference,
      p_parent_coil_id: input.parentCoilId,
      p_children: input.children.map((child) => ({
        child_code: child.childCode, child_type: child.childType,
        width_mm: child.widthMm, weight_kg: child.weightKg,
      })),
      p_remarks: input.remarks,
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('Big Slitting children were not saved.');
    return data as string;
  }
  async completeOperation(id: string): Promise<void> {
    const { error } = await supabase.rpc('complete_big_slitting_operation', { p_operation_id: id });
    if (error) throw error;
  }
  async listOperations(): Promise<BigSlittingOperation[]> {
    const { data, error } = await supabase.from('big_slitting_operations')
      .select('id,operation_date,reference,parent_coil_id,remarks,created_at,status,completed_at,is_deleted,parent:parent_coils!big_slitting_operations_parent_coil_id_fkey(coil_code,width_mm,thickness_mm,original_weight_kg),big_slitting_children(id,child_code,child_type,width_mm,weight_kg,status,created_at,is_deleted)')
      .eq('is_deleted', false).order('operation_date', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((raw) => {
      const row = raw as unknown as Record<string, any>;
      const parent = (Array.isArray(row.parent) ? row.parent[0] : row.parent) ?? {};
      const children = ((row.big_slitting_children ?? []) as Record<string, any>[])
        .filter((child) => !child.is_deleted)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .map((child) => ({
          id: String(child.id), childCode: String(child.child_code), childType: child.child_type as 'coil' | 'waste',
          widthMm: String(child.width_mm), weightKg: String(child.weight_kg),
          status: child.status as 'available' | 'recorded' | 'consumed', createdAt: String(child.created_at),
        }));
      const totalChildWeight = children.reduce((sum, child) => sum + Number(child.weightKg), 0);
      const originalWeight = Number(parent.original_weight_kg ?? 0);
      return {
        id: String(row.id), operationDate: String(row.operation_date), reference: row.reference as string | null,
        parentCoilId: String(row.parent_coil_id), parentCoilCode: String(parent.coil_code ?? '—'),
        parentWidthMm: String(parent.width_mm ?? 0), parentThicknessMm: String(parent.thickness_mm ?? 0),
        originalWeightKg: String(originalWeight), remainingWeightKg: String(Math.max(0, originalWeight - totalChildWeight)),
        totalChildWeightKg: String(totalChildWeight), status: row.status as 'in_progress' | 'completed',
        completedAt: row.completed_at as string | null, remarks: row.remarks as string | null, createdAt: String(row.created_at),
        children,
        outputs: children.map((child) => ({ id: child.id, coilId: child.childCode, widthMm: child.widthMm, weightKg: child.weightKg, childType: child.childType })),
      };
    });
  }
}
