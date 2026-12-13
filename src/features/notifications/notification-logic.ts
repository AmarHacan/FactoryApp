/**
 * Notifications (docs/43 FR-NTF-001, 004–006, 011; NTF-002): the saved messages N1–N11 behind the Home bell. The
 * database writes one row per person per event with its kind and figures (PROP-033); the text is built here, on the
 * phone, in the app language. No money is ever in a message (FR-NTF-003).
 */
import { dayMonth, type TextKey, type Translate } from '../../i18n/text.ts';
import { NOTICE_KINDS, noticeText as buildText, type NoticeKind } from './notice-text.ts';

export { NOTICE_KINDS, type NoticeKind };

/** Which audience a message was written for (params.to): the order's creator, Dispatch Ready or Short orders. */
export type NoticeTo = 'owner' | 'dispatch' | 'short_orders' | 'accounts' | null;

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

export const noticeTo = (notice: Notice): NoticeTo => {
  const to = notice.params.to;
  return to === 'owner' || to === 'dispatch' || to === 'short_orders' || to === 'accounts' ? to : null;
};

/** Title and line in the app language (design table "Who gets what"). */
export const noticeText = (notice: Notice, t: Translate) => buildText(notice, (key, params) => t(key as TextKey, params));

/** Red for sent back, rejected and pipes taken; amber for short orders (FR-NTF-005). */
export function noticeTone(kind: NoticeKind): 'red' | 'amber' | 'plain' {
  if (kind === 'order_sent_back' || kind === 'order_rejected' || kind === 'pipes_taken') return 'red';
  if (kind === 'short_order_new' || kind === 'short_order_filled') return 'amber';
  return 'plain';
}

export type NoticeIcon = 'clipboard-check-outline' | 'check-circle-outline' | 'undo-variant' | 'close-circle-outline' | 'truck-delivery-outline'
  | 'clipboard-alert-outline' | 'truck-check-outline' | 'swap-horizontal' | 'archive-cancel-outline' | 'file-document-check-outline';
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
    case 'invoice_issued': return 'file-document-check-outline';
  }
}

/**
 * Where a tap opens (FR-NTF-006): the screen (as named in src/features/access/screens.ts, for the access check) and its
 * route. The opened screen shows the order's current state, so an order that moved on is shown as it is now.
 */
export interface NoticeTarget { screen: 'sales-order' | 'order-edit' | 'dispatch-new' | 'dispatch-detail' | 'short-orders' | 'invoice'; pathname: string; params: Record<string, string> }
export function noticeTarget(notice: Notice): NoticeTarget | null {
  const order = notice.orderId;
  const to = noticeTo(notice);
  const detail = (): NoticeTarget | null => (order ? { screen: 'sales-order', pathname: '/sales-order', params: { id: order } } : null);
  const newDispatch = (): NoticeTarget | null => (order ? { screen: 'dispatch-new', pathname: '/dispatch-new', params: { orderId: order } } : null);
  const shortOrders: NoticeTarget = { screen: 'short-orders', pathname: '/short-orders', params: {} };
  switch (notice.kind) {
    case 'order_dispatched':
      // ACT-001 (FR-ACT-002): Accounts opens that dispatch's invoice draft.
      if (to === 'accounts') return notice.dispatchId ? { screen: 'invoice', pathname: '/invoice', params: { dispatchId: notice.dispatchId } } : null;
      return detail();
    case 'order_submitted': case 'order_resubmitted': case 'order_approved': case 'order_rejected':
    case 'order_closed_short': case 'invoice_issued':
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

/**
 * The kinds a person can receive from their ticks now (FR-NTF-001, 010; Settings › Notifications): Order Approve /
 * Reject gets N1, N2; whoever makes orders gets the messages about their orders; Dispatch Ready gets N6, N8, N11; Short
 * orders gets N7, N10. Admin has every key, so every kind. In the order of the design table.
 */
export function receivableKinds(can: (key: 'approvals.decide' | 'sales_orders.edit' | 'sales_orders.dispatch_alerts' | 'dispatch.ready' | 'short_orders.list' | 'accounts.to_invoice') => boolean): NoticeKind[] {
  const kinds = new Set<NoticeKind>();
  if (can('approvals.decide')) ['order_submitted', 'order_resubmitted'].forEach((kind) => kinds.add(kind as NoticeKind));
  if (can('sales_orders.edit')) {
    ['order_approved', 'order_sent_back', 'order_rejected', 'short_order_filled', 'order_dispatched', 'pipes_taken', 'order_closed_short', 'invoice_issued']
      .forEach((kind) => kinds.add(kind as NoticeKind));
  }
  // SAL-010 (FR-DSP-024): Dispatches: notify & history gets every dispatch.
  if (can('sales_orders.dispatch_alerts')) kinds.add('order_dispatched');
  // ACT-001 (FR-ACT-002): Accounts gets every dispatch, "invoice to make".
  if (can('accounts.to_invoice')) kinds.add('order_dispatched');
  if (can('dispatch.ready')) ['dispatch_ready', 'short_order_filled', 'order_closed_short'].forEach((kind) => kinds.add(kind as NoticeKind));
  if (can('short_orders.list')) ['short_order_new', 'pipes_taken'].forEach((kind) => kinds.add(kind as NoticeKind));
  return NOTICE_KINDS.filter((kind) => kinds.has(kind));
}

/** A tapped phone notification's data (send-push) as a Notice, for noticeTarget; null when it isn't one of ours. */
export function pushNotice(data: Record<string, unknown> | null | undefined): Notice | null {
  if (!data || typeof data.id !== 'string') return null;
  return toNotice({ id: data.id, kind: data.kind, order_id: data.order_id, dispatch_id: data.dispatch_id, params: { to: data.to }, created_at: '', read_at: null });
}
