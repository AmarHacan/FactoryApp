import { english, type Translate } from '../../i18n/text.ts';
import { groupInt, kgText, lineGrams, sizeTitle, toGrams } from '../sales/order-logic.ts';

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
}

/** Dispatched (FR-DSP-006) and an order's dispatches (FR-SAL-020). */
export interface DispatchRow {
  id: string; code: string; status: DispatchStatus; challanCode: string | null; orderId: string; orderCode: string; customerName: string;
  customerCity: string; dispatchDate: string | null; vehicleNo: string | null; pipes: number; expectedKg: string | null; actualKg: string | null;
  postedAt: string | null;
}
export interface OrderDispatch { id: string; code: string; status: DispatchStatus; challanCode: string | null; dispatchDate: string | null; pipes: number; actualKg: string | null }

/** Another order whose lock this dispatch may take, in the order post_dispatch takes them (newest lock first). */
export interface Donor { orderId: string; orderCode: string; pipes: number }
export interface OptionLine extends SizeNames {
  lineId: string; moldId: string; gaugeId: string; qtyPipes: number; sentPipes: number; lockedPipes: number; inStock: number;
  avgKgPerPipe: string | null; donors: Donor[];
}
export interface DraftDispatch {
  id: string; code: string; dispatchDate: string | null; vehicleNo: string | null; driver: string | null; actualKg: string | null;
  frontPhoto: string | null; backPhoto: string | null; lines: { lineId: string; pipes: number }[];
}
/** New dispatch (FR-DSP-007 to 009). */
export interface DispatchOptions {
  orderId: string; orderCode: string; status: string; customerName: string; customerCity: string; customerAddress: string | null;
  customerPhone: string; today: string; nextChallan: string; tolerancePct: string | null; lines: OptionLine[]; draft: DraftDispatch | null;
}

export interface DetailLine extends SizeNames { lineId: string; pipes: number; expectedKg: string | null }
/** A posted or cancelled dispatch (FR-DSP-012, 013). */
export interface DispatchDetail {
  id: string; code: string; status: DispatchStatus; orderId: string; orderCode: string; orderStatus: string; customerName: string;
  customerCity: string; customerAddress: string | null; customerPhone: string; dispatchDate: string | null; vehicleNo: string | null;
  driver: string | null; expectedKg: string | null; actualKg: string | null; tolerancePct: string | null; frontPhoto: string | null;
  backPhoto: string | null; challanCode: string | null; postedAt: string | null; postedByName: string | null; cancelledAt: string | null;
  cancelledByName: string | null; cancelReason: string | null; lines: DetailLine[];
}

/** What post_dispatch took from other orders' locks. */
export interface Taken { orderCode: string; pipes: number; moldCode: string; gaugeName: string }

// ---- Pipes (FR-DSP-008, 009) ---------------------------------------------------------------------------------------

export const leftToSend = (line: Pick<OptionLine, 'qtyPipes' | 'sentPipes'>) => Math.max(0, line.qtyPipes - line.sentPipes);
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

/** The lines as save_dispatch / post_dispatch take them: [{line_id, pipes}], sizes with 0 left off. */
export const dispatchLinesPayload = (lines: readonly { lineId: string; pipes: number }[]) =>
  lines.filter((line) => line.pipes > 0).map((line) => ({ line_id: line.lineId, pipes: line.pipes }));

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

// ---- Weight (FR-DSP-008) -------------------------------------------------------------------------------------------

/** Expected grams for the picked pipes: pipes × average kg per pipe per size; sizes never made add nothing. */
export const expectedGrams = (lines: readonly { line: OptionLine; pipes: number }[]) =>
  lines.reduce((sum, { line, pipes }) => sum + (lineGrams(pipes, line.avgKgPerPipe) ?? 0), 0);

const KG = /^\d{1,13}(\.\d{1,3})?$/;
/** The actual loaded weight (weighbridge): required, above 0, up to 3 decimals. */
export function actualKgError(text: string, t: Translate = english): string | null {
  const value = text.trim();
  if (!value) return t('dispatch.weight.enter');
  if (!KG.test(value) || (toGrams(value) ?? 0) <= 0) return t('dispatch.weight.invalid');
  return null;
}

export interface WeightDiff { grams: number; pct: number | null; over: boolean }
/**
 * Actual − expected, in grams and % of expected (1 decimal). Over the tolerance it is amber; it only warns, post goes on.
 * No expected weight (no size ever made) → no %.
 */
export function weightDiff(expected: number, actual: number, tolerancePct: string | null): WeightDiff {
  const grams = actual - expected;
  if (expected <= 0) return { grams, pct: null, over: false };
  const pct = Math.round((grams * 1000) / expected) / 10;
  const tolerance = tolerancePct === null ? null : Number(tolerancePct);
  return { grams, pct, over: tolerance !== null && Math.abs((grams * 100) / expected) > tolerance };
}

const signed = (n: number, text: string) => (n > 0 ? `+${text}` : n < 0 ? `−${text}` : text);
/** "+12 kg (+1.1%)" */
export function diffText(diff: WeightDiff): string {
  const kg = signed(diff.grams, kgText(Math.abs(diff.grams)));
  return diff.pct === null ? kg : `${kg} (${signed(diff.pct, `${Math.abs(diff.pct).toFixed(1)}%`)})`;
}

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
  date: string; vehicle: string; driver: string; actualKg: string; front: boolean; back: boolean; pipes: number;
}): ('date' | 'vehicle' | 'driver' | 'pipes' | 'weight' | 'front' | 'back')[] {
  const out: ('date' | 'vehicle' | 'driver' | 'pipes' | 'weight' | 'front' | 'back')[] = [];
  if (!form.date) out.push('date');
  if (!form.vehicle.trim()) out.push('vehicle');
  if (!form.driver.trim()) out.push('driver');
  if (form.pipes <= 0) out.push('pipes');
  if (actualKgError(form.actualKg) !== null) out.push('weight');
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

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * The delivery challan as one HTML page for expo-print (PDF). No prices. Photos come in as data: URIs (the bucket is
 * private, so the PDF can't fetch them); a missing one is left out.
 */
export function challanHtml(detail: DispatchDetail, photos: { front: string | null; back: string | null }, dateText: string,
  t: Translate = english): string {
  const e = (value: string | null | undefined) => escapeHtml(value ?? '–');
  const totalPipes = detail.lines.reduce((n, line) => n + line.pipes, 0);
  const rows = detail.lines.map((line) => `<tr><td>${e(sizeTitle(line))}</td><td class="n">${groupInt(line.pipes)}</td>`
    + `<td class="n">${e(kgExact(line.expectedKg))}</td></tr>`).join('');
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
figcaption{font-size:11px;color:#555}.sign{display:flex;gap:40px;margin-top:48px}.sign div{flex:1;border-top:1px solid #1b1b1f;padding-top:4px}
.void{color:#b3261e;font-weight:700;font-size:16px}
</style></head><body>
<div class="top"><div><h1>${e(t('dispatch.challan.company'))}</h1><h2>${e(t('dispatch.challan.heading'))}</h2></div>
<div class="no"><b>${e(detail.challanCode)}</b><br/>${e(dateText)}</div></div>
${void_}
<table class="meta"><tr><td>${e(t('dispatch.challan.customer'))}</td><td><b>${e(detail.customerName)}</b>, ${e(detail.customerCity)}</td></tr>
${detail.customerAddress ? `<tr><td></td><td>${e(detail.customerAddress)}</td></tr>` : ''}
<tr><td>${e(t('dispatch.challan.phone'))}</td><td>${e(detail.customerPhone)}</td></tr>
<tr><td>${e(t('dispatch.challan.order'))}</td><td>${e(detail.orderCode)} · ${e(detail.code)}</td></tr>
<tr><td>${e(t('dispatch.challan.vehicle'))}</td><td>${e(detail.vehicleNo)} · ${e(t('dispatch.challan.driver'))}: ${e(detail.driver)}</td></tr></table>
<table><tr><th>${e(t('dispatch.challan.size'))}</th><th class="n">${e(t('dispatch.challan.pipes'))}</th><th class="n">${e(t('dispatch.challan.expectedKg'))}</th></tr>
${rows}<tr><th>${e(t('dispatch.challan.total'))}</th><th class="n">${groupInt(totalPipes)}</th><th class="n">${e(kgExact(detail.expectedKg))}</th></tr></table>
<p>${e(t('dispatch.challan.actual'))}: <b>${e(kgExact(detail.actualKg))}</b></p>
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
