import { english, type Translate, type TextKey } from '../../i18n/text.ts';
import { moldLabel } from '../molds/molds-logic.ts';
import { groupRupees, toPaise } from './sales-logic.ts';

/**
 * Pure rules for Sales orders, CEO approval and Short orders (docs/41 FR-SAL-009 to FR-SAL-025; unit-tested in
 * orders.test.mjs). The database prices, locks and checks everything again; these give the same figures on screen.
 * Money is in paise and weight in grams (whole numbers, BigInt where a product can pass 2^53), so nothing drifts.
 */

export type OrderStatus = 'draft' | 'pending' | 'sent_back' | 'rejected' | 'approved' | 'partly' | 'closed' | 'closed_short' | 'cancelled';
/** The one % for the whole order (FR-SAL-013). */
export const PCT_MIN = -20;
export const PCT_MAX = 15;
/** Locks older than this many days without dispatch show amber to the CEO (FR-SAL-015, decision 9). */
export const LOCK_AMBER_DAYS = 10;

const OPEN: readonly OrderStatus[] = ['draft', 'pending', 'sent_back', 'approved', 'partly'];
export const isOpenOrder = (status: OrderStatus) => OPEN.includes(status);
export const statusKey = (status: OrderStatus) => `orders.status.${status}` as TextKey;

/** One size × gauge to order from (SAL-ORDER-SIZE). */
export interface SizeOption {
  moldId: string;
  moldCode: string;
  moldWidthMm: string | null;
  moldLengthMm: string | null;
  gaugeId: string;
  gaugeName: string;
  inStock: number;
  locked: number;
  free: number;
  /** kg per pipe over every bundle of the size ever made; null when none was made (FR-SAL-012). */
  avgKgPerPipe: string | null;
  /** Today's base rate per length, null when the size has no price. */
  baseRatePerLength: string | null;
  active: boolean;
}

export interface OrderCustomer { id: string; code: string; name: string; city: string; phone: string }
export interface OrderOptions { taxRatePct: string; customers: OrderCustomer[]; sizes: SizeOption[] }

export interface OrderRow {
  id: string;
  code: string;
  status: OrderStatus;
  customerName: string;
  customerCity: string;
  salespersonName: string | null;
  mine: boolean;
  requiredOn: string;
  reference: string | null;
  pricePct: number | null;
  withTax: boolean;
  total: string | null;
  totalKg: string | null;
  kgUnknownLines: number;
  avgRatePerKg: string | null;
  sizes: number;
  pipes: number;
  /** Pending / draft: sizes not fully free now; approved: sizes still in Short orders. */
  shortSizes: number;
  lockedPipes: number;
  sentPipes: number;
  lockSince: string | null;
  decisionReason: string | null;
  createdAt: string;
}

export interface OrderLine {
  id: string;
  moldId: string;
  moldCode: string;
  moldWidthMm: string | null;
  moldLengthMm: string | null;
  gaugeId: string;
  gaugeName: string;
  pipes: number;
  weightKg: string | null;
  avgKgPerPipe: string | null;
  baseRatePerLength: string | null;
  ratePerLength: string | null;
  amount: string | null;
  sentPipes: number;
  lockedPipes: number;
  shortLeft: number;
  freePipes: number;
}

export interface HistoryEntry {
  action: string;
  at: string;
  byName: string | null;
  note: string | null;
  before: { price_pct?: number | null; lines?: { mold_code: string; gauge_name: string; pipes: number }[] } | null;
  after: { price_pct?: number | null; lines?: { mold_code: string; gauge_name: string; pipes: number }[]; pipes?: number } | null;
}

export interface OrderDetail extends Omit<OrderRow, 'sizes' | 'pipes' | 'shortSizes' | 'lockedPipes' | 'sentPipes'> {
  customerId: string;
  customerCode: string;
  customerPhone: string;
  subtotal: string | null;
  taxAmount: string | null;
  taxRatePct: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  closeReason: string | null;
  cancelReason: string | null;
  lines: OrderLine[];
  history: HistoryEntry[];
}

/** "SQ-25 · 25 × 25 mm · 16 G" */
export const sizeTitle = (size: Pick<SizeOption, 'moldCode' | 'moldWidthMm' | 'moldLengthMm' | 'gaugeName'>) =>
  `${moldLabel({ code: size.moldCode, widthMm: size.moldWidthMm, lengthMm: size.moldLengthMm })} · ${size.gaugeName}`;
export const sizeKey = (size: { moldId: string; gaugeId: string }) => `${size.moldId}:${size.gaugeId}`;

// ---- Weight --------------------------------------------------------------------------------------------------------

const GRAMS = /^\d{1,15}(\.\d{1,3})?$/;
/** kg as the database returns it ("19.000") in grams; null for none. */
export function toGrams(kg: string | null): number | null {
  if (kg === null) return null;
  const value = kg.trim();
  if (!GRAMS.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
}
/** "1,824 kg": whole kg with commas (half up). */
export const kgText = (grams: number) => `${groupInt(Math.round(grams / 1000))} kg`;
/** 1312 → "1,312" */
export const groupInt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** A line's weight: pipes × average kg per pipe (FR-SAL-012); null when no bundle of the size was ever made. */
export const lineGrams = (pipes: number, avgKgPerPipe: string | null) => {
  const grams = toGrams(avgKgPerPipe);
  return grams === null ? null : pipes * grams;
};

// ---- Money ---------------------------------------------------------------------------------------------------------

const halfUp = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator;

/** Rate per length in paise at the order's % (FR-SAL-013): base × (1 + %), in whole rupees. */
export function ratePaise(basePaise: number, pct: number): number {
  return Number(halfUp(BigInt(basePaise) * BigInt(100 + pct), 10000n)) * 100;
}

/** "Rs 485,760" */
export const rupees = (paise: number) => `Rs ${groupRupees(paise)}`;
export const savedRupees = (amount: string | null) => (amount === null ? '–' : rupees(toPaise(amount) ?? 0));

export interface PricedLine { pipes: number; baseRatePerLength: string | null; avgKgPerPipe: string | null }
export interface OrderTotals {
  basePaise: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  grams: number;
  unknownLines: number;
  /** Average Rs/kg in paise per kg over the lines with a weight; null when no line has one. */
  avgPerKgPaise: number | null;
  /** A line with no price today: the order can't be submitted. */
  unpriced: number;
}

/** What Submit will save (FR-SAL-012, 013), the way price_order works it out. */
export function orderTotals(lines: readonly PricedLine[], pct: number, withTax: boolean, taxRatePct: string): OrderTotals {
  let basePaise = 0;
  let subtotalPaise = 0;
  let grams = 0;
  let kgAmount = 0;
  let unknownLines = 0;
  let unpriced = 0;
  for (const line of lines) {
    const base = line.baseRatePerLength === null ? null : toPaise(line.baseRatePerLength);
    if (base === null) { unpriced += 1; continue; }
    const amount = ratePaise(base, pct) * line.pipes;
    basePaise += base * line.pipes;
    subtotalPaise += amount;
    const weight = lineGrams(line.pipes, line.avgKgPerPipe);
    if (weight === null) unknownLines += 1;
    else { grams += weight; kgAmount += amount; }
  }
  const rateBp = withTax ? toPaise(taxRatePct) ?? 0 : 0;
  const taxPaise = Number(halfUp(BigInt(subtotalPaise) * BigInt(rateBp), 10000n));
  const avgPerKgPaise = grams > 0 ? Number(halfUp(BigInt(kgAmount) * 1000n, BigInt(grams))) : null;
  return { basePaise, subtotalPaise, taxPaise, totalPaise: subtotalPaise + taxPaise, grams, unknownLines, avgPerKgPaise, unpriced };
}

/** The typed % (FR-SAL-013): a whole number from −20 to +15. Null = fine. */
export function pctError(text: string, t: Translate = english): string | null {
  const value = text.trim().replace(/^\+/, '').replace(/^−/, '-');
  if (!/^-?\d{1,3}$/.test(value)) return t('orders.pct.error');
  const pct = Number(value);
  return pct < PCT_MIN || pct > PCT_MAX ? t('orders.pct.error') : null;
}
export const parsePct = (text: string) => Number(text.trim().replace(/^\+/, '').replace(/^−/, '-'));
/** "+10%", "−5%", "0%" */
export const pctLabel = (pct: number) => (pct > 0 ? `+${pct}%` : pct < 0 ? `−${-pct}%` : '0%');
/** − / + steps, kept inside −20 … +15. */
export const stepPct = (pct: number, step: number) => Math.min(PCT_MAX, Math.max(PCT_MIN, pct + step));

// ---- Lines ---------------------------------------------------------------------------------------------------------

export interface DraftLine { key: string; moldId: string | null; gaugeId: string | null; pipes: string }
export type LineError = 'size' | 'pipes' | 'duplicate' | null;

const PIPES = /^\d{1,5}$/;
export const pipesValue = (text: string) => (PIPES.test(text.trim()) && Number(text) > 0 ? Number(text) : null);

/** A line's problem, as save_order has it: a size, pipes 1 … 99999, one line per size. */
export function lineErrors(lines: readonly DraftLine[]): LineError[] {
  return lines.map((line, index) => {
    if (!line.moldId || !line.gaugeId) return 'size';
    if (pipesValue(line.pipes) === null) return 'pipes';
    const twice = lines.findIndex((other) => other.moldId === line.moldId && other.gaugeId === line.gaugeId) !== index;
    return twice ? 'duplicate' : null;
  });
}

/** The lines as save_order takes them. */
export const linesPayload = (lines: readonly DraftLine[]) =>
  lines.map((line) => ({ mold_id: line.moldId, gauge_id: line.gaugeId, pipes: pipesValue(line.pipes) }));

/** How much of a line is free now and what would go to Short orders (SAL-ORDER-SIZE, SAL-APPROVE). */
export function lineStock(pipes: number, free: number) {
  const locks = Math.min(pipes, Math.max(0, free));
  return { locks, short: pipes - locks };
}

// ---- Lists ---------------------------------------------------------------------------------------------------------

export type OrderFilter = 'open' | 'closed' | 'all';

/** SAL-ORDERS search: customer or SO number. */
export function matchesOrder(order: Pick<OrderRow, 'code' | 'customerName' | 'customerCity'>, search: string): boolean {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  return [order.code, order.customerName, order.customerCity].some((text) => text.toLowerCase().includes(query));
}

export function shownOrders(orders: readonly OrderRow[], filter: OrderFilter, search: string): OrderRow[] {
  return orders.filter((order) => (filter === 'all' || (filter === 'open') === isOpenOrder(order.status)) && matchesOrder(order, search));
}

/** CEO Approvals (FR-SAL-015): Pending, or Approved (approved and partly dispatched; closed ones are in Orders). */
export const approvalOrders = (orders: readonly OrderRow[], tab: 'pending' | 'approved') =>
  orders.filter((order) => (tab === 'pending' ? order.status === 'pending' : order.status === 'approved' || order.status === 'partly'));

/** Locked more than 10 days without dispatch (FR-SAL-015). */
export function lockIsOld(order: Pick<OrderRow, 'lockedPipes' | 'lockSince'>, now: Date): boolean {
  if (order.lockedPipes <= 0 || !order.lockSince) return false;
  return now.getTime() - new Date(order.lockSince).getTime() > LOCK_AMBER_DAYS * 24 * 60 * 60 * 1000;
}

/** "2 sizes · 72 pipes · 1,312 kg" (+ " (1 size without weight)"). */
export function orderSummary(order: Pick<OrderRow, 'sizes' | 'pipes' | 'totalKg' | 'kgUnknownLines'>, t: Translate = english): string {
  const parts = [t(order.sizes === 1 ? 'orders.sizes.one' : 'orders.sizes.other', { n: order.sizes }), pipesText(order.pipes, t)];
  const grams = toGrams(order.totalKg);
  if (grams !== null && grams > 0) parts.push(kgText(grams));
  return parts.join(' · ') + unknownText(order.kgUnknownLines, t);
}

export const pipesText = (pipes: number, t: Translate = english) => t(pipes === 1 ? 'orders.pipes.one' : 'orders.pipes.other', { n: groupInt(pipes) });
/** " (1 size without weight)" when some lines have no weight yet (FR-SAL-012). */
export const unknownText = (n: number, t: Translate = english) =>
  (n > 0 ? ` ${t(n === 1 ? 'orders.noWeight.one' : 'orders.noWeight.other', { n })}` : '');

/** "Rs 269.87 / kg" */
export const perKgText = (paise: number | null, t: Translate = english) => (paise === null ? '–' : t('orders.perKg', { rate: groupRupees(paise) }));

/** Where a database refusal belongs on the order form. */
export function orderErrorPlace(message: string): 'customer' | 'date' | 'reference' | 'lines' | 'pct' | 'form' {
  if (/^(Choose the customer|Customer )/.test(message)) return 'customer';
  if (message.startsWith('Choose the required date')) return 'date';
  if (message.startsWith('Reference')) return 'reference';
  if (/^(Use −20|Enter the %)/.test(message)) return 'pct';
  if (/^(Add at least one size|Choose the pipe size|Choose a gauge|Mold |Gauge |Pipes )/.test(message) || / is on two lines| has no price/.test(message)) return 'lines';
  return 'form';
}
