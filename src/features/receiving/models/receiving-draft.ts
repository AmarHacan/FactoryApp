import type { CoilIdSource } from '@/src/domain/receiving/coil';

export interface ReceivingDraft {
  id: string;
  coilId: string;
  coilIdSource: CoilIdSource;
  thicknessMm: string;
  widthMm: string;
  weightKg: string;
  entryDate: string;
  source: string | null;
  biltyNumber: string | null;
  certificationReference: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export type CreateReceivingDraftInput = Omit<ReceivingDraft, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>;
export type UpdateReceivingDraftInput = CreateReceivingDraftInput & { id: string };
export interface ReceivingDraftAuditEvent {
  id: string;
  receivingDraftId: string;
  action: 'created' | 'updated';
  actorId: string;
  actorEmail: string | null;
  actorName: string | null;
  occurredAt: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
}
