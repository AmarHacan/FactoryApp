/**
 * Edit process records (EDT-001; process-edit FRD FR-EDT-002–007; DEC-075): what the record screens, the edit forms,
 * history and Activity show. One log for every process card (process_edit_log, PROP-050); each process adds its fields.
 * Pure; the app's only write is the process's edit function.
 */
import { formatDateTime, formatDecimal, formatLongDate } from '../receiving/services/receiving-format.ts';
import type { TextKey } from '../../i18n/en.ts';
import { english, type Translate } from '../../i18n/text.ts';

type Language = Translate['language'];

/** The cards that have an edit (G1). */
export type EditCard = 'big_slitting' | 'washing' | 'cold_rolling' | 'small_slitting' | 'pipe_making';

/** The record screen of each card that has one (Activity opens it). */
export const RECORD_ROUTE: Partial<Record<EditCard, string>> = {
  washing: '/washing-coil', big_slitting: '/big-slitting-operation', cold_rolling: '/rolling-coil',
  small_slitting: '/small-slitting-operation', pipe_making: '/pipe-bundle',
};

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
  if (field.endsWith('_date') && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return formatLongDate(raw, language);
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

// Big slitting · one slitting (FR-EDT-003; G3, G4): per line the ID, width and kg (coil and waste lines); the slitting's
// date, reference and remarks. A coil already washed or used later is locked.
export const BS_FIELDS = ['operation_date', 'reference', 'remarks'] as const;
export type BsField = (typeof BS_FIELDS)[number];
export const BS_LINE_FIELDS = ['child_code', 'width_mm', 'weight_kg'] as const;
export type BsLineField = (typeof BS_LINE_FIELDS)[number];
export interface BsLine { id: string; type: 'coil' | 'waste'; locked: boolean; child_code: string; width_mm: string; weight_kg: string }
export interface BsForm { operation_date: string; reference: string; remarks: string; lines: BsLine[] }

export interface BsSource {
  operationDate: string; reference: string | null; remarks: string | null;
  children: { id: string; childCode: string; childType: 'coil' | 'waste'; widthMm: string; weightKg: string; locked: boolean }[];
}
export const bsFormFrom = (op: BsSource): BsForm => ({
  operation_date: op.operationDate, reference: op.reference ?? '', remarks: op.remarks ?? '',
  lines: op.children.map((child) => ({ id: child.id, type: child.childType, locked: child.locked, child_code: child.childCode,
    width_mm: formatDecimal(child.widthMm, false), weight_kg: formatDecimal(child.weightKg, false) })),
});

/** The slitting's changes (line changes carry the line id and its ID after the edit). */
export function bsChanges(before: BsForm, form: BsForm, parentCode = ''): EditChange[] {
  const changes: EditChange[] = BS_FIELDS.filter((field) => before[field].trim() !== form[field].trim())
    .map((field) => ({ lineId: null, code: parentCode, field, old: before[field].trim() || null, new: form[field].trim() || null }));
  for (const line of form.lines) {
    const old = before.lines.find((item) => item.id === line.id);
    if (!old) continue;
    for (const field of BS_LINE_FIELDS) {
      const [a, b] = [old[field].trim(), line[field].trim()];
      if (field === 'child_code' ? a === b : sameNumber(a, b)) continue;
      changes.push({ lineId: line.id, code: line.child_code.trim(), field, old: a || null, new: b || null });
    }
  }
  return changes;
}

/** What edit_big_slitting gets: the slitting's fields and {lines: [{id, field: value}]}. */
export function bsPayload(changes: readonly EditChange[]): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const lines = new Map<string, Record<string, string>>();
  for (const change of changes) {
    if (change.lineId) lines.set(change.lineId, { ...(lines.get(change.lineId) ?? { id: change.lineId }), [change.field]: change.new ?? '' });
    else payload[change.field] = change.new ?? '';
  }
  if (lines.size) payload.lines = [...lines.values()];
  return payload;
}

/** The kg difference of the slit coils (stock moves by it; waste is not stock). */
export function bsStockDiffKg(before: BsForm, changes: readonly EditChange[]): number {
  return changes.filter((change) => change.field === 'weight_kg' && before.lines.find((line) => line.id === change.lineId)?.type === 'coil')
    .reduce((sum, change) => Math.round((sum + Number(change.new) - Number(change.old)) * 1000) / 1000, 0);
}

/** IDs used twice in the form (case and spaces ignored). */
export function duplicateIds(codes: readonly string[]): Set<string> {
  const seen = new Map<string, number>();
  for (const code of codes) { const key = code.trim().toLowerCase(); if (key) seen.set(key, (seen.get(key) ?? 0) + 1); }
  return new Set([...seen].filter(([, n]) => n > 1).map(([key]) => key));
}
export const bsDuplicateIds = (form: BsForm) => duplicateIds(form.lines.map((line) => line.child_code));

/** The database refused an ID that is taken (23505). */
export const isIdTaken = (error: unknown) => (error as { code?: string } | null)?.code === '23505';

// Cold rolling · one rolled coil (FR-EDT-003; G3): actual thickness, width out, kg out, start and finish while the coil is
// not small slit; reference and remarks always.
export const CR_FIELDS = ['actual_thickness_mm', 'width_out_mm', 'weight_out_kg', 'started_at', 'finished_at', 'reference', 'remarks'] as const;
export type CrField = (typeof CR_FIELDS)[number];
/** Locked once Small slitting took the coil. */
export const CR_LOCKED: readonly CrField[] = ['actual_thickness_mm', 'width_out_mm', 'weight_out_kg', 'started_at', 'finished_at'];
export type CrForm = Record<CrField, string>;
export interface CrSource {
  actualThicknessMm: string | null; widthOutMm: string | null; weightOutKg: string | null; startedAt: string; finishedAt: string | null;
  reference: string | null; remarks: string | null;
}
const iso = (value: string | null) => (value ? new Date(value).toISOString() : '');
const num = (value: string | null) => (value === null ? '' : formatDecimal(value, false));
export const crFormFrom = (run: CrSource): CrForm => ({
  actual_thickness_mm: num(run.actualThicknessMm), width_out_mm: num(run.widthOutMm), weight_out_kg: num(run.weightOutKg),
  started_at: iso(run.startedAt), finished_at: iso(run.finishedAt), reference: run.reference ?? '', remarks: run.remarks ?? '',
});

/** Only the fields that differ: numbers by value, times to the minute, text trimmed. */
export function crChanges(before: CrForm, form: CrForm, code = ''): EditChange[] {
  return CR_FIELDS.filter((field) => {
    const [a, b] = [before[field].trim(), form[field].trim()];
    if (field.endsWith('_at')) return !sameMinute(a, b);
    if (field === 'reference' || field === 'remarks') return a !== b;
    return !sameNumber(a, b);
  }).map((field) => ({ lineId: null, code, field, old: before[field].trim() || null, new: form[field].trim() || null }));
}

// Small slitting · one slitting (FR-EDT-003; G3, G4): per line the ID, width (strips only; waste has none) and kg; the
// slitting's date, reference and remarks. A strip on a pipe machine or used is locked.
export const SS_FIELDS = BS_FIELDS;
export const SS_LINE_FIELDS = ['code', 'width_mm', 'weight_kg'] as const;
export type SsLineField = (typeof SS_LINE_FIELDS)[number];
export interface SsLine { id: string; type: 'strip' | 'waste'; locked: boolean; code: string; width_mm: string; weight_kg: string }
export interface SsForm { operation_date: string; reference: string; remarks: string; lines: SsLine[] }
export interface SsSource {
  operationDate: string; reference: string | null; remarks: string | null;
  outputs: { id: string; code: string; outputType: 'strip' | 'waste'; widthMm: string | null; weightKg: string; locked: boolean }[];
}
export const ssFormFrom = (op: SsSource): SsForm => ({
  operation_date: op.operationDate, reference: op.reference ?? '', remarks: op.remarks ?? '',
  lines: op.outputs.map((out) => ({ id: out.id, type: out.outputType, locked: out.locked, code: out.code,
    width_mm: num(out.widthMm), weight_kg: formatDecimal(out.weightKg, false) })),
});

/** The slitting's changes (line changes carry the line id and its ID after the edit; waste lines have no width). */
export function ssChanges(before: SsForm, form: SsForm, coilCode = ''): EditChange[] {
  const changes: EditChange[] = SS_FIELDS.filter((field) => before[field].trim() !== form[field].trim())
    .map((field) => ({ lineId: null, code: coilCode, field, old: before[field].trim() || null, new: form[field].trim() || null }));
  for (const line of form.lines) {
    const old = before.lines.find((item) => item.id === line.id);
    if (!old) continue;
    for (const field of SS_LINE_FIELDS) {
      if (field === 'width_mm' && line.type === 'waste') continue;
      const [a, b] = [old[field].trim(), line[field].trim()];
      if (field === 'code' ? a === b : sameNumber(a, b)) continue;
      changes.push({ lineId: line.id, code: line.code.trim(), field, old: a || null, new: b || null });
    }
  }
  return changes;
}

/** The kg difference of the strips (stock moves by it; waste is not stock). */
export function ssStockDiffKg(before: SsForm, changes: readonly EditChange[]): number {
  return changes.filter((change) => change.field === 'weight_kg' && before.lines.find((line) => line.id === change.lineId)?.type === 'strip')
    .reduce((sum, change) => Math.round((sum + Number(change.new) - Number(change.old)) * 1000) / 1000, 0);
}

/** The total kg of all lines in the form (the save's weight rule compares it with the coil's kg in). */
export const ssTotalKg = (form: SsForm) => form.lines.reduce((sum, line) => Math.round((sum + (Number(line.weight_kg) || 0)) * 1000) / 1000, 0);

// Pipe making · one bundle (FR-EDT-003, 008; G3): pipes and kg (weight per pipe follows). A bundle with pipes on a
// dispatch or locked to an order is locked; the database checks the order locks.
export const PM_FIELDS = ['pipes_qty', 'weight_kg'] as const;
export type PmField = (typeof PM_FIELDS)[number];
export type PmForm = Record<PmField, string>;
export const pmFormFrom = (bundle: { pipes: number; weightKg: string }): PmForm => ({
  pipes_qty: String(bundle.pipes), weight_kg: formatDecimal(bundle.weightKg, false),
});

/** Only the fields that differ, numbers by value. */
export function pmChanges(before: PmForm, form: PmForm, code = ''): EditChange[] {
  return PM_FIELDS.filter((field) => !sameNumber(before[field].trim(), form[field].trim()))
    .map((field) => ({ lineId: null, code, field, old: before[field].trim() || null, new: form[field].trim() || null }));
}
