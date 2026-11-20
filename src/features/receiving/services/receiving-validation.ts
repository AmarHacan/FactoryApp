import type { CreateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';

export type ReceivingField = 'thicknessMm' | 'widthMm' | 'weightKg' | 'entryDate';
export type ReceivingFieldErrors = Partial<Record<ReceivingField, string>>;

/** Field order drives the "first problem" label on the Review button (FR-REC-018). */
export const receivingFieldOrder: readonly ReceivingField[] = ['thicknessMm', 'widthMm', 'weightKg', 'entryDate'];
export const receivingFieldNames: Record<ReceivingField, string> = {
  thicknessMm: 'thickness', widthMm: 'width', weightKg: 'weight', entryDate: 'entry date',
};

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

/** Positive decimal with at most 3 decimals, matching numeric(12,3)/numeric(18,3) columns. */
export function isPositiveDecimal(value: string): boolean {
  const trimmed = value.trim();
  return /^\d+(\.\d{1,3})?$/.test(trimmed) && Number(trimmed) > 0;
}

function measurementError(value: string, example: string): string | undefined {
  if (!value.trim()) return 'Required';
  if (!isPositiveDecimal(value)) return `Use a number above 0 with up to 3 decimals, e.g. ${example}`;
  return undefined;
}

export function validateReceivingFields(input: Pick<CreateReceivingDraftInput, ReceivingField>): ReceivingFieldErrors {
  const errors: ReceivingFieldErrors = {};
  const thickness = measurementError(input.thicknessMm, '2.8');
  const width = measurementError(input.widthMm, '1250');
  const weight = measurementError(input.weightKg, '8105');
  if (thickness) errors.thicknessMm = thickness;
  if (width) errors.widthMm = width;
  if (weight) errors.weightKg = weight;
  if (!isValidCalendarDate(input.entryDate)) errors.entryDate = 'Pick the date the coil arrived.';
  return errors;
}

/** Disabled-button label naming the first problem, or null when the form is valid. */
export function firstProblemLabel(input: Pick<CreateReceivingDraftInput, ReceivingField>, errors: ReceivingFieldErrors): string | null {
  for (const field of receivingFieldOrder) {
    if (!errors[field]) continue;
    const empty = field !== 'entryDate' && !input[field].trim();
    return `${empty ? 'Enter' : 'Fix'} ${receivingFieldNames[field]} to continue`;
  }
  return null;
}
