/**
 * Notifications (docs/43 FR-NTF-001, 004–006, 011; NTF-002): the saved messages N1–N11 behind the Home bell. The
 * database writes one row per person per event with its kind and figures (PROP-033); the text is built here, on the
 * phone, in the app language. No money is ever in a message (FR-NTF-003).
 */
import { dayMonth, type Translate } from '../../i18n/text.ts';
import { formatDecimal } from '../receiving/services/receiving-format.ts';

export const NOTICE_KINDS = [
  'order_submitted', 'order_resubmitted', 'order_approved', 'order_sent_back', 'order_rejected', 'dispatch_ready',
  'short_order_new', 'short_order_filled', 'order_dispatched', 'pipes_taken', 'order_closed_short',
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
/** Which audience a message was written for (params.to): the order's creator, Dispatch Ready or Short orders. */
export type NoticeTo = 'owner' | 'dispatch' | 'short_orders' | null;

export interface Notice {
  id: string;
  kind: NoticeKind;
  orderId: string | null;
  dispatchId: string | null;
  params: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

/** The list keeps 30 days (FR-NTF-002). */
export const KEEP_DAYS = 30;
export const keepSince = (now: Date) => new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000);

const isKind = (value: unknown): value is NoticeKind => (NOTICE_KINDS as readonly unknown[]).includes(value);

/** A saved row as a Notice; null for a kind this version of the app doesn't know (a later OTA may add kinds). */
export function toNotice(row: Record<string, unknown>): Notice | null {
  if (!isKind(row.kind)) return null;
  const params = row.params && typeof row.params === 'object' && !Array.isArray(row.params) ? row.params as Record<string, unknown> : {};
  return {
    id: String(row.id), kind: row.kind, orderId: row.order_id ? String(row.order_id) : null, dispatchId: row.dispatch_id ? String(row.dispatch_id) : null,
    params, createdAt: String(row.created_at), readAt: row.read_at ? String(row.read_at) : null,
  };
}

const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const count = (value: unknown) => formatDecimal(str(value) || '0');
export const noticeTo = (notice: Notice): NoticeTo => {
  const to = notice.params.to;
  return to === 'owner' || to === 'dispatch' || to === 'short_orders' ? to : null;
};

/** Title and line (design table "Who gets what"), filled from the saved figures. */
export function noticeText(notice: Notice, t: Translate): { title: string; line: string } {
  const p = notice.params;
  const code = str(p.code);
  const size = `${str(p.mold)} ${str(p.gauge)}`.trim();
  const reason = p.reason ? t('ntf.reason', { reason: str(p.reason) }) : '';
  switch (notice.kind) {
    case 'order_submitted':
      return { title: t('ntf.submitted.title'), line: t('ntf.submitted.line', { code, customer: str(p.customer), pipes: count(p.pipes), from: str(p.from) }) };
    case 'order_resubmitted':
      return { title: t('ntf.resubmitted.title', { code }), line: t('ntf.resubmitted.line', { customer: str(p.customer), pipes: count(p.pipes), from: str(p.from) }) };
    case 'order_approved':
      return { title: t('ntf.approved.title', { code }), line: Number(p.short) > 0
        ? t('ntf.approved.lineShort', { customer: str(p.customer), locked: count(p.locked), short: count(p.short) })
        : t('ntf.approved.line', { customer: str(p.customer), locked: count(p.locked) }) };
    case 'order_sent_back':
      return { title: t('ntf.sentBack.title', { code }), line: reason };
    case 'order_rejected':
      return { title: t('ntf.rejected.title', { code }), line: reason };
    case 'dispatch_ready':
      return { title: t('ntf.ready.title', { code }), line: t('ntf.ready.line', { customer: str(p.customer), locked: count(p.locked) }) };
    case 'short_order_new':
      return { title: t('ntf.shortNew.title', { size }), line: t('ntf.shortNew.line', { pipes: count(p.pipes), code }) };
    case 'short_order_filled':
      return { title: t('ntf.shortFilled.title', { size }), line: t('ntf.shortFilled.line', { code, pipes: count(p.pipes) }) };
    case 'order_dispatched':
      return { title: t('ntf.dispatched.title', { code }), line: t('ntf.dispatched.line', {
        dispatch: str(p.dispatch), pipes: count(p.pipes), kg: formatDecimal(str(p.kg) || '0'), left: count(p.left) }) };
    case 'pipes_taken':
      return { title: t('ntf.taken.title', { code, pipes: count(p.pipes) }), line: t('ntf.taken.line', { size, order: str(p.for_order) }) };
    case 'order_closed_short':
      return { title: t('ntf.closedShort.title', { code }), line: reason };
  }
}

/** Red for sent back, rejected and pipes taken; amber for short orders (FR-NTF-005). */
export function noticeTone(kind: NoticeKind): 'red' | 'amber' | 'plain' {
  if (kind === 'order_sent_back' || kind === 'order_rejected' || kind === 'pipes_taken') return 'red';
  if (kind === 'short_order_new' || kind === 'short_order_filled') return 'amber';
  return 'plain';
}

export type NoticeIcon = 'clipboard-check-outline' | 'check-circle-outline' | 'undo-variant' | 'close-circle-outline' | 'truck-delivery-outline'
  | 'clipboard-alert-outline' | 'truck-check-outline' | 'swap-horizontal' | 'archive-cancel-outline';
export function noticeIcon(kind: NoticeKind): NoticeIcon {
  switch (kind) {
    case 'order_submitted': case 'order_resubmitted': return 'clipboard-check-outline';
    case 'order_approved': return 'check-circle-outline';
    case 'order_sent_back': return 'undo-variant';
    case 'order_rejected': return 'close-circle-outline';
    case 'dispatch_ready': return 'truck-delivery-outline';
    case 'short_order_new': case 'short_order_filled': return 'clipboard-alert-outline';
    case 'order_dispatched': return 'truck-check-outline';
    case 'pipes_taken': return 'swap-horizontal';
    case 'order_closed_short': return 'archive-cancel-outline';
  }
}

/**
 * Where a tap opens (FR-NTF-006): the screen (as named in src/features/access/screens.ts, for the access check) and its
 * route. The opened screen shows the order's current state, so an order that moved on is shown as it is now.
 */
export interface NoticeTarget { screen: 'sales-order' | 'order-edit' | 'dispatch-new' | 'dispatch-detail' | 'short-orders'; pathname: string; params: Record<string, string> }
export function noticeTarget(notice: Notice): NoticeTarget | null {
  const order = notice.orderId;
  const to = noticeTo(notice);
  const detail = (): NoticeTarget | null => (order ? { screen: 'sales-order', pathname: '/sales-order', params: { id: order } } : null);
  const newDispatch = (): NoticeTarget | null => (order ? { screen: 'dispatch-new', pathname: '/dispatch-new', params: { orderId: order } } : null);
  const shortOrders: NoticeTarget = { screen: 'short-orders', pathname: '/short-orders', params: {} };
  switch (notice.kind) {
    case 'order_submitted': case 'order_resubmitted': case 'order_approved': case 'order_rejected': case 'order_dispatched':
    case 'order_closed_short':
      return detail();
    case 'order_sent_back':
      return order ? { screen: 'order-edit', pathname: '/order-edit', params: { id: order } } : null;
    case 'dispatch_ready':
      return newDispatch();
    case 'short_order_new':
      return shortOrders;
    case 'short_order_filled':
      return to === 'dispatch' ? newDispatch() : detail();
    case 'pipes_taken':
      return to === 'short_orders' ? shortOrders : detail();
  }
}

export type NoticeGroup = 'today' | 'yesterday' | 'earlier';
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Newest first, grouped Today / Yesterday / Earlier by the phone's day (FR-NTF-005); empty groups are left out. */
export function groupNotices(notices: Notice[], now: Date): { group: NoticeGroup; items: Notice[] }[] {
  const today = startOfDay(now);
  const yesterday = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const sorted = [...notices].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
  const groups: { group: NoticeGroup; items: Notice[] }[] = [];
  for (const notice of sorted) {
    const ms = new Date(notice.createdAt).getTime();
    const group: NoticeGroup = ms >= today ? 'today' : ms >= yesterday ? 'yesterday' : 'earlier';
    const last = groups[groups.length - 1];
    if (last && last.group === group) last.items.push(notice); else groups.push({ group, items: [notice] });
  }
  return groups;
}

const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
/** "09:42" today; "5 Dec 17:30" before. */
export function noticeTime(createdAt: string, now: Date, t: Translate): string {
  const date = new Date(createdAt);
  return date.getTime() >= startOfDay(now) ? hhmm(date) : `${dayMonth(t.language, date)} ${hhmm(date)}`;
}

/** The bell's red number (FR-NTF-004): none at 0, "9+" above 9. */
export const badgeText = (unread: number) => (unread <= 0 ? '' : unread > 9 ? '9+' : String(unread));
