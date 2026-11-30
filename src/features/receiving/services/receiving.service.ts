import type {
  CreateReceivingDraftInput, ReceivingDraft, ReceivingHistory, ReceivingRegisterEntry,
} from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingRepository } from '@/src/features/receiving/repositories/receiving.repository';
import { validateReceivingFields } from '@/src/features/receiving/services/receiving-validation';

export class ReceivingValidationException extends Error {
  constructor(public readonly errors: string[]) { super('Receiving entry validation failed.'); this.name = 'ReceivingValidationException'; }
}
export class DuplicateCoilIdError extends Error {
  constructor() { super('This coil ID already exists. Use a different ID.'); this.name = 'DuplicateCoilIdError'; }
}
/** The entry was saved but posting failed; it shows as "Not finished" and can be finished from the register. */
export class ReceivingPostError extends Error {
  constructor(public readonly draft: ReceivingDraft, cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Posting failed.');
    this.name = 'ReceivingPostError';
  }
}
export interface ReceivedCoil { draft: ReceivingDraft; parentCoilId: string }

function isDuplicateError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : typeof error === 'object' && error ? JSON.stringify(error) : String(error);
  return /23505|coil_id_ci_uidx|duplicate key|Coil ID already exists/i.test(text);
}

export class ReceivingService {
  constructor(private readonly repository: ReceivingRepository) {}

  async listRegister(): Promise<ReceivingRegisterEntry[]> {
    const [drafts, links, opening] = await Promise.all([
      this.repository.listDrafts(), this.repository.listParentCoilLinks(), this.repository.listOpeningCoils?.() ?? Promise.resolve([]),
    ]);
    const byDraft = new Map(links.map((link) => [link.receivingDraftId, link]));
    const received: ReceivingRegisterEntry[] = drafts.map((draft) => {
      const link = byDraft.get(draft.id);
      return { ...draft, status: link?.status ?? 'unposted', parentCoilId: link?.parentCoilId ?? null };
    });
    // Opening stock coils sit with the received ones, newest first (docs/39 OS-REC-COIL-LIVE).
    // Same order as the receiving list itself: entry date, then time saved, newest first.
    return [...received, ...opening].sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Save and post in one user action (FR-REC-013, app-side until PROP-006).
   * Posting is idempotent, so it is retried once; if it still fails the entry is reported as not finished.
   */
  async receiveCoil(input: CreateReceivingDraftInput): Promise<ReceivedCoil> {
    const errors = validateReceivingFields(input);
    if (Object.keys(errors).length) throw new ReceivingValidationException(Object.values(errors));
    const coilId = input.coilId.trim();
    if (coilId && await this.repository.isCoilIdTaken(coilId)) throw new DuplicateCoilIdError();
    let draft: ReceivingDraft;
    try {
      draft = await this.repository.createDraft({ ...input, coilId });
    } catch (error) {
      if (isDuplicateError(error)) throw new DuplicateCoilIdError();
      throw error;
    }
    try {
      return { draft, parentCoilId: await this.postWithRetry(draft.id) };
    } catch (error) {
      throw new ReceivingPostError(draft, error);
    }
  }

  finishReceiving(draftId: string): Promise<string> { return this.postWithRetry(draftId); }

  isCoilIdTaken(coilId: string): Promise<boolean> {
    return coilId.trim() ? this.repository.isCoilIdTaken(coilId) : Promise.resolve(false);
  }

  async getHistory(entry: Pick<ReceivingRegisterEntry, 'id' | 'parentCoilId'>): Promise<ReceivingHistory> {
    const [audit, receipt] = await Promise.all([
      this.repository.listAuditEvents(entry.id),
      entry.parentCoilId ? this.repository.getReceiptMovement(entry.parentCoilId) : Promise.resolve(null),
    ]);
    return { audit, receipt };
  }

  private async postWithRetry(draftId: string): Promise<string> {
    try {
      return await this.repository.postDraft(draftId);
    } catch {
      return this.repository.postDraft(draftId);
    }
  }
}
