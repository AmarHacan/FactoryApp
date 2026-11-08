import type { ReceivingDraft } from '@/src/features/receiving/models/receiving-draft';
/** Persistence contract. The Supabase adapter waits for approved schema and RLS migration. */
export interface ReceivingRepository {
  listDrafts(): Promise<ReceivingDraft[]>;
  createDraft(draft: ReceivingDraft): Promise<ReceivingDraft>;
}
