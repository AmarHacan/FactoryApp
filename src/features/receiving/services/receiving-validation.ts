import type { CreateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';
import { english, type TextKey, type Translate } from '../../../i18n/text.ts';

export type ReceivingField = 'thicknessMm' | 'widthMm' | 'weightKg' | 'entryDate';
export type ReceivingFieldErrors = Partial<Record<ReceivingField, string>>;

/** Field order drives the "first problem" label on the Review button (FR-REC-018). */
export const receivingFieldOrder: readonly ReceivingField[] = ['thicknessMm', 'widthMm', 'weightKg', 'entryDate'];
/** The field's name in the button label ("Enter width to continue"), from the text files (LNG-001). */
export const receivingFieldNames: Record<ReceivingField, TextKey> = {
  thicknessMm: 'receiving.fieldName.thicknessMm', widthMm: 'receiving.fieldName.widthMm', weightKg: 'receiving.fieldName.weightKg',
  entryDate: 'receiving.fieldName.entryDate',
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

function measurementError(value: string, example: string, t: Translate): string | undefined {
  if (!value.trim()) return t('receiving.error.required');
  if (!isPositiveDecimal(value)) return t('receiving.error.number', { example });
  return undefined;
}

/** `t`: the app language (LNG-001); English by default. */
export function validateReceivingFields(input: Pick<CreateReceivingDraftInput, ReceivingField>, t: Translate = english): ReceivingFieldErrors {
  const errors: ReceivingFieldErrors = {};
  const thickness = measurementError(input.thicknessMm, '2.8', t);
  const width = measurementError(input.widthMm, '1250', t);
  const weight = measurementError(input.weightKg, '8105', t);
  if (thickness) errors.thicknessMm = thickness;
  if (width) errors.widthMm = width;
  if (weight) errors.weightKg = weight;
  if (!isValidCalendarDate(input.entryDate)) errors.entryDate = t('receiving.error.date');
  return errors;
}

/** Disabled-button label naming the first problem, or null when the form is valid. */
export function firstProblemLabel(input: Pick<CreateReceivingDraftInput, ReceivingField>, errors: ReceivingFieldErrors,
  t: Translate = english): string | null {
  for (const field of receivingFieldOrder) {
    if (!errors[field]) continue;
    const empty = field !== 'entryDate' && !input[field].trim();
    return t(empty ? 'receiving.problem.enter' : 'receiving.problem.fix', { field: t(receivingFieldNames[field]) });
  }
  return null;
}
