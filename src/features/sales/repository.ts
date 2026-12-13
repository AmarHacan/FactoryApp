import { supabase } from '@/src/lib/supabase';
import type { DraftLine, HistoryEntry, LinePct, OrderDetail, OrderLine, OrderOptions, OrderRow, OrderStatus, PriceMode } from './order-logic';
import { linePctsPayload, linesPayload } from './order-logic';
import type { PriceGridRow, PriceSetResult } from './price-grid-logic';
import type { Customer, CustomerInput, Price } from './sales-logic';

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
const num = (value: unknown) => (value === null || value === undefined ? 0 : Number(value));
type Json = Record<string, unknown>;

/** The order fields both the list and one order return. */
const orderBase = (row: Json) => ({
  id: String(row.id), code: String(row.code), status: String(row.status) as OrderStatus, customerName: String(row.customer_name),
  customerCity: String(row.customer_city), salespersonName: text(row.salesperson_name), mine: Boolean(row.mine),
  requiredOn: String(row.required_on), reference: text(row.reference), pricePct: row.price_pct === null ? null : num(row.price_pct),
  // Before PROP-042 there is no mode or overall %: every order has one %.
  priceMode: (row.price_mode === 'line' ? 'line' : 'order') as PriceMode, overallPct: text(row.overall_pct),
  withTax: Boolean(row.with_tax), total: text(row.total), totalKg: text(row.total_kg), kgUnknownLines: num(row.kg_unknown_lines),
  avgRatePerKg: text(row.avg_rate_per_kg), lockSince: text(row.lock_since), decisionReason: text(row.decision_reason),
  createdAt: String(row.created_at),
});

const toLine = (row: Json): OrderLine => ({
  id: String(row.id), moldId: String(row.mold_id), moldCode: String(row.mold_code), moldWidthMm: text(row.mold_width_mm),
  moldLengthMm: text(row.mold_length_mm), gaugeId: String(row.gauge_id), gaugeName: String(row.gauge_name), pipes: num(row.qty_pipes),
  weightKg: text(row.weight_kg), avgKgPerPipe: text(row.avg_kg_per_pipe), baseRatePerLength: text(row.base_rate_per_length),
  ratePerLength: text(row.rate_per_length), pricePct: row.price_pct === null || row.price_pct === undefined ? null : num(row.price_pct),
  amount: text(row.amount), sentPipes: num(row.sent_pipes), releasedPipes: num(row.released_pipes), lockedPipes: num(row.locked_pipes),
  shortLeft: num(row.short_left), freePipes: num(row.free_pipes), shortCancelledPipes: num(row.short_cancelled_pipes),
});

/** One short order (FR-SAL-021): pipes and kg, no money. */
export interface ShortOrder {
  id: string; orderId: string; orderCode: string; customerName: string; moldCode: string; moldWidthMm: string | null; moldLengthMm: string | null;
  gaugeName: string; needed: number; locked: number; left: number; avgKgPerPipe: string | null; status: 'open' | 'filled'; queuedAt: string;
}
export interface SalesHomeCounts { pending: number | null; sentBack: number | null; shortSizes: number | null; dispatchReady: number | null }
/** The order header as save_order takes it. */
export interface OrderInput { id: string | null; customerId: string; requiredOn: string; reference: string; withTax: boolean; lines: DraftLine[] }

/**
 * Data access for Sales (docs/41 FR-SAL-003 to FR-SAL-025). The tables are closed to the app: every read and save
 * goes through a database function that checks the user's key (Customers, Prices, Sales orders, Approvals, Short
 * orders), so money never reaches a user without a Sales orders, Approvals or Prices key (FR-SAL-024).
 */
export class SalesRepository {
  async listCustomers(): Promise<Customer[]> {
    const { data, error } = await supabase.rpc('list_customers');
    if (error) throw error;
    type Row = { id: string; code: string; name: string; city: string; address: string | null; phone: string; is_active: boolean };
    return ((data ?? []) as Row[]).map((row) => ({
      id: String(row.id), code: String(row.code), name: String(row.name), city: String(row.city), address: text(row.address),
      phone: String(row.phone), isActive: Boolean(row.is_active),
    }));
  }

  /** Returns the customer's id and code (issued on add). */
  async saveCustomer(input: CustomerInput): Promise<{ id: string; code: string }> {
    const { data, error } = await supabase.rpc('save_customer', {
      p_customer_id: input.id, p_name: input.name.trim(), p_city: input.city.trim(), p_address: input.address.trim() || null,
      p_phone: input.phone.trim(), p_is_active: input.isActive,
    });
    if (error) throw error;
    const saved = data as { id: string; code: string };
    return { id: String(saved.id), code: String(saved.code) };
  }

  async listPrices(): Promise<Price[]> {
    const { data, error } = await supabase.rpc('list_pipe_prices');
    if (error) throw error;
    type Row = { id: string; mold_id: string; mold_code: string; mold_width_mm: unknown; mold_length_mm: unknown; gauge_id: string;
      gauge_name: string; rate_per_length: unknown; effective_from: string; replaced_from: string | null; is_active: boolean };
    return ((data ?? []) as Row[]).map((row) => ({
      id: String(row.id), moldId: String(row.mold_id), moldCode: String(row.mold_code), moldWidthMm: text(row.mold_width_mm),
      moldLengthMm: text(row.mold_length_mm), gaugeId: String(row.gauge_id), gaugeName: String(row.gauge_name),
      ratePerLength: String(row.rate_per_length), effectiveFrom: String(row.effective_from), replacedFrom: text(row.replaced_from),
      isActive: Boolean(row.is_active),
    }));
  }

  async savePrice(input: { id: string | null; moldId: string; gaugeId: string; ratePerLength: string; effectiveFrom: string; isActive: boolean }) {
    const { data, error } = await supabase.rpc('save_pipe_price', {
      p_price_id: input.id, p_mold_id: input.moldId, p_gauge_id: input.gaugeId, p_rate_per_length: input.ratePerLength,
      p_effective_from: input.effectiveFrom, p_is_active: input.isActive,
    });
    if (error) throw error;
    return String(data);
  }

  /** Prices › Grid (FR-SAL-026): every active size × active gauge with its weight range and active price. */
  async priceGrid(): Promise<PriceGridRow[]> {
    const { data, error } = await supabase.rpc('price_grid');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((row) => ({
      moldId: String(row.mold_id), moldCode: String(row.mold_code), moldWidthMm: text(row.mold_width_mm), moldLengthMm: text(row.mold_length_mm),
      stripWidthMm: String(row.strip_width_mm), gaugeId: text(row.gauge_id), gaugeName: text(row.gauge_name), gaugeKey: text(row.gauge_key),
      thicknessFromMm: text(row.thickness_from_mm), stdWeightMinKg: text(row.std_weight_min_kg), stdWeightMaxKg: text(row.std_weight_max_kg),
      priceId: text(row.price_id), ratePerLength: text(row.rate_per_length), effectiveFrom: text(row.effective_from),
    }));
  }

  /** Set a price from the grid (FR-SAL-027), with same strip on for the other sizes, in one save. */
  async savePriceSet(input: { moldId: string; gaugeId: string; ratePerLength: string; effectiveFrom: string; sameStrip: boolean }): Promise<PriceSetResult> {
    const { data, error } = await supabase.rpc('save_pipe_price_set', {
      p_mold_id: input.moldId, p_gauge_id: input.gaugeId, p_rate_per_length: input.ratePerLength, p_effective_from: input.effectiveFrom,
      p_same_strip: input.sameStrip,
    });
    if (error) throw error;
    const result = (data ?? {}) as { saved?: Json[]; skipped?: Json[] };
    return {
      saved: (result.saved ?? []).map((item) => ({
        priceId: String(item.price_id), moldId: String(item.mold_id), moldCode: String(item.mold_code), gaugeName: String(item.gauge_name),
        tapped: Boolean(item.tapped),
      })),
      skipped: (result.skipped ?? []).map((item) => ({
        moldId: String(item.mold_id), moldCode: String(item.mold_code), gaugeName: String(item.gauge_name), effectiveFrom: String(item.effective_from),
      })),
    };
  }

  async taxRate(): Promise<string> {
    const { data, error } = await supabase.rpc('sales_tax_rate');
    if (error) throw error;
    return String(data);
  }

  async saveTaxRate(pct: string): Promise<string> {
    const { data, error } = await supabase.rpc('save_tax_rate', { p_pct: pct });
    if (error) throw error;
    return String(data);
  }

  // ---- Orders (SAL-002, FR-SAL-009 to 025) -------------------------------------------------------------------------

  async orderOptions(): Promise<OrderOptions> {
    const { data, error } = await supabase.rpc('sales_order_options');
    if (error) throw error;
    const row = data as { tax_rate_pct: unknown; customers: Json[]; sizes: Json[]; per_size?: unknown };
    return {
      taxRatePct: String(row.tax_rate_pct), perSize: row.per_size === true,
      customers: (row.customers ?? []).map((c) => ({ id: String(c.id), code: String(c.code), name: String(c.name), city: String(c.city), phone: String(c.phone) })),
      sizes: (row.sizes ?? []).map((size) => ({
        moldId: String(size.mold_id), moldCode: String(size.mold_code), moldWidthMm: text(size.mold_width_mm), moldLengthMm: text(size.mold_length_mm),
        gaugeId: String(size.gauge_id), gaugeName: String(size.gauge_name), inStock: num(size.in_stock), locked: num(size.locked),
        free: num(size.free), avgKgPerPipe: text(size.avg_kg_per_pipe), baseRatePerLength: text(size.base_rate_per_length), active: Boolean(size.active),
      })),
    };
  }

  async listOrders(): Promise<OrderRow[]> {
    const { data, error } = await supabase.rpc('list_sales_orders');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((row) => ({
      ...orderBase(row), sizes: num(row.sizes), pipes: num(row.pipes), shortSizes: num(row.short_sizes), lockedPipes: num(row.locked_pipes),
      sentPipes: num(row.sent_pipes),
    }));
  }

  /** One order, or null when it is gone or not visible to this user. */
  async getOrder(id: string): Promise<OrderDetail | null> {
    const { data, error } = await supabase.rpc('get_sales_order', { p_order_id: id });
    if (error) throw error;
    if (!data) return null;
    const row = data as Json;
    return {
      ...orderBase(row), customerId: String(row.customer_id), customerCode: String(row.customer_code), customerPhone: String(row.customer_phone),
      subtotal: text(row.subtotal), taxAmount: text(row.tax_amount), taxRatePct: text(row.tax_rate_pct), submittedAt: text(row.submitted_at),
      approvedAt: text(row.approved_at), closeReason: text(row.close_reason), cancelReason: text(row.cancel_reason),
      lines: ((row.lines ?? []) as Json[]).map(toLine),
      history: ((row.history ?? []) as Json[]).map((entry) => ({
        action: String(entry.action), at: String(entry.at), byName: text(entry.by_name), note: text(entry.note),
        before: (entry.before ?? null) as HistoryEntry['before'], after: (entry.after ?? null) as HistoryEntry['after'],
      })),
    };
  }

  /** Returns the order's id and code (SO-0001…, issued on the first save). */
  async saveOrder(input: OrderInput): Promise<{ id: string; code: string }> {
    const { data, error } = await supabase.rpc('save_order', {
      p_order_id: input.id, p_customer_id: input.customerId, p_required_on: input.requiredOn, p_reference: input.reference.trim() || null,
      p_with_tax: input.withTax, p_lines: linesPayload(input.lines),
    });
    if (error) throw error;
    return data as { id: string; code: string };
  }

  /** One % for the order, or a % per size (linePcts, FR-SAL-032; sent only then, so the call works before PROP-042 too). */
  async submitOrder(id: string, pct: number, linePcts?: readonly LinePct[] | null) {
    const { error } = await supabase.rpc('submit_order', {
      p_order_id: id, p_pct: pct, ...(linePcts ? { p_line_pcts: linePctsPayload(linePcts) } : {}),
    });
    if (error) throw error;
  }

  async ceoEditOrder(input: { id: string; lines: DraftLine[]; pct: number; withTax: boolean; linePcts?: readonly LinePct[] | null }) {
    const { error } = await supabase.rpc('ceo_edit_order', {
      p_order_id: input.id, p_lines: linesPayload(input.lines), p_pct: input.pct, p_with_tax: input.withTax,
      ...(input.linePcts ? { p_line_pcts: linePctsPayload(input.linePcts) } : {}),
    });
    if (error) throw error;
  }

  /** send_back_order, reject_order, close_order_short, cancel_order: an order and a reason. */
  async decide(action: 'send_back' | 'reject' | 'close_short' | 'cancel', id: string, reason: string) {
    const fn = { send_back: 'send_back_order', reject: 'reject_order', close_short: 'close_order_short', cancel: 'cancel_order' }[action];
    const { error } = await supabase.rpc(fn, { p_order_id: id, p_reason: reason.trim() || null });
    if (error) throw error;
  }

  /** Returns the pipes locked now and the pipes sent to Short orders. */
  async approveOrder(id: string): Promise<{ locked: number; short: number }> {
    const { data, error } = await supabase.rpc('approve_order', { p_order_id: id });
    if (error) throw error;
    const row = data as Json;
    return { locked: num(row.locked), short: num(row.short) };
  }

  async listShortOrders(): Promise<ShortOrder[]> {
    const { data, error } = await supabase.rpc('list_short_orders');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((row) => ({
      id: String(row.id), orderId: String(row.order_id), orderCode: String(row.order_code), customerName: String(row.customer_name),
      moldCode: String(row.mold_code), moldWidthMm: text(row.mold_width_mm), moldLengthMm: text(row.mold_length_mm), gaugeName: String(row.gauge_name),
      needed: num(row.needed_pipes), locked: num(row.locked_pipes), left: num(row.left_pipes), avgKgPerPipe: text(row.avg_kg_per_pipe),
      status: row.status === 'filled' ? 'filled' : 'open', queuedAt: String(row.queued_at),
    }));
  }

  async homeCounts(): Promise<SalesHomeCounts> {
    const { data, error } = await supabase.rpc('sales_home_counts');
    if (error) throw error;
    const row = (data ?? {}) as Json;
    const count = (value: unknown) => (value === null || value === undefined ? null : Number(value));
    return { pending: count(row.pending), sentBack: count(row.sent_back), shortSizes: count(row.short_sizes), dispatchReady: count(row.dispatch_ready) };
  }
}
