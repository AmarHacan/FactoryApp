import type { CreateReceivingDraftInput, ReceivingDraft, ReceivingDraftAuditEvent, UpdateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingRepository } from '@/src/features/receiving/repositories/receiving.repository';
import { validateReceivingDraft } from '@/src/features/receiving/services/receiving-validation';
export class ReceivingValidationException extends Error {
  constructor(public readonly errors: string[]) { super('Receiving draft validation failed.'); this.name = 'ReceivingValidationException'; }
}
export class ReceivingService {
  constructor(private readonly repository: ReceivingRepository) {}
  listDrafts(): Promise<ReceivingDraft[]> { return this.repository.listDrafts(); }
  listAuditEvents(draftId: string): Promise<ReceivingDraftAuditEvent[]> { return this.repository.listAuditEvents(draftId); }
  async createDraft(input: CreateReceivingDraftInput): Promise<ReceivingDraft> {
    const errors = validateReceivingDraft(input);
    if (errors.length) throw new ReceivingValidationException(errors);
    return this.repository.createDraft({ ...input, coilId: input.coilId.trim(), id: createClientDraftId(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), createdBy: '' });
  }
  async updateDraft(input: UpdateReceivingDraftInput): Promise<ReceivingDraft> {
    const { id, ...values } = input; const errors = validateReceivingDraft(values);
    if (errors.length) throw new ReceivingValidationException(errors);
    return this.repository.updateDraft({ ...values, id, coilId: values.coilId.trim() });
  }
  deleteDraft(id: string): Promise<void> { return this.repository.deleteDraft(id); }
}
function createClientDraftId(): string { return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
