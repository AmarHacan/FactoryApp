/**
 * The text of a saved message (docs/43 FR-NTF-001, 011): title and line from its kind and figures. Self-contained (no
 * imports) because the push Edge Function uses the same code: `npm run push:text` copies this file and the ntf.* lines
 * of en.ts / zh.ts to supabase/functions/send-push/, and notifications.test.mjs fails when the copy is out of date.
 */
export const NOTICE_KINDS = [
  'order_submitted', 'order_resubmitted', 'order_approved', 'order_sent_back', 'order_rejected', 'dispatch_ready',
  'short_order_new', 'short_order_filled', 'order_dispatched', 'pipes_taken', 'order_closed_short', 'invoice_issued',
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
/** A text lookup: the app's `t`, or the Edge Function's lookup over the copied lines. */
export type Lookup = (key: string, params?: Record<string, string | number>) => string;

const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
/** "1240" → "1,240"; "6240.500" → "6,240.5". */
export function groupNumber(value: unknown): string {
  const [integer = '0', fraction = ''] = (str(value) || '0').trim().split('.');
  const tail = fraction.replace(/0+$/, '');
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${tail ? `.${tail}` : ''}`;
}
const count = groupNumber;

/** Title and line (design table "Who gets what"), filled from the saved figures. */
export function noticeText(notice: { kind: NoticeKind; params: Record<string, unknown> }, t: Lookup): { title: string; line: string } {
  const p = notice.params;
  const code = str(p.code);
  const size = `${str(p.mold)} ${str(p.gauge)}`.trim();
  const reason = p.reason ? t('ntf.reason', { reason: str(p.reason) }) : '';
  // Who decided (FR-NTF-013): saved with the message; older messages have none and keep their old text.
  const name = str(p.by).trim();
  switch (notice.kind) {
    case 'order_submitted':
      return { title: t('ntf.submitted.title'), line: t('ntf.submitted.line', { code, customer: str(p.customer), pipes: count(p.pipes), from: str(p.from) }) };
    case 'order_resubmitted':
      return { title: t('ntf.resubmitted.title', { code }), line: t('ntf.resubmitted.line', { customer: str(p.customer), pipes: count(p.pipes), from: str(p.from) }) };
    case 'order_approved':
      return { title: name ? t('ntf.approved.titleBy', { code, name }) : t('ntf.approved.title', { code }), line: Number(p.short) > 0
        ? t('ntf.approved.lineShort', { customer: str(p.customer), locked: count(p.locked), short: count(p.short) })
        : t('ntf.approved.line', { customer: str(p.customer), locked: count(p.locked) }) };
    case 'order_sent_back':
      return { title: name ? t('ntf.sentBack.titleBy', { code, name }) : t('ntf.sentBack.title', { code }), line: reason };
    case 'order_rejected':
      return { title: name ? t('ntf.rejected.titleBy', { code, name }) : t('ntf.rejected.title', { code }), line: reason };
    case 'dispatch_ready':
      return { title: t('ntf.ready.title', { code }), line: name
        ? t('ntf.ready.lineBy', { customer: str(p.customer), locked: count(p.locked), name })
        : t('ntf.ready.line', { customer: str(p.customer), locked: count(p.locked) }) };
    case 'short_order_new':
      return { title: t('ntf.shortNew.title', { size }), line: t('ntf.shortNew.line', { pipes: count(p.pipes), code }) };
    case 'short_order_filled':
      return { title: t('ntf.shortFilled.title', { size }), line: t('ntf.shortFilled.line', { code, pipes: count(p.pipes) }) };
    case 'order_dispatched': {
      // ACT-001 (FR-ACT-002): Accounts gets "{SO} dispatched · invoice to make", body as for Sales.
      if (p.to === 'accounts') {
        return { title: t('ntf.dispatched.titleAccounts', { code }), line: t('ntf.dispatched.lineAll', { customer: str(p.customer), dispatch: str(p.dispatch) }) };
      }
      // SAL-010 (FR-DSP-024): loaded of ordered, released or more trucks coming, short cancelled (owner 13 Dec), short that stays.
      // Older messages have no "ordered".
      if (p.ordered === undefined || p.ordered === null) {
        return { title: t('ntf.dispatched.title', { code }), line: t('ntf.dispatched.line', {
          dispatch: str(p.dispatch), pipes: count(p.pipes), kg: groupNumber(p.kg), left: count(p.left) }) };
      }
      const of = { code, loaded: count(p.pipes), ordered: count(p.ordered) };
      const title = p.more === true ? t('ntf.dispatched.titleMore', of)
        : Number(p.released) > 0 ? t('ntf.dispatched.titleReleased', { ...of, released: count(p.released) }) : t('ntf.dispatched.titleOf', of);
      // No kg on the Sales side (PM 13 Dec); the old line above keeps it for messages saved before.
      const line = { customer: str(p.customer), dispatch: str(p.dispatch) };
      const cancelled = Number(p.short_cancelled) > 0 ? t('ntf.dispatched.cancelled', { n: count(p.short_cancelled) }) : null;
      const base = Number(p.short) > 0 ? t('ntf.dispatched.lineShort', { ...line, short: count(p.short) }) : t('ntf.dispatched.lineAll', line);
      return { title, line: cancelled ? `${base} · ${cancelled}` : base };
    }
    case 'pipes_taken':
      return { title: t('ntf.taken.title', { code, pipes: count(p.pipes) }), line: t('ntf.taken.line', { size, order: str(p.for_order) }) };
    case 'order_closed_short':
      return { title: t('ntf.closedShort.title', { code }), line: reason };
    case 'invoice_issued':
      // ACT-001 (FR-ACT-005): to the order's salesperson; no money (FR-NTF-003).
      return { title: name ? t('ntf.invoiced.titleBy', { code, name }) : t('ntf.invoiced.title', { code }),
        line: t('ntf.invoiced.line', { order: str(p.order), customer: str(p.customer), dispatch: str(p.dispatch) }) };
  }
}
