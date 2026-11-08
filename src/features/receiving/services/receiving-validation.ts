import type { CreateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';

export type ReceivingValidationError =
  | 'coil-id-required'
  | 'thickness-invalid'
  | 'width-invalid'
  | 'weight-invalid'
  | 'entry-date-invalid';

export function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function isPositiveDecimal(value: string): boolean {
  return /^\d+(\.\d+)?$/.test(value.trim()) && Number(value) > 0;
}

export function validateReceivingDraft(input: CreateReceivingDraftInput): ReceivingValidationError[] {
  const errors: ReceivingValidationError[] = [];
  if (!input.coilId.trim()) errors.push('coil-id-required');
  if (!isPositiveDecimal(input.thicknessMm)) errors.push('thickness-invalid');
  if (!isPositiveDecimal(input.widthMm)) errors.push('width-invalid');
  if (!isPositiveDecimal(input.weightKg)) errors.push('weight-invalid');
  if (!isValidCalendarDate(input.entryDate)) errors.push('entry-date-invalid');
  return errors;
}
