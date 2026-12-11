/**
 * Edit process records (EDT-001; process-edit FRD FR-EDT-002–007; DEC-075): what the record screens, the edit forms,
 * history and Activity show. One log for every process card (process_edit_log, PROP-050); each process adds its fields.
 * Pure; the app's only write is the process's edit function.
 */
import { formatDateTime, formatDecimal } from '../receiving/services/receiving-format.ts';
import type { TextKey } from '../../i18n/en.ts';
import { english, type Translate } from '../../i18n/text.ts';

type Language = Translate['language'];

/** The cards that have an edit (G1). */
export type EditCard = 'big_slitting' | 'washing' | 'cold_rolling' | 'small_slitting' | 'pipe_making';

/** The record screen of each card that has one (Activity opens it). */
export const RECORD_ROUTE: Partial<Record<EditCard, string>> = { washing: '/washing-coil' };

/** One changed value, with database field names (as the log keeps it). */
export interface EditChange { lineId: string | null; code: string; field: string; old: string | null; new: string | null }

export interface RecordEdit { id: string; at: string; by: string | null; reason: string; changes: EditChange[] }
export interface RecordHistory { savedBy: string | null; savedAt: string | null; edits: RecordEdit[] }

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

/** Log rows ({line_id, code, field, old, new}) → changes. */
export function toChanges(rows: unknown): EditChange[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object' && typeof (row as Record<string, unknown>).field === 'string')
    .map((row) => ({ lineId: text(row.line_id), code: String(row.code ?? ''), field: String(row.field), old: text(row.old), new: text(row.new) }));
}

/** process_record_history's answer. */
export function toRecordHistory(raw: unknown): RecordHistory | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const edits = Array.isArray(row.edits) ? row.edits as Record<string, unknown>[] : [];
  return {
    savedBy: text(row.saved_by), savedAt: text(row.saved_at),
    edits: edits.map((edit) => ({ id: String(edit.edit_id), at: String(edit.at), by: text(edit.by), reason: String(edit.reason ?? ''),
      changes: toChanges(edit.changes) })),
  };
}

/** The field's name ("kg out"); a field this app doesn't know keeps its database name. */
export function fieldName(field: string, t: Translate = english): string {
  const key = `pedit.field.${field}` as TextKey;
  const name: string | undefined = t(key);
  return name || field;
}

/** A stored value as shown: kg and mm with their unit, times in factory time, empty as "—". */
export function showValue(field: string, value: string | null, language: Language = 'en'): string {
  const raw = (value ?? '').trim();
  if (!raw) return '—';
  if (field.endsWith('_kg')) return `${formatDecimal(raw)} kg`;
  if (field.endsWith('_mm')) return `${formatDecimal(raw)} mm`;
  if (field.endsWith('_at')) return formatDateTime(raw, language);
  return raw;
}

/** "kg out 2,955 kg → 2,975 kg"; a line's change starts with the line ("CCC-B kg …") when the record has lines. */
export function changeLine(change: EditChange, t: Translate = english, language: Language = 'en'): string {
  const line = t('recEdit.change', { field: fieldName(change.field, t), old: showValue(change.field, change.old, language),
    new: showValue(change.field, change.new, language) });
  return change.lineId ? `${change.code} ${line}` : line;
}

/** The toast after a save: one change spelled out, more counted (FR-EDT-004). */
export const savedToast = (code: string, changes: EditChange[], t: Translate = english, language: Language = 'en') =>
  changes.length === 1
    ? t('recEdit.toast.one', { coil: code, change: changeLine(changes[0] as EditChange, t, language) })
    : t('recEdit.toast.many', { coil: code, n: changes.length });

/** The database refused a locked value (G3): another step used it after the form opened. */
export const isLocked = (error: unknown) => (error as { code?: string } | null)?.code === 'EDT01';

// Acid washing · one washed coil (FR-EDT-003; G3): kg out and the washed time while not rolled; reference, remarks always.
export const WASH_FIELDS = ['weight_after_kg', 'out_at', 'reference', 'remarks'] as const;
export type WashField = (typeof WASH_FIELDS)[number];
/** Locked once Cold rolling took the coil. */
export const WASH_LOCKED: readonly WashField[] = ['weight_after_kg', 'out_at'];
export type WashForm = Record<WashField, string>;

export interface WashSource { weightAfterKg: string | null; outAt: string | null; reference: string | null; remarks: string | null }

/** The form from the stored coil and wash: kg without trailing zeros, the time as ISO. */
export const washFormFrom = (coil: WashSource): WashForm => ({
  weight_after_kg: coil.weightAfterKg === null ? '' : formatDecimal(coil.weightAfterKg, false),
  out_at: coil.outAt ? new Date(coil.outAt).toISOString() : '',
  reference: coil.reference ?? '', remarks: coil.remarks ?? '',
});

const sameNumber = (a: string, b: string) => a.trim() !== '' && b.trim() !== '' && Number(a) === Number(b);
const sameMinute = (a: string, b: string) => Boolean(a && b) && Math.floor(Date.parse(a) / 60_000) === Math.floor(Date.parse(b) / 60_000);

/** Only the fields that differ: 2955 and 2955.0 are the same kg, the time to the minute, text trimmed. */
export function washChanges(before: WashForm, form: WashForm, code = ''): EditChange[] {
  return WASH_FIELDS.filter((field) => {
    const [a, b] = [before[field].trim(), form[field].trim()];
    if (field === 'weight_after_kg') return !sameNumber(a, b);
    if (field === 'out_at') return !sameMinute(a, b);
    return a !== b;
  }).map((field) => ({ lineId: null, code, field, old: before[field].trim() || null, new: form[field].trim() || null }));
}

/** What the edit function gets: {field: new value} ('' clears a reference or remarks). */
export const toPayload = (changes: readonly EditChange[]) => Object.fromEntries(changes.map((change) => [change.field, change.new ?? '']));

/** The stock difference in kg of a kg change, or null. */
export function diffKg(changes: readonly EditChange[], field: string): number | null {
  const change = changes.find((item) => item.field === field);
  if (!change) return null;
  return Math.round((Number(change.new) - Number(change.old)) * 1000) / 1000;
}
