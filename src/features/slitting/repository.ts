import { supabase } from '@/src/lib/supabase';
import type { BigSlittingOperation, CreateBigSlittingInput, InventoryCoil } from './models';

type CoilRow = { id: string; coil_id: string; thickness_mm: number | string; width_mm: number | string; weight_kg: number | string; status: 'available' | 'consumed'; source_receiving_draft_id: string | null; parent_coil_id: string | null; root_coil_id: string | null; received_at: string | null; created_at: string };
const mapCoil = (row: CoilRow): InventoryCoil => ({ id: row.id, coilId: row.coil_id, thicknessMm: String(row.thickness_mm), widthMm: String(row.width_mm), weightKg: String(row.weight_kg), status: row.status, sourceReceivingDraftId: row.source_receiving_draft_id, parentCoilId: row.parent_coil_id, rootCoilId: row.root_coil_id, receivedAt: row.received_at, createdAt: row.created_at });

export class SlittingRepository {
  async listAvailableCoils(): Promise<InventoryCoil[]> {
    return this.listInventoryCoils(true);
  }
  async listInventoryCoils(availableOnly = false): Promise<InventoryCoil[]> {
    let query = supabase.from('inventory_coils').select('id,coil_id,thickness_mm,width_mm,weight_kg,status,source_receiving_draft_id,parent_coil_id,root_coil_id,received_at,created_at').order('received_at', { ascending: false }).order('created_at', { ascending: false });
    if (availableOnly) query = query.eq('status', 'available');
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((row) => mapCoil(row as CoilRow));
  }
  async postReceivingDraft(receivingDraftId: string): Promise<string> {
    const { data, error } = await supabase.rpc('post_receiving_draft', { p_receiving_draft_id: receivingDraftId });
    if (error) throw error;
    if (!data) throw new Error('Inventory posting did not return a coil ID.');
    return data as string;
  }
  async createOperation(input: CreateBigSlittingInput): Promise<string> {
    const { data, error } = await supabase.rpc('create_big_slitting', {
      p_operation_date: input.operationDate, p_reference: input.reference,
      p_parent_coil_id: input.parentCoilId,
      p_outputs: input.outputs.map((item) => ({ coil_id: item.coilId, width_mm: item.widthMm, weight_kg: item.weightKg })),
      p_trim_width_mm: input.trimWidthMm || '0', p_trim_weight_kg: input.trimWeightKg || '0',
      p_remarks: input.remarks, p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    if (!data) throw new Error('Big Slitting operation was not saved.');
    return data as string;
  }
  async listOperations(): Promise<BigSlittingOperation[]> {
    const { data, error } = await supabase.from('big_slitting_operations')
      .select('id,operation_date,reference,parent_coil_id,input_weight_kg,child_output_weight_kg,trim_width_mm,trim_weight_kg,variance_kg,remarks,created_at,big_slitting_outputs(id,coil_id,width_mm,weight_kg)')
      .order('operation_date', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((raw) => {
      const row = raw as unknown as Record<string, unknown>;
      const outputs = (row.big_slitting_outputs ?? []) as Array<Record<string, unknown>>;
      return {
        id: String(row.id), operationDate: String(row.operation_date), reference: row.reference as string | null,
        parentCoilId: String(row.parent_coil_id), inputWeightKg: String(row.input_weight_kg),
        childOutputWeightKg: String(row.child_output_weight_kg), trimWidthMm: String(row.trim_width_mm),
        trimWeightKg: String(row.trim_weight_kg), varianceKg: String(row.variance_kg),
        remarks: row.remarks as string | null, createdAt: String(row.created_at),
        outputs: outputs.map((item) => ({ id: String(item.id), coilId: String(item.coil_id), widthMm: String(item.width_mm), weightKg: String(item.weight_kg) })),
      };
    });
  }
}
