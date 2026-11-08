/** Canonical receiving-domain types. Decimal values stay strings at the TypeScript boundary
 * to preserve PostgreSQL NUMERIC precision.
 */
export type CoilIdSource = 'user' | 'system';
export interface Coil {
  id: string; coilId: string; coilIdSource: CoilIdSource;
  thicknessMm: string; widthMm: string; weightKg: string; entryDate: string;
  source: string | null; biltyNumber: string | null; certificationReference: string | null;
  createdAt: string; updatedAt: string;
}
export interface Receipt {
  id: string; supplierId: string | null; receiptDate: string; sourceReference: string | null;
  status: 'draft' | 'posted' | 'cancelled'; createdAt: string; updatedAt: string;
}
export interface ReceiptLine {
  id: string; receiptId: string; coilId: string; materialId: string | null;
  gradeId: string | null; receivedWeightKg: string;
}
