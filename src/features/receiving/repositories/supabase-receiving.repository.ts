import type { CoilIdSource } from '@/src/domain/receiving/coil';
import type { ReceivingDraft } from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingRepository } from '@/src/features/receiving/repositories/receiving.repository';
import { supabase } from '@/src/lib/supabase';

type ReceivingDraftRow = {
  id: string;
  coil_id: string;
  coil_id_source: CoilIdSource;
  thickness_mm: number | string;
  width_mm: number | string;
  weight_kg: number | string;
  entry_date: string;
  source: string | null;
  bilty_number: string | null;
  certification_reference: string | null;
  created_at: string;
};

function mapReceivingDraft(row: ReceivingDraftRow): ReceivingDraft {
  return {
    id: row.id,
    coilId: row.coil_id,
    coilIdSource: row.coil_id_source,
    thicknessMm: String(row.thickness_mm),
    widthMm: String(row.width_mm),
    weightKg: String(row.weight_kg),
    entryDate: row.entry_date,
    source: row.source,
    biltyNumber: row.bilty_number,
    certificationReference: row.certification_reference,
    createdAt: row.created_at,
  };
}

/** Supabase persistence adapter. RLS scopes every query to the authenticated owner. */
export class SupabaseReceivingRepository implements ReceivingRepository {
  async listDrafts(): Promise<ReceivingDraft[]> {
    const { data, error } = await supabase
      .from('receiving_drafts')
      .select('id, coil_id, coil_id_source, thickness_mm, width_mm, weight_kg, entry_date, source, bilty_number, certification_reference, created_at')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []).map((row) => mapReceivingDraft(row as ReceivingDraftRow));
  }

  async createDraft(draft: ReceivingDraft): Promise<ReceivingDraft> {
    const { data, error } = await supabase
      .from('receiving_drafts')
      .insert({
        ...(draft.coilIdSource === 'user' ? { coil_id: draft.coilId } : {}),
        coil_id_source: draft.coilIdSource,
        thickness_mm: draft.thicknessMm,
        width_mm: draft.widthMm,
        weight_kg: draft.weightKg,
        entry_date: draft.entryDate,
        source: draft.source,
        bilty_number: draft.biltyNumber,
        certification_reference: draft.certificationReference,
      })
      .select('id, coil_id, coil_id_source, thickness_mm, width_mm, weight_kg, entry_date, source, bilty_number, certification_reference, created_at')
      .single();

    if (error) throw error;
    if (!data) throw new Error('Supabase did not return the saved receiving draft.');
    return mapReceivingDraft(data as ReceivingDraftRow);
  }
}
