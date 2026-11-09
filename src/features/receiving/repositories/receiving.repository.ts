import type { ReceivingDraft, ReceivingDraftAuditEvent, UpdateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';

export interface ReceivingRepository {
  listDrafts(): Promise<ReceivingDraft[]>;
  createDraft(draft: ReceivingDraft): Promise<ReceivingDraft>;
  updateDraft(draft: UpdateReceivingDraftInput): Promise<ReceivingDraft>;
  listAuditEvents(draftId: string): Promise<ReceivingDraftAuditEvent[]>;
}
