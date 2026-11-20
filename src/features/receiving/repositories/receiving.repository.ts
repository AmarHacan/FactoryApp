import type {
  CreateReceivingDraftInput, ParentCoilLink, ReceiptMovement, ReceivingDraft, ReceivingDraftAuditEvent,
} from '@/src/features/receiving/models/receiving-draft';

export interface ReceivingRepository {
  listDrafts(): Promise<ReceivingDraft[]>;
  listParentCoilLinks(): Promise<ParentCoilLink[]>;
  /** True when the ID (case-insensitive, trimmed) is used by a receiving entry, parent coil or child coil. */
  isCoilIdTaken(coilId: string): Promise<boolean>;
  /** Blank coilId lets the database assign a COIL-… ID. */
  createDraft(input: CreateReceivingDraftInput): Promise<ReceivingDraft>;
  /** Idempotent: returns the existing parent coil ID if the entry was already posted. */
  postDraft(draftId: string): Promise<string>;
  listAuditEvents(draftId: string): Promise<ReceivingDraftAuditEvent[]>;
  getReceiptMovement(parentCoilId: string): Promise<ReceiptMovement | null>;
}
