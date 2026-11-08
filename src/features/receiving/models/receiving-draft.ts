import type { CoilIdSource } from '@/src/domain/receiving/coil';
export interface ReceivingDraft {
  /** Client draft identity; not the permanent database identity. */
  id: string; coilId: string; coilIdSource: CoilIdSource;
  thicknessMm: string; widthMm: string; weightKg: string; entryDate: string;
  source: string | null; biltyNumber: string | null; certificationReference: string | null;
  createdAt: string;
}
export type CreateReceivingDraftInput = Omit<ReceivingDraft, 'id' | 'createdAt'>;
