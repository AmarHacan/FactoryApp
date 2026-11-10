import type { ReceivingDraft, ReceivingDraftAuditEvent } from '@/src/features/receiving/models/receiving-draft';
export interface ReceivingRepository {
  listDrafts(): Promise<ReceivingDraft[]>;
  createDraft(draft: ReceivingDraft): Promise<ReceivingDraft>;
  listAuditEvents(draftId: string): Promise<ReceivingDraftAuditEvent[]>;
}
