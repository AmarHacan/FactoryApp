import type { CoilIdSource } from '@/src/domain/receiving/coil';

export interface ReceivingDraft {
  id: string; coilId: string; coilIdSource: CoilIdSource; thicknessMm: string; widthMm: string; weightKg: string;
  entryDate: string; source: string | null; biltyNumber: string | null; certificationReference: string | null;
  createdAt: string; updatedAt: string; createdBy: string;
}
/** coilId may be blank: the database then assigns a COIL-… ID (FR-REC-015). */
export type CreateReceivingDraftInput = Omit<ReceivingDraft, 'id' | 'coilIdSource' | 'createdAt' | 'updatedAt' | 'createdBy'>;
export interface ReceivingDraftAuditEvent {
  id: string; receivingDraftId: string; action: 'created' | 'updated' | 'deleted'; actorId: string;
  actorEmail: string | null; actorName: string | null; occurredAt: string;
  oldValues: Record<string, unknown> | null; newValues: Record<string, unknown> | null;
}

/** Parent-coil status as shown in the register. `unposted` = saved entry whose parent coil was never created. */
export type ReceivingCoilStatus = 'available' | 'reserved' | 'consumed' | 'unposted';
export interface ParentCoilLink { parentCoilId: string; receivingDraftId: string; status: Exclude<ReceivingCoilStatus, 'unposted'> }
export interface ReceivingRegisterEntry extends ReceivingDraft {
  status: ReceivingCoilStatus; parentCoilId: string | null;
  /** Opening stock (docs/39 FR-OPN-003, 011): a parent coil entered as already on the floor, with no receiving entry. */
  isOpening?: boolean;
}
export interface ReceiptMovement { occurredAt: string; quantityKg: string }
export interface ReceivingHistory { audit: ReceivingDraftAuditEvent[]; receipt: ReceiptMovement | null }
