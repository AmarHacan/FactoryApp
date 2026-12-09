import { english, type Language, type TextKey, type Translate } from '../../../i18n/text.ts';
import { formatDecimal, formatLongDate } from './receiving-format.ts';

/**
 * Edit a received coil (REC-001, docs/25 FR-REC-025–031). The database decides (edit_received_coil, PROP-046); these are
 * the form's changes, locks and words. Free of React and Supabase so receiving-edit.test.mjs tests them.
 */

/** The form fields, in the order the database logs them (receiving_edit_fields()). */
export const EDIT_FIELDS = ['coilId', 'thicknessMm', 'widthMm', 'weightKg', 'entryDate', 'source', 'biltyNumber', 'certificationReference'] as const;
export type EditField = typeof EDIT_FIELDS[number];
export type EditForm = Record<EditField, string>;
export const DB_FIELD: Record<EditField, string> = {
  coilId: 'coil_id', thicknessMm: 'thickness_mm', widthMm: 'width_mm', weightKg: 'weight_kg', entryDate: 'entry_date',
  source: 'source', biltyNumber: 'bilty_number', certificationReference: 'certification_reference',
};
const FROM_DB = Object.fromEntries(Object.entries(DB_FIELD).map(([app, db]) => [db, app])) as Record<string, EditField>;
export const FIELD_NAME: Record<EditField, TextKey> = {
  coilId: 'recEdit.field.coilId', thicknessMm: 'recEdit.field.thickness', widthMm: 'recEdit.field.width', weightKg: 'recEdit.field.weight',
  entryDate: 'recEdit.field.date', source: 'recEdit.field.source', biltyNumber: 'recEdit.field.bilty',
  certificationReference: 'recEdit.field.certificate',
};
/** E2: locked once the coil is big slit (in slitting or used up). */
export const SIZE_FIELDS: readonly EditField[] = ['coilId', 'thicknessMm', 'widthMm', 'weightKg'];
const NUMBER_FIELDS: readonly EditField[] = ['thicknessMm', 'widthMm', 'weightKg'];

export interface EditSource {
  coilId: string; thicknessMm: string; widthMm: string; weightKg: string; entryDate: string;
  source: string | null; biltyNumber: string | null; certificationReference: string | null;
}
export const formFrom = (coil: EditSource): EditForm => ({
  coilId: coil.coilId, thicknessMm: formatDecimal(coil.thicknessMm, false), widthMm: formatDecimal(coil.widthMm, false),
  weightKg: formatDecimal(coil.weightKg, false), entryDate: coil.entryDate, source: coil.source ?? '', biltyNumber: coil.biltyNumber ?? '',
  certificationReference: coil.certificationReference ?? '',
});

/** "8105.000" and "8105" are the same weight; references compare trimmed. */
function same(field: EditField, a: string, b: string): boolean {
  if (NUMBER_FIELDS.includes(field)) {
    const x = Number(a.trim()); const y = Number(b.trim());
    return a.trim() !== '' && b.trim() !== '' && Number.isFinite(x) && x === y;
  }
  return a.trim() === b.trim();
}

export interface Change { field: EditField; old: string; new: string }
/** The fields that differ from the stored coil, in log order. */
export function changesOf(before: EditForm, after: EditForm): Change[] {
  return EDIT_FIELDS.filter((field) => !same(field, before[field], after[field]))
    .map((field) => ({ field, old: before[field].trim(), new: after[field].trim() }));
}
/** The RPC's p_changes: database names, only changed fields; an emptied reference is sent as "" (the database clears it). */
export const toChanges = (changes: Change[]): Record<string, string> =>
  Object.fromEntries(changes.map((change) => [DB_FIELD[change.field], change.new]));

/** New − old kg, in grams to avoid float error; null when the weight didn't change or isn't a number. */
export function stockDiffKg(changes: Change[]): number | null {
  const weight = changes.find((change) => change.field === 'weightKg');
  if (!weight) return null;
  const grams = (value: string) => Math.round(Number(value) * 1000);
  if (!Number.isFinite(Number(weight.old)) || !Number.isFinite(Number(weight.new))) return null;
  return (grams(weight.new) - grams(weight.old)) / 1000;
}

/** A value as the screens show it: "8,105 kg", "2.8 mm", "20 Nov 2026", "—" for an empty reference. */
export function showValue(field: EditField, value: string | null, language: Language = 'en'): string {
  const text = (value ?? '').trim();
  if (!text) return '—';
  if (field === 'weightKg') return `${formatDecimal(text)} kg`;
  if (field === 'thicknessMm') return `${formatDecimal(text)} mm`;
  if (field === 'widthMm') return `${formatDecimal(text, false)} mm`;
  if (field === 'entryDate') return /^\d{4}-\d{2}-\d{2}$/.test(text) ? formatLongDate(text, language) : text;
  return text;
}

/** One change as a line: "weight 8,105 → 8,150 kg". */
export function changeLine(change: { field: EditField; old: string | null; new: string | null }, t: Translate = english, language: Language = 'en'): string {
  return t('recEdit.change', { field: t(FIELD_NAME[change.field]), old: showValue(change.field, change.old, language),
    new: showValue(change.field, change.new, language) });
}

/** The toast (FR-REC-028): one change spelled out, more counted. */
export function savedToast(coil: string, changes: Change[], t: Translate = english, language: Language = 'en'): string {
  return changes.length === 1
    ? t('recEdit.toast.one', { coil, change: changeLine(changes[0] as Change, t, language) })
    : t('recEdit.toast.many', { coil, n: changes.length });
}

/** Database rows ({field, old, new} with database names) → changes; unknown fields are skipped. */
export function fromDbChanges(rows: unknown): { field: EditField; old: string | null; new: string | null }[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    const value = row as Record<string, unknown>;
    const field = FROM_DB[String(value.field)];
    return field ? [{ field, old: value.old == null ? null : String(value.old), new: value.new == null ? null : String(value.new) }] : [];
  });
}

export interface CoilEdit { id: string; at: string; by: string | null; reason: string; changes: ReturnType<typeof fromDbChanges> }
export interface CoilHistory { receivedBy: string | null; receivedAt: string | null; slitOn: string | null; edits: CoilEdit[] }
export function toHistory(data: unknown): CoilHistory | null {
  if (!data || typeof data !== 'object') return null;
  const h = data as Record<string, unknown>;
  const text = (value: unknown) => (value == null ? null : String(value));
  return {
    receivedBy: text(h.received_by), receivedAt: text(h.received_at), slitOn: text(h.slit_on),
    edits: (Array.isArray(h.edits) ? h.edits : []).map((edit: Record<string, unknown>) => ({
      id: String(edit.edit_id), at: String(edit.at), by: text(edit.by), reason: String(edit.reason ?? ''), changes: fromDbChanges(edit.changes),
    })),
  };
}

/** The edit's database refusals the form explains in place. */
export const isSizeLocked = (error: unknown) => (error as { code?: string } | null)?.code === 'REC01';
export const isIdTaken = (error: unknown) => {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === '23505' || /Coil ID already exists/i.test(e?.message ?? '');
};
