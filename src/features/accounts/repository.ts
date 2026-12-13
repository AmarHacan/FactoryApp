import { supabase } from '@/src/lib/supabase';
import type { Invoice, InvoiceDraft, InvoiceLine, InvoiceRow, InvoiceStatus, ToInvoiceRow } from './accounts-logic';

type Json = Record<string, unknown>;
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const num = (value: unknown) => (value === null || value === undefined ? 0 : Number(value));

const toLine = (x: Json): InvoiceLine => ({
  lineId: str(x.line_id), lineNo: num(x.line_no), moldCode: str(x.mold_code), moldWidthMm: text(x.mold_width_mm),
  moldLengthMm: text(x.mold_length_mm), gaugeName: str(x.gauge_name), pipes: num(x.pipes), ratePerLength: str(x.rate_per_length), amount: str(x.amount),
});

const toInvoice = (data: unknown): Invoice => {
  const r = (data ?? {}) as Json;
  return {
    id: str(r.id), code: str(r.code), status: str(r.status) as InvoiceStatus, dispatchId: str(r.dispatch_id), dispatchCode: str(r.dispatch_code),
    challanCode: text(r.challan_code), dispatchDate: text(r.dispatch_date), vehicleNo: text(r.vehicle_no), driver: text(r.driver),
    orderId: str(r.order_id), orderCode: str(r.order_code), reference: text(r.reference), customerName: str(r.customer_name),
    customerCity: text(r.customer_city), customerAddress: text(r.customer_address), customerPhone: text(r.customer_phone), pipes: num(r.pipes),
    subtotal: str(r.subtotal), withTax: r.with_tax === true, taxRatePct: text(r.tax_rate_pct), taxAmount: str(r.tax_amount), total: str(r.total),
    issuedAt: str(r.issued_at), issuedByName: text(r.issued_by_name), voidedAt: text(r.voided_at), voidedByName: text(r.voided_by_name),
    voidReason: text(r.void_reason), replacedBy: text(r.replaced_by), already: r.already === true,
    lines: ((r.lines ?? []) as Json[]).map(toLine),
  };
};

/** Accounts (ACT-001): the stable reads and the two writes, issue_invoice and void_invoice. */
export class AccountsRepository {
  async counts(): Promise<{ toInvoice: number | null }> {
    const { data, error } = await supabase.rpc('accounts_counts');
    if (error) throw error;
    const r = (data ?? {}) as Json;
    return { toInvoice: r.to_invoice === null || r.to_invoice === undefined ? null : Number(r.to_invoice) };
  }

  async toInvoice(): Promise<ToInvoiceRow[]> {
    const { data, error } = await supabase.rpc('list_to_invoice');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((r) => ({
      dispatchId: str(r.dispatch_id), code: str(r.code), challanCode: text(r.challan_code), orderId: str(r.order_id), orderCode: str(r.order_code),
      customerName: str(r.customer_name), dispatchDate: text(r.dispatch_date), sizes: num(r.sizes), pipes: num(r.pipes), total: str(r.total),
      lastVoid: text(r.last_void),
    }));
  }

  async invoices(): Promise<InvoiceRow[]> {
    const { data, error } = await supabase.rpc('list_invoices');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((r) => ({
      id: str(r.id), code: str(r.code), status: str(r.status) as InvoiceStatus, issuedAt: str(r.issued_at), dispatchId: str(r.dispatch_id),
      dispatchCode: str(r.dispatch_code), challanCode: text(r.challan_code), orderCode: str(r.order_code), customerId: str(r.customer_id),
      customerName: str(r.customer_name), pipes: num(r.pipes), total: str(r.total), voidReason: text(r.void_reason), replacedBy: text(r.replaced_by),
    }));
  }

  async draft(dispatchId: string): Promise<InvoiceDraft | null> {
    const { data, error } = await supabase.rpc('get_invoice_draft', { p_dispatch_id: dispatchId });
    if (error) throw error;
    if (!data) return null;
    const r = data as Json;
    return {
      dispatchId: str(r.dispatch_id), code: str(r.code), status: str(r.status), challanCode: text(r.challan_code), dispatchDate: text(r.dispatch_date),
      vehicleNo: text(r.vehicle_no), driver: text(r.driver), orderId: str(r.order_id), orderCode: str(r.order_code), reference: text(r.reference),
      customerName: str(r.customer_name), customerCity: text(r.customer_city), customerAddress: text(r.customer_address),
      customerPhone: text(r.customer_phone), pipes: num(r.pipes), subtotal: str(r.subtotal), withTax: r.with_tax === true,
      taxRatePct: text(r.tax_rate_pct), taxAmount: str(r.tax_amount), total: str(r.total), unpriced: r.unpriced === true,
      lines: ((r.lines ?? []) as Json[]).map(toLine), liveInvoiceId: text(r.live_invoice_id), nextInvoice: str(r.next_invoice),
    };
  }

  async invoice(id: string): Promise<Invoice | null> {
    const { data, error } = await supabase.rpc('get_invoice', { p_invoice_id: id });
    if (error) throw error;
    return data ? toInvoice(data) : null;
  }

  async issue(dispatchId: string): Promise<Invoice> {
    const { data, error } = await supabase.rpc('issue_invoice', { p_dispatch_id: dispatchId });
    if (error) throw error;
    return toInvoice(data);
  }

  async void(id: string, reason: string): Promise<Invoice> {
    const { data, error } = await supabase.rpc('void_invoice', { p_invoice_id: id, p_reason: reason.trim() });
    if (error) throw error;
    return toInvoice(data);
  }
}
