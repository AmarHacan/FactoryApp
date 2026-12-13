import { english, type Translate } from '../../i18n/text.ts';
import { groupInt, sizeTitle, toGrams } from '../sales/order-logic.ts';

/**
 * Pure rules for Dispatch (docs/41 FR-DSP-006 to FR-DSP-014; unit-tested in dispatch.test.mjs). post_dispatch checks
 * everything again; these give the same figures on screen. Pipes and kg only: no money anywhere in Dispatch (FR-SAL-024).
 * Weight is in grams (whole numbers), as in order-logic.
 */

export type DispatchStatus = 'draft' | 'posted' | 'cancelled';
export type PhotoSide = 'front' | 'back';

interface SizeNames { moldCode: string; moldWidthMm: string | null; moldLengthMm: string | null; gaugeName: string }

/** Ready (FR-DSP-006): an approved or partly sent order with locked pipes, or with a draft. */
export interface ReadyLine extends SizeNames { lineId: string; qtyPipes: number; sentPipes: number; lockedPipes: number; lockedKg: string | null }
export interface ReadyOrder {
  orderId: string; orderCode: string; status: string; customerName: string; customerCity: string; requiredOn: string;
  draftId: string | null; draftCode: string | null; lines: ReadyLine[];
  /** SAL-009 (FR-DSP-015): over all the order's sizes; waiting = what it still waits for that no lock covers (short). */
  orderedPipes: number; sentPipes: number; waitingPipes: number;
}

/** Dispatched (FR-DSP-006) and an order's dispatches (FR-SAL-020). */
export interface DispatchRow {
  id: string; code: string; status: DispatchStatus; challanCode: string | null; orderId: string; orderCode: string; customerName: string;
  customerCity: string; dispatchDate: string | null; vehicleNo: string | null; pipes: number; expectedKg: string | null; actualKg: string | null;
  postedAt: string | null;
}
/**
 * releasedPipes / shortPipes / moreTrucks: SAL-010 (FR-DSP-025); shortPipes null on dispatches posted before it. shortCancelledPipes:
 * short cancelled because a size released pipes (owner 13 Dec).
 */
export interface OrderDispatch {
  id: string; code: string; status: DispatchStatus; challanCode: string | null; dispatchDate: string | null; pipes: number; actualKg: string | null;
  releasedPipes: number; shortPipes: number | null; moreTrucks: boolean; shortCancelledPipes: number;
  /** ACT-001 (FR-ACT-008): the live invoice's number and total; null without one (or before the update). */
  invoiceCode: string | null; invoiceTotal: string | null;
}

/** Sales › Dispatches (FR-DSP-026): key holders get every order's, others their own orders'. */
export interface SalesDispatchRow {
  id: string; code: string; status: DispatchStatus; challanCode: string | null; orderId: string; orderCode: string; customerName: string;
  dispatchDate: string | null; postedAt: string | null; loaded: number; ordered: number; released: number; short: number | null;
  moreTrucks: boolean; shortCancelled: number;
}

/** Another order whose lock this dispatch may take, in the order post_dispatch takes them (newest lock first). */
export interface Donor { orderId: string; orderCode: string; pipes: number }
export interface OptionLine extends SizeNames {
  lineId: string; moldId: string; gaugeId: string; qtyPipes: number; sentPipes: number; releasedPipes: number; lockedPipes: number; inStock: number;
  /** Short cancelled on an earlier dispatch (owner 13 Dec): no longer sent or made. */
  shortCancelledPipes: number;
  avgKgPerPipe: string | null; donors: Donor[];
}
export interface DraftDispatch {
  id: string; code: string; dispatchDate: string | null; vehicleNo: string | null; driver: string | null; actualKg: string | null;
  frontPhoto: string | null; backPhoto: string | null; lines: { lineId: string; pipes: number; weightKg: string | null }[];
  driverPhone: string | null;
}
/** New dispatch (FR-DSP-007 to 009). */
export interface DispatchOptions {
  orderId: string; orderCode: string; status: string; customerName: string; customerCity: string; customerAddress: string | null;
  customerPhone: string; today: string; nextChallan: string; tolerancePct: string | null; lines: OptionLine[]; draft: DraftDispatch | null;
  /** The server releases on post (SAL-010): only then the app shows the More trucks tick and sends it (L-45). */
  releaseOnPost: boolean;
  /** The server takes the driver phone (SAL-009, FR-DSP-028): only then the app shows and sends it (L-45). */
  driverPhoneOn: boolean;
}

/**
 * weightKg: typed at dispatch (PROP-037); null on dispatches posted before it, which show their total only. qtyPipes,
 * sentBefore, balanceAfter (SAL-009, FR-DSP-017, 018): frozen at post; null on a draft.
 */
export interface DetailLine extends SizeNames {
  lineId: string; pipes: number; expectedKg: string | null; weightKg: string | null; qtyPipes: number; sentBefore: number | null;
  balanceAfter: number | null;
}
/** A posted or cancelled dispatch (FR-DSP-012, 013). */
export interface DispatchDetail {
  id: string; code: string; status: DispatchStatus; orderId: string; orderCode: string; orderStatus: string; customerName: string;
  customerCity: string; customerAddress: string | null; customerPhone: string; dispatchDate: string | null; vehicleNo: string | null;
  driver: string | null; expectedKg: string | null; actualKg: string | null; tolerancePct: string | null; frontPhoto: string | null;
  backPhoto: string | null; challanCode: string | null; postedAt: string | null; postedByName: string | null; cancelledAt: string | null;
  cancelledByName: string | null; cancelReason: string | null; lines: DetailLine[];
  /** SAL-010 (FR-DSP-023): written once at post; dispatches posted before it have shortPipes null and no sizes. */
  moreTrucks: boolean; releasedPipes: number; shortPipes: number | null; closedOrder: boolean; orderedPipes: number; sizes: SizeFigures[];
  shortCancelledPipes: number;
  /** SAL-009: FR-DSP-028 (null before it or when not typed) and the order's sent now (FR-DSP-014 cancel dialog). */
  driverPhone: string | null; orderSentPipes: number;
}

/**
 * One size of the order at post (dispatch_sizes): ordered, ready (locked to it), loaded, released, kept, short (stays on order) and
 * short cancelled (the size released pipes, owner 13 Dec).
 */
export interface SizeFigures extends SizeNames {
  lineId: string; ordered: number; ready: number; loaded: number; released: number; kept: number; short: number; shortCancelled: number;
}

/** What post_dispatch took from other orders' locks. */
export interface Taken { orderCode: string; pipes: number; moldCode: string; gaugeName: string }

// ---- Pipes (FR-DSP-008, 009) ---------------------------------------------------------------------------------------

/** What is left of a line: ordered − sent − released − short cancelled on an earlier dispatch (SAL-010). */
export const leftToSend = (line: Pick<OptionLine, 'qtyPipes' | 'sentPipes' | 'releasedPipes' | 'shortCancelledPipes'>) =>
  Math.max(0, line.qtyPipes - line.sentPipes - line.releasedPipes - line.shortCancelledPipes);
const donorPipes = (line: Pick<OptionLine, 'donors'>) => line.donors.reduce((n, donor) => n + donor.pipes, 0);

/** What the vehicle box starts with: what is left to send, up to the order's lock and the pipes in stock. */
export const defaultPipes = (line: OptionLine) => Math.max(0, Math.min(leftToSend(line), line.lockedPipes, line.inStock));

/** The most a line can send: left to send, in stock, and this order's lock plus other orders' locks of the size. */
export const maxPipes = (line: OptionLine) => Math.max(0, Math.min(leftToSend(line), line.inStock, line.lockedPipes + donorPipes(line)));

/** Pipes beyond this order's lock, taken from other orders newest lock first, as post_dispatch takes them. */
export function borrowPlan(line: OptionLine, pipes: number): Donor[] {
  let need = Math.max(0, pipes - line.lockedPipes);
  const plan: Donor[] = [];
  for (const donor of line.donors) {
    if (need <= 0) break;
    const take = Math.min(need, donor.pipes);
    plan.push({ orderId: donor.orderId, orderCode: donor.orderCode, pipes: take });
    need -= take;
  }
  return plan;
}

const WHOLE = /^\d{1,5}$/;

/** FR-DSP-028: optional; digits, spaces and a leading +, 7–15 digits (write_dispatch checks the same). */
export function phoneError(text: string, t: Translate = english): string | null {
  const value = text.trim();
  if (!value) return null;
  const digits = value.replace(/\D/g, '').length;
  return value.length <= 20 && /^\+?[0-9 ]+$/.test(value) && digits >= 7 && digits <= 15 ? null : t('dispatch.phone.invalid');
}

/** The pick and detail line (FR-DSP-016, 017): "Ordered 30 · this truck 10 · sent before 10 · left 10". */
export function lineCounts(line: { qtyPipes: number; pipes: number; sentBefore: number; left: number }, t: Translate = english): string {
  return t('dispatch.counts.line', { ordered: groupInt(line.qtyPipes), truck: groupInt(line.pipes), before: groupInt(line.sentBefore),
    left: groupInt(line.left) });
}
/** null when the pipes typed are fine; 0 leaves the size off this vehicle. */
export function pipesError(text: string, line: OptionLine, t: Translate = english): string | null {
  const value = text.trim();
  if (!WHOLE.test(value)) return t('dispatch.pick.whole');
  const pipes = Number(value);
  if (pipes > leftToSend(line)) return t('dispatch.pick.overLeft', { n: groupInt(leftToSend(line)) });
  if (pipes > line.inStock) return t('dispatch.pick.overStock', { n: groupInt(line.inStock) });
  if (pipes > line.lockedPipes + donorPipes(line)) return t('dispatch.pick.overLocked', { n: groupInt(line.lockedPipes + donorPipes(line)) });
  return null;
}

/** The lines as save_dispatch / post_dispatch take them: [{line_id, pipes, weight_kg}], sizes with 0 left off. */
export const dispatchLinesPayload = (lines: readonly { lineId: string; pipes: number; weightKg: string }[]) =>
  lines.filter((line) => line.pipes > 0).map((line) => ({ line_id: line.lineId, pipes: line.pipes, weight_kg: line.weightKg.trim() || null }));

/** Every other order whose lock the picked pipes take, summed per order (the confirm names each: FR-DSP-009). */
export function takeFrom(lines: readonly { line: OptionLine; pipes: number }[]): Donor[] {
  const byOrder = new Map<string, Donor>();
  for (const { line, pipes } of lines) {
    for (const donor of borrowPlan(line, pipes)) {
      const seen = byOrder.get(donor.orderId);
      byOrder.set(donor.orderId, seen ? { ...seen, pipes: seen.pipes + donor.pipes } : donor);
    }
  }
  return [...byOrder.values()];
}

// ---- Release on post (SAL-010, FR-DSP-021 to 023) --------------------------------------------------------------------

export interface ReleaseRow {
  line: OptionLine; ordered: number; ready: number; loaded: number; released: number; kept: number; short: number; shortCancelled: number;
}
export interface ReleasePlan { rows: ReleaseRow[]; released: number; kept: number; short: number; shortCancelled: number; closes: boolean }

/**
 * What post_dispatch will do per size, for the review: this order's locked pipes not loaded are released unless More
 * trucks coming is ticked (then kept); what is neither sent, loaded nor locked is short. Owner 13 Dec ("1"): a size that
 * releases pipes (loaded less than ready) has its short cancelled; a size whose ready pipes were all loaded keeps its
 * short on order. The order closes when nothing is short or kept. Pipes taken from other orders' locks are loaded, not ready.
 */
export function releasePlan(picked: readonly { line: OptionLine; pipes: number }[], moreTrucks: boolean): ReleasePlan {
  const rows = picked.filter(({ line }) => leftToSend(line) > 0).map(({ line, pipes }) => {
    const notLoaded = Math.max(0, line.lockedPipes - Math.min(pipes, line.lockedPipes));
    const released = moreTrucks ? 0 : notLoaded;
    const kept = moreTrucks ? notLoaded : 0;
    const short = Math.max(0, leftToSend(line) - pipes - notLoaded);
    return { line, ordered: line.qtyPipes, ready: line.lockedPipes, loaded: pipes, released, kept,
      short: released > 0 ? 0 : short, shortCancelled: released > 0 ? short : 0 };
  });
  const sum = (key: 'released' | 'kept' | 'short' | 'shortCancelled') => rows.reduce((n, row) => n + row[key], 0);
  return { rows, released: sum('released'), kept: sum('kept'), short: sum('short'), shortCancelled: sum('shortCancelled'),
    closes: sum('short') + sum('kept') === 0 };
}

/**
 * The toast after Post (FR-DSP-023): "DSP-0007 posted · CHL-0004 · 62 ready pipes released · 10 short cancelled · 20 short stay
 * on order".
 */
export function postedNotice(code: string, challan: string, plan: Pick<ReleasePlan, 'released' | 'short' | 'shortCancelled'>, moreTrucks: boolean,
  t: Translate = english): string {
  const parts = [t('dispatch.done.posted', { code, challan })];
  if (moreTrucks) parts.push(t('dispatch.done.more'));
  else if (plan.released > 0) parts.push(t('dispatch.done.released', { n: groupInt(plan.released) }));
  if (!moreTrucks && plan.shortCancelled > 0) parts.push(t('dispatch.done.shortCancelled', { n: groupInt(plan.shortCancelled) }));
  if (plan.short > 0) parts.push(t('dispatch.done.short', { n: groupInt(plan.short) }));
  return parts.join(' · ');
}

// ---- Sales › Dispatches (FR-DSP-026) ------------------------------------------------------------------------------

export type DispatchChip = 'released' | 'more' | 'week';

/** Rows matching every chip on and the search (SO, DSP, CHL or customer); "this week" is the 7 days to today. */
export function filterSalesDispatches(rows: readonly SalesDispatchRow[], chips: ReadonlySet<DispatchChip>, search: string,
  today: string): SalesDispatchRow[] {
  const q = search.trim().toLowerCase();
  const weekStart = new Date(`${today}T00:00:00Z`);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const from = weekStart.toISOString().slice(0, 10);
  return rows.filter((row) => (!chips.has('released') || row.released > 0) && (!chips.has('more') || row.moreTrucks)
    && (!chips.has('week') || (row.dispatchDate !== null && row.dispatchDate >= from && row.dispatchDate <= today))
    && (!q || [row.orderCode, row.code, row.challanCode ?? '', row.customerName].some((value) => value.toLowerCase().includes(q))));
}

/** Rows grouped by dispatch date, newest day first, keeping the server's order inside a day. */
export function groupByDay(rows: readonly SalesDispatchRow[]): { day: string | null; rows: SalesDispatchRow[] }[] {
  const groups = new Map<string, SalesDispatchRow[]>();
  for (const row of rows) {
    const key = row.dispatchDate ?? '';
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([day, list]) => ({ day: day || null, rows: list }));
}

// ---- Weight (FR-DSP-008, PROP-037) --------------------------------------------------------------------------------

const KG = /^\d{1,13}(\.\d{1,3})?$/;
/** A size's loaded weight, typed by the dispatcher: required, above 0, up to 3 decimals. */
export function lineKgError(text: string, t: Translate = english): string | null {
  const value = text.trim();
  if (!value) return t('dispatch.weight.enter');
  if (!KG.test(value) || (toGrams(value) ?? 0) <= 0) return t('dispatch.weight.invalid');
  return null;
}

/** Total loaded weight in grams: the sum of the typed weights of the sizes on this vehicle (saved as actual_kg). */
export const loadedGrams = (lines: readonly { pipes: number; weightKg: string }[]) =>
  lines.reduce((sum, line) => sum + (line.pipes > 0 && lineKgError(line.weightKg) === null ? toGrams(line.weightKg.trim()) ?? 0 : 0), 0);

/** "1,050.5 kg": a typed or saved weight as the challan shows it, up to 3 decimals. */
export function kgExact(kg: string | null): string {
  const grams = toGrams(kg);
  if (grams === null) return '–';
  const whole = Math.floor(grams / 1000);
  const fraction = String(grams % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${groupInt(whole)}${fraction ? `.${fraction}` : ''} kg`;
}

// ---- Photos (FR-DSP-010) -------------------------------------------------------------------------------------------

export const PHOTO_BUCKET = 'dispatch-photos';
/** Where a truck photo is stored: {dispatch id}/{front|back}-{uuid}.jpg (the bucket's policy checks the shape). */
export const photoPath = (dispatchId: string, side: PhotoSide, id: string) => `${dispatchId}/${side}-${id}.jpg`;

/** What still stops Post (FR-DSP-007, 008, 010), in screen order; empty when it can post. */
export function postMissing(form: {
  date: string; vehicle: string; driver: string; front: boolean; back: boolean; lines: readonly { pipes: number; weightKg: string }[];
}): ('date' | 'vehicle' | 'driver' | 'pipes' | 'weight' | 'front' | 'back')[] {
  const sending = form.lines.filter((line) => line.pipes > 0);
  const out: ('date' | 'vehicle' | 'driver' | 'pipes' | 'weight' | 'front' | 'back')[] = [];
  if (!form.date) out.push('date');
  if (!form.vehicle.trim()) out.push('vehicle');
  if (!form.driver.trim()) out.push('driver');
  if (sending.length === 0) out.push('pipes');
  if (sending.some((line) => lineKgError(line.weightKg) !== null)) out.push('weight');
  if (!form.front) out.push('front');
  if (!form.back) out.push('back');
  return out;
}

/** The order's Ready row: "2 sizes · 120 pipes locked". */
export const readyPipes = (order: ReadyOrder) => order.lines.reduce((n, line) => n + line.lockedPipes, 0);
export const readyGrams = (order: ReadyOrder) => order.lines.reduce((n, line) => n + (toGrams(line.lockedKg) ?? 0), 0);

/** post_dispatch's "Pipes locked to SO-0007 are needed" (DSP01): the locks moved since the screen loaded. */
export const isLocksMoved = (error: unknown) => Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'DSP01');

// ---- Challan (FR-DSP-013) ------------------------------------------------------------------------------------------

/** The challan's driver (FR-DSP-028): "Driver B · +00 0000 000000"; no phone before it or when none was typed. */
export const driverText = (detail: Pick<DispatchDetail, 'driver' | 'driverPhone'>) =>
  [detail.driver ?? '–', detail.driverPhone].filter(Boolean).join(' · ');

/** The challan's balance under a size (FR-DSP-018): frozen at post; null on a dispatch posted before SAL-009's back-fill. */
export function challanBalance(line: Pick<DetailLine, 'qtyPipes' | 'pipes' | 'balanceAfter'>, t: Translate = english): string | null {
  if (typeof line.balanceAfter !== 'number') return null;
  return t('dispatch.challan.balance', { ordered: groupInt(line.qtyPipes), truck: groupInt(line.pipes), balance: groupInt(line.balanceAfter) });
}

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * The delivery challan as one HTML page for expo-print (PDF). No prices. Photos come in as data: URIs (the bucket is
 * private, so the PDF can't fetch them); a missing one is left out.
 */
export function challanHtml(detail: DispatchDetail, photos: { front: string | null; back: string | null }, dateText: string,
  t: Translate = english): string {
  const e = (value: string | null | undefined) => escapeHtml(value ?? '–');
  const totalPipes = detail.lines.reduce((n, line) => n + line.pipes, 0);
  const rows = detail.lines.map((line) => `<tr><td>${e(sizeTitle(line))}${challanBalance(line, t) ? `<br/><small>${e(challanBalance(line, t))}</small>` : ''}</td><td class="n">${groupInt(line.pipes)}</td>`
    + `<td class="n">${line.weightKg === null ? '' : e(kgExact(line.weightKg))}</td></tr>`).join('');
  const photo = (uri: string | null, label: string) => (uri ? `<figure><img src="${escapeHtml(uri)}"/><figcaption>${e(label)}</figcaption></figure>` : '');
  const void_ = detail.status === 'cancelled' ? `<p class="void">${e(t('dispatch.challan.void'))}</p>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
body{font-family:sans-serif;color:#1b1b1f;margin:28px;font-size:13px}
h1{font-size:22px;margin:0}h2{font-size:15px;margin:2px 0 14px;font-weight:600;color:#555}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1b1b1f;padding-bottom:10px;margin-bottom:12px}
.no{text-align:right}.no b{font-size:17px}
table{width:100%;border-collapse:collapse;margin:10px 0}td,th{border:1px solid #bbb;padding:6px 8px;text-align:left}
th{background:#f1f1f4}.n{text-align:right}.meta td{border:none;padding:2px 8px 2px 0}
.photos{display:flex;gap:12px;margin-top:12px}figure{margin:0;flex:1}img{width:100%;max-height:220px;object-fit:cover;border:1px solid #bbb}
figcaption{font-size:11px;color:#555}small{color:#555;font-size:11px}.sign{display:flex;gap:40px;margin-top:48px}.sign div{flex:1;border-top:1px solid #1b1b1f;padding-top:4px}
.void{color:#b3261e;font-weight:700;font-size:16px}
</style></head><body>
<div class="top"><div><h1>${e(t('dispatch.challan.company'))}</h1><h2>${e(t('dispatch.challan.heading'))}</h2></div>
<div class="no"><b>${e(detail.challanCode)}</b><br/>${e(dateText)}</div></div>
${void_}
<table class="meta"><tr><td>${e(t('dispatch.challan.customer'))}</td><td><b>${e(detail.customerName)}</b>, ${e(detail.customerCity)}</td></tr>
${detail.customerAddress ? `<tr><td></td><td>${e(detail.customerAddress)}</td></tr>` : ''}
<tr><td>${e(t('dispatch.challan.phone'))}</td><td>${e(detail.customerPhone)}</td></tr>
<tr><td>${e(t('dispatch.challan.order'))}</td><td>${e(detail.orderCode)} · ${e(detail.code)}</td></tr>
<tr><td>${e(t('dispatch.challan.vehicle'))}</td><td>${e(detail.vehicleNo)} · ${e(t('dispatch.challan.driver'))}: ${e(driverText(detail))}</td></tr></table>
<table><tr><th>${e(t('dispatch.challan.size'))}</th><th class="n">${e(t('dispatch.challan.pipes'))}</th><th class="n">${e(t('dispatch.challan.kg'))}</th></tr>
${rows}<tr><th>${e(t('dispatch.challan.total'))}</th><th class="n">${groupInt(totalPipes)}</th><th class="n">${e(kgExact(detail.actualKg))}</th></tr></table>
<div class="photos">${photo(photos.front, t('dispatch.photo.front'))}${photo(photos.back, t('dispatch.photo.back'))}</div>
<div class="sign"><div>${e(t('dispatch.challan.dispatcher'))}</div><div>${e(t('dispatch.challan.receivedBy'))}</div></div>
</body></html>`;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Base64 (the camera's JPEG) to bytes for the storage upload. */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let n = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const at = (k: number) => (i + k < clean.length ? B64.indexOf(clean.charAt(i + k)) : -1);
    const a = at(0), b = at(1), c = at(2), d = at(3);
    const chunk = (a << 18) | (Math.max(b, 0) << 12) | (Math.max(c, 0) << 6) | Math.max(d, 0);
    bytes[n++] = (chunk >> 16) & 255;
    if (c >= 0) bytes[n++] = (chunk >> 8) & 255;
    if (d >= 0) bytes[n++] = chunk & 255;
  }
  return bytes.slice(0, n);
}
