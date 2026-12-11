import { formatDecimal } from '../receiving/services/receiving-format.ts';
import { changeLine, fromDbChanges } from '../receiving/services/receiving-edit.ts';
import { changeLine as processChangeLine, toChanges } from '../process-edit/edit-logic.ts';
import type { AccessKey } from '../access/catalog.ts';
import { english, type Translate } from '../../i18n/text.ts';

/**
 * Delete from Inventory (DEL-002, docs/44 FR-DEL-001–006, 011–013). The database decides what can go and what uses a
 * record (delete_states, delete_record, PROP-038); these are the words and states the screens show. Kept free of React
 * and Supabase so they are unit-tested in inventory-delete.test.mjs.
 */

/** The cards that delete: D1–D7 (part 1) and D8–D13 (part 2, DEL-003). Each is also the process id of its access card. */
export type DeleteCard = 'receiving' | 'big_slitting' | 'washing' | 'cold_rolling' | 'small_slitting' | 'pipe_making' | 'opening_stock'
  | 'molds' | 'gauges' | 'machines' | 'sales_orders' | 'customers' | 'dispatch';
export const DELETE_CARDS: readonly DeleteCard[] = ['receiving', 'big_slitting', 'washing', 'cold_rolling', 'small_slitting', 'pipe_making', 'opening_stock',
  'molds', 'gauges', 'machines', 'sales_orders', 'customers', 'dispatch'];
/** Part 2 (PROP-039): before that migration is applied the database refuses these cards, and the app shows no delete. */
export const PART2_CARDS: readonly DeleteCard[] = ['molds', 'gauges', 'machines', 'sales_orders', 'customers', 'dispatch'];
export const DELETE_KEY: Record<DeleteCard, AccessKey> = {
  receiving: 'receiving.delete', big_slitting: 'big_slitting.delete', washing: 'washing.delete', cold_rolling: 'cold_rolling.delete',
  small_slitting: 'small_slitting.delete', pipe_making: 'pipe_making.delete', opening_stock: 'opening_stock.delete',
  molds: 'molds.delete', gauges: 'gauges.delete', machines: 'machines.delete', sales_orders: 'sales_orders.delete',
  customers: 'customers.delete', dispatch: 'dispatch.delete',
};
/** The screen a card's Activity goes back to (Sales: the card's tab). */
export const CARD_SCREEN: Record<DeleteCard, string> = {
  receiving: '/receiving', big_slitting: '/big-slitting', washing: '/washing', cold_rolling: '/rolling', small_slitting: '/small-slitting',
  pipe_making: '/pipe-making', opening_stock: '/opening-stock', molds: '/molds', gauges: '/gauges', machines: '/manage-machines',
  sales_orders: '/sales?tab=orders', customers: '/sales?tab=customers', dispatch: '/dispatch',
};
export const isDeleteCard = (value: unknown): value is DeleteCard => DELETE_CARDS.includes(value as DeleteCard);

/** What uses a record (docs/44 "In use"); `ref` is the record that uses it, `place` a machine, dispatch or orders. */
export const USE_REASONS = ['opening', 'slit', 'in_washing', 'washed', 'in_rolling', 'rolled', 'small_slit', 'on_machine', 'bundles',
  'dispatched', 'locked', 'next_process', 'corrected', 'worked', 'gauges', 'settings_used', 'has_orders', 'order_dispatched', 'used'] as const;
export type UseReason = typeof USE_REASONS[number];
export interface InUse { reason: UseReason; ref: string; place: string | null }

/** Where the stock goes back (delete_log.effect, and `back` of a bundle row). */
export const EFFECTS = ['stock_less', 'coil_back', 'ready_to_wash', 'ready_to_roll', 'strips', 'waste', 'ready_strips', 'opening', 'removed',
  'order_cancelled', 'dispatch_cancelled'] as const;
export type Effect = typeof EFFECTS[number];

/** One Inventory row's state and the confirm dialog's facts. */
export interface RowState {
  id: string;
  canDelete: boolean;
  use: InUse | null;
  /** The record named in the dialog: the coil, the slitting's parent, the bundle. */
  label: string;
  /** The coils or strips removed with it (Big slitting, Small slitting). */
  items: string[];
  /** Receiving: the coil's kg; slittings: the waste kg; washing and rolling: the kg it goes back at; bundle: its kg. */
  kg: string | null;
  pipes: number | null;
  /** Slittings: the coil that goes back; Pipe making: strips, waste or ready_strips; customer: its code; dispatch: its challan. */
  back: string | null;
}

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
const asReason = (value: unknown): UseReason => (USE_REASONS.includes(value as UseReason) ? value as UseReason : 'used');

export function toInUse(value: unknown): InUse | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (!row.reason) return null;
  return { reason: asReason(row.reason), ref: String(row.ref ?? ''), place: text(row.place) };
}

export function toStates(rows: Record<string, unknown>[]): Map<string, RowState> {
  return new Map(rows.map((row) => {
    const use = row.reason ? toInUse({ reason: row.reason, ref: row.ref, place: row.place }) : null;
    const state: RowState = {
      id: String(row.id), canDelete: row.can_delete === true && use === null, use, label: String(row.label ?? ''),
      items: Array.isArray(row.items) ? (row.items as unknown[]).map(String) : [],
      kg: text(row.kg), pipes: row.pipes === null || row.pipes === undefined ? null : Number(row.pipes), back: text(row.back),
    };
    return [state.id, state];
  }));
}

/** The swipe bin: red Delete, grey In use; null (no swipe) without the key or before the state loaded. */
export function swipeAction(state: RowState | undefined, allowed: boolean, t: Translate = english): { label: string; danger: boolean } | null {
  if (!allowed || !state) return null;
  return state.canDelete ? { label: t('del.action'), danger: true } : { label: t('del.inUseBin'), danger: false };
}

/** DEL-USED: what uses it and where to delete first. */
export const inUseText = (use: InUse, t: Translate = english) => t(`del.use.${use.reason}`, { ref: use.ref, place: use.place ?? '' });
export const inUseTitle = (label: string, t: Translate = english) => t('del.inUse.title', { label });

const kgText = (kg: string | null) => formatDecimal(kg ?? '0');
const list = (items: string[], t: Translate) => (items.length <= 1 ? items.join('')
  : t('del.list', { list: items.slice(0, -1).join(', '), last: items[items.length - 1] ?? '' }));
const hasKg = (kg: string | null) => kg !== null && Number(kg) > 0;

/** DEL-CONFIRM: the title and what is removed and where the stock goes back; `action` when the button isn't Delete. */
export function confirmText(card: DeleteCard, state: RowState, t: Translate = english): { title: string; body: string; action?: string } {
  const label = state.label;
  switch (card) {
    case 'receiving':
      return { title: t('del.confirm.title', { label }), body: t('del.confirm.receiving', { label, kg: kgText(state.kg) }) };
    case 'big_slitting':
    case 'small_slitting': {
      const removed = hasKg(state.kg)
        ? t('del.confirm.removedWaste', { list: list(state.items, t), kg: kgText(state.kg) })
        : t('del.confirm.removed', { list: list(state.items, t) });
      return {
        title: t(card === 'big_slitting' ? 'del.confirm.title.slitting' : 'del.confirm.title.smallSlitting', { label }),
        body: `${removed} ${t('del.confirm.coilBack', { label: state.back ?? label })}`,
      };
    }
    case 'washing':
      return { title: t('del.confirm.title.washing', { label }), body: t('del.confirm.washing', { label, kg: kgText(state.kg) }) };
    case 'cold_rolling':
      return { title: t('del.confirm.title.rolling', { label }), body: t('del.confirm.rolling', { label, kg: kgText(state.kg) }) };
    case 'pipe_making': {
      const back = state.back === 'waste' ? 'del.confirm.bundle.waste' : state.back === 'ready_strips' ? 'del.confirm.bundle.last' : 'del.confirm.bundle.strips';
      return {
        title: t('del.confirm.title.bundle', { label }),
        body: `${t('del.confirm.bundle', { pipes: state.pipes ?? 0, kg: kgText(state.kg) })} ${t(back)}`,
      };
    }
    case 'opening_stock':
      return { title: t('del.confirm.title', { label }), body: t('del.confirm.opening', { label, kg: kgText(state.kg) }) };
    case 'molds':
    case 'gauges':
    case 'machines':
      return { title: t('del.confirm.title', { label }), body: t('del.confirm.settings') };
    case 'customers':
      return { title: t('del.confirm.title', { label }), body: t('del.confirm.customer', { label, code: state.back ?? '' }) };
    case 'sales_orders':
      return { title: t('del.confirm.title.order', { label }), body: t('del.confirm.order', { pipes: state.pipes ?? 0 }), action: t('del.action.cancelOrder') };
    case 'dispatch':
      return {
        title: t('del.confirm.title.dispatch', { label }), body: t('del.confirm.dispatch', { pipes: state.pipes ?? 0, challan: state.back ?? '' }),
        action: t('del.action.cancelDispatch'),
      };
  }
}

/** The toast after a delete; an order or dispatch is cancelled, not deleted. */
export const deletedNotice = (label: string, t: Translate = english, card?: DeleteCard) =>
  t(card === 'sales_orders' || card === 'dispatch' ? 'del.done.cancelled' : 'del.done', { label });

/** A reason is required (1–200 characters, FR-DEL-003). */
export const reasonOk = (reason: string) => reason.trim().length > 0 && reason.trim().length <= 200;

/** The In use refusal of a delete (SQLSTATE DEL01, reason JSON in the detail); null for any other error. */
export function inUseFromError(error: unknown): InUse | null {
  const row = error as { code?: string; details?: string } | null;
  if (row?.code !== 'DEL01' || !row.details) return null;
  try { return toInUse(JSON.parse(row.details)); } catch { return null; }
}
/** DEL02: a second phone deleted it first. */
export const isGone = (error: unknown) => (error as { code?: string } | null)?.code === 'DEL02';

// Activity (DEL-ACTIVITY, FR-DEL-013) ------------------------------------------------------------------------------------

export type ActivityFilter = 'all' | 'deleted' | 'changed';
export interface ActivityRow {
  id: string;
  at: string;
  kind: 'deleted' | 'changed';
  /** edited: a received coil's edit (REC-001, FR-REC-030; summary has draft_id and changes) or a process record's (EDT-001; record_id). */
  action: 'deleted' | 'corrected' | 'cancelled' | 'dispatch_cancelled' | 'edited';
  code: string;
  by: string | null;
  reason: string | null;
  effect: string | null;
  summary: Record<string, unknown>;
  removed: Record<string, unknown> | null;
}

export function toActivity(rows: Record<string, unknown>[]): ActivityRow[] {
  return rows.map((row): ActivityRow => ({
    id: String(row.id), at: String(row.happened_at), kind: row.kind === 'changed' ? 'changed' : 'deleted',
    action: row.action === 'corrected' || row.action === 'cancelled' || row.action === 'dispatch_cancelled' || row.action === 'edited'
      ? row.action : 'deleted',
    code: String(row.code ?? ''), by: text(row.by_name), reason: text(row.reason), effect: text(row.effect),
    summary: (row.summary && typeof row.summary === 'object' ? row.summary : {}) as Record<string, unknown>,
    removed: (row.removed && typeof row.removed === 'object' ? row.removed : null) as Record<string, unknown> | null,
  })).sort((a, b) => b.at.localeCompare(a.at));
}

export const filterActivity = (rows: ActivityRow[], filter: ActivityFilter) => (filter === 'all' ? rows : rows.filter((row) => row.kind === filter));

const num = (value: unknown) => formatDecimal(String(value ?? '0'));

/** One Activity row: "Deleted: B-1190", and "by Admin · RT-4068 back to Available coils". */
export function activityText(row: ActivityRow, t: Translate = english): { title: string; line: string } {
  const by = row.by ? t('del.activity.by', { name: row.by }) : '';
  let title: string;
  let what = '';
  if (row.action === 'edited') {
    title = t('del.activity.edited', { code: row.code });
    // A process record's edit (EDT-001) carries record_id; a received coil's (REC-001) draft_id.
    what = typeof row.summary.record_id === 'string'
      ? toChanges(row.summary.changes).map((change) => processChangeLine(change, t)).join(' · ')
      : fromDbChanges(row.summary.changes).map((change) => changeLine(change, t)).join(' · ');
  } else if (row.action === 'corrected') {
    title = t('del.activity.corrected', { code: row.code });
    what = t('del.activity.correction', { oldPipes: num(row.summary.old_pipes), newPipes: num(row.summary.new_pipes),
      oldKg: num(row.summary.old_kg), newKg: num(row.summary.new_kg) });
  } else if (row.action === 'cancelled') {
    title = t('del.activity.cancelled', { machine: row.code });
    what = row.summary.size ? String(row.summary.size) : '';
  } else if (row.action === 'dispatch_cancelled') {
    // Cancelled before PROP-039 (no delete_log row): shown as Changed.
    title = t('del.activity.cancelledRecord', { code: row.code });
    what = t('del.effect.dispatch_cancelled', { back: String(row.summary.back ?? '') });
  } else {
    const cancelled = row.effect === 'order_cancelled' || row.effect === 'dispatch_cancelled';
    title = t(cancelled ? 'del.activity.cancelledRecord' : 'del.activity.deleted', { code: row.code });
    const effect = EFFECTS.includes(row.effect as Effect) ? row.effect as Effect : null;
    if (effect) what = t(`del.effect.${effect}`, { back: String(row.summary.back ?? row.code) });
    const items = Array.isArray(row.summary.items) ? (row.summary.items as unknown[]).length : 0;
    if (items > 1) what = `${t('del.activity.items', { n: items })} · ${what}`;
  }
  return { title, line: [by, what].filter(Boolean).join(' · ') };
}

/** Rows grouped by the phone's day, newest first; `day` is the ISO date. */
export function groupByDay(rows: ActivityRow[]): { day: string; items: ActivityRow[] }[] {
  const groups: { day: string; items: ActivityRow[] }[] = [];
  for (const row of rows) {
    const date = new Date(row.at);
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(row);
    else groups.push({ day, items: [row] });
  }
  return groups;
}

const CODE_FIELDS = ['coil_code', 'child_code', 'bundle_code', 'strip_code', 'code', 'coil_id', 'movement_type'];
const KG_FIELDS = ['original_weight_kg', 'weight_after_kg', 'weight_out_kg', 'weight_kg', 'quantity_kg', 'kg', 'start_kg', 'weight_before_kg'];

/** The removed copy, one line per row: "parent_coils: RT-4071 · 5,120 kg" (tap on an Activity row). */
export function removedLines(removed: Record<string, unknown> | null): { table: string; lines: string[] }[] {
  if (!removed) return [];
  return Object.entries(removed).flatMap(([table, rows]) => {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const lines = (rows as Record<string, unknown>[]).map((row) => {
      const code = CODE_FIELDS.map((field) => row[field]).find((value) => value !== null && value !== undefined && value !== '');
      const kg = KG_FIELDS.map((field) => row[field]).find((value) => value !== null && value !== undefined);
      return [code === undefined ? null : String(code), kg === undefined ? null : `${formatDecimal(String(kg))} kg`].filter(Boolean).join(' · ') || '—';
    });
    return [{ table, lines }];
  });
}
