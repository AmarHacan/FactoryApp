import type { ReceivingDraft, ReceivingDraftAuditEvent, UpdateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';
export interface ReceivingRepository {
  listDrafts(): Promise<ReceivingDraft[]>;
  createDraft(draft: ReceivingDraft): Promise<ReceivingDraft>;
  updateDraft(draft: UpdateReceivingDraftInput): Promise<ReceivingDraft>;
  deleteDraft(id: string): Promise<void>;
  listAuditEvents(draftId: string): Promise<ReceivingDraftAuditEvent[]>;
}
