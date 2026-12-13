import { english, type Translate } from '../../i18n/text.ts';
import { escapeHtml } from '../dispatch/dispatch-logic.ts';
import { groupInt, rupees, sizeTitle } from '../sales/order-logic.ts';
import { toPaise } from '../sales/sales-logic.ts';

/**
 * Pure rules for Accounts (ACT-001, accounts-frd FR-ACT-001–009; unit-tested in accounts.test.mjs). Invoices only
 * (DR-20): no payments, balances or paid / unpaid. issue_invoice works out and stores every figure; these only show
 * them. No weight anywhere on an invoice (B9).
 */

export type InvoiceStatus = 'issued' | 'void';

export interface InvoiceLine {
  lineId: string; lineNo: number; moldCode: string; moldWidthMm: string | null; moldLengthMm: string | null; gaugeName: string;
  pipes: number; ratePerLength: string; amount: string;
}

/** To invoice (FR-ACT-003): one posted dispatch with no live invoice. */
export interface ToInvoiceRow {
  dispatchId: string; code: string; challanCode: string | null; orderId: string; orderCode: string; customerName: string;
  dispatchDate: string | null; sizes: number; pipes: number; total: string; lastVoid: string | null;
}

/** The draft (FR-ACT-004): worked out by the server from the loaded sizes and the order's rates and tax. */
export interface InvoiceDraft {
  dispatchId: string; code: string; status: string; challanCode: string | null; dispatchDate: string | null; vehicleNo: string | null;
  driver: string | null; orderId: string; orderCode: string; reference: string | null; customerName: string; customerCity: string | null;
  customerAddress: string | null; customerPhone: string | null; pipes: number; subtotal: string; withTax: boolean; taxRatePct: string | null;
  taxAmount: string; total: string; unpriced: boolean; lines: InvoiceLine[]; liveInvoiceId: string | null; nextInvoice: string;
}

/** An issued (or void) invoice as stored (FR-ACT-006). */
export interface Invoice {
  id: string; code: string; status: InvoiceStatus; dispatchId: string; dispatchCode: string; challanCode: string | null; dispatchDate: string | null;
  vehicleNo: string | null; driver: string | null; orderId: string; orderCode: string; reference: string | null; customerName: string;
  customerCity: string | null; customerAddress: string | null; customerPhone: string | null; pipes: number; subtotal: string; withTax: boolean;
  taxRatePct: string | null; taxAmount: string; total: string; issuedAt: string; issuedByName: string | null; voidedAt: string | null;
  voidedByName: string | null; voidReason: string | null; replacedBy: string | null; already: boolean; lines: InvoiceLine[];
}

/** Invoices tab row (FR-ACT-007). */
export interface InvoiceRow {
  id: string; code: string; status: InvoiceStatus; issuedAt: string; dispatchId: string; dispatchCode: string; challanCode: string | null;
  orderCode: string; customerId: string; customerName: string; pipes: number; total: string; voidReason: string | null; replacedBy: string | null;
}

export const paise = (amount: string | null | undefined) => (amount === null || amount === undefined ? 0 : toPaise(amount) ?? 0);
export const money = (amount: string | null | undefined) => rupees(paise(amount));

export const VOID_REASON_MAX = 200;
/** B5: a void reason of 1–200 characters, as void_invoice checks. */
export const voidReasonOk = (reason: string) => reason.trim().length >= 1 && reason.trim().length <= VOID_REASON_MAX;

// ---- Invoices tab ----------------------------------------------------------------------------------------------------

export interface InvoiceFilter { thisMonth: boolean; customerId: string | null; voided: boolean }
export const NO_FILTER: InvoiceFilter = { thisMonth: false, customerId: null, voided: false };

/** The phone's month of an ISO time ("2026-12"). */
const monthOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/**
 * The rows the chips leave (newest first, as the server sends them). Voided off: every invoice, voided ones struck
 * through; Voided on: only voided ones. This month: issued in the phone's current month.
 */
export function shownInvoices(rows: readonly InvoiceRow[], filter: InvoiceFilter, now: Date): InvoiceRow[] {
  const month = monthOf(now);
  return rows.filter((row) => (!filter.voided || row.status === 'void')
    && (!filter.thisMonth || monthOf(new Date(row.issuedAt)) === month)
    && (filter.customerId === null || row.customerId === filter.customerId));
}

/** The sum bar (FR-ACT-007): count, pipes and Rs of the shown rows; voided rows count only when Voided is on. */
export function invoiceSum(rows: readonly InvoiceRow[], filter: InvoiceFilter): { count: number; pipes: number; totalPaise: number } {
  const counted = filter.voided ? rows : rows.filter((row) => row.status === 'issued');
  return { count: counted.length, pipes: counted.reduce((n, row) => n + row.pipes, 0), totalPaise: counted.reduce((n, row) => n + paise(row.total), 0) };
}

/** The customers of the list, for the Customer chip, by name. */
export function invoiceCustomers(rows: readonly InvoiceRow[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const row of rows) if (!seen.has(row.customerId)) seen.set(row.customerId, row.customerName);
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

// ---- Sales order detail (FR-ACT-008, B7) -----------------------------------------------------------------------------

/** Invoiced = the live invoices of the order's dispatches; not yet invoiced = the order total less that (never below 0). */
export function orderInvoiced(orderTotal: string | null, dispatches: readonly { invoiceTotal: string | null }[]): { invoicedPaise: number; leftPaise: number } {
  const invoicedPaise = dispatches.reduce((n, row) => n + paise(row.invoiceTotal), 0);
  return { invoicedPaise, leftPaise: Math.max(0, paise(orderTotal) - invoicedPaise) };
}

// ---- Texts -------------------------------------------------------------------------------------------------------------

/** FR-ACT-005 toast: "INV-0001 issued · Rs 167,560". */
export const issuedToast = (invoice: Pick<Invoice, 'code' | 'total'>, t: Translate = english) =>
  t('accounts.issued', { code: invoice.code, total: money(invoice.total) });

/**
 * Cancel dispatch refused while the dispatch has a live invoice (B6; private.del_dispatch raises ACT01 "Void {INV} in
 * Accounts first."): the line in the phone's language, or null for any other error.
 */
export function cancelBlockedText(error: unknown, t: Translate = english): string | null {
  const value = error as { code?: unknown; message?: unknown } | null;
  if (value?.code !== 'ACT01') return null;
  const code = /INV-\d+/.exec(String(value.message ?? ''))?.[0] ?? '';
  return t('accounts.cancelBlocked', { code });
}

/** The tax line: "Tax 18%" or "No tax". */
export const taxLabel = (withTax: boolean, taxRatePct: string | null, t: Translate = english) =>
  withTax && taxRatePct !== null ? t('accounts.invoice.tax', { pct: `${Number(taxRatePct)}%` }) : t('accounts.invoice.noTax');

/**
 * The invoice as one HTML page for expo-print (PDF). Size, pipes, rate and Rs; subtotal, tax, total; vehicle and driver.
 * No weight (B9). A void invoice is marked void with its reason.
 */
export function invoiceHtml(invoice: Invoice, dateText: string, t: Translate = english): string {
  const e = (value: string | null | undefined) => escapeHtml(value ?? '–');
  const rows = invoice.lines.map((line) => `<tr><td>${e(sizeTitle(line))}</td><td class="n">${groupInt(line.pipes)}</td>`
    + `<td class="n">${e(money(line.ratePerLength))}</td><td class="n">${e(money(line.amount))}</td></tr>`).join('');
  const void_ = invoice.status === 'void' ? `<p class="void">${e(t('accounts.invoice.void', { reason: invoice.voidReason ?? '' }))}</p>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
body{font-family:sans-serif;color:#1b1b1f;margin:28px;font-size:13px}
h1{font-size:22px;margin:0}h2{font-size:15px;margin:2px 0 14px;font-weight:600;color:#555}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1b1b1f;padding-bottom:10px;margin-bottom:12px}
.no{text-align:right}.no b{font-size:17px}
table{width:100%;border-collapse:collapse;margin:10px 0}td,th{border:1px solid #bbb;padding:6px 8px;text-align:left}
th{background:#f1f1f4}.n{text-align:right}.meta td{border:none;padding:2px 8px 2px 0}
.void{color:#b3261e;font-weight:700;font-size:16px}
</style></head><body>
<div class="top"><div><h1>${e(t('dispatch.challan.company'))}</h1><h2>${e(t('accounts.invoice.heading'))}</h2></div>
<div class="no"><b>${e(invoice.code)}</b><br/>${e(dateText)}</div></div>
${void_}
<table class="meta"><tr><td>${e(t('accounts.invoice.billTo'))}</td><td><b>${e(invoice.customerName)}</b>${invoice.customerCity ? `, ${e(invoice.customerCity)}` : ''}</td></tr>
${invoice.customerAddress ? `<tr><td></td><td>${e(invoice.customerAddress)}</td></tr>` : ''}
${invoice.customerPhone ? `<tr><td>${e(t('dispatch.challan.phone'))}</td><td>${e(invoice.customerPhone)}</td></tr>` : ''}
<tr><td>${e(t('dispatch.challan.order'))}</td><td>${e(invoice.orderCode)}${invoice.reference ? ` · ${e(t('accounts.invoice.po', { po: invoice.reference }))}` : ''}</td></tr>
<tr><td>${e(t('accounts.invoice.challan'))}</td><td>${e(invoice.challanCode)} · ${e(invoice.dispatchCode)}</td></tr>
<tr><td>${e(t('dispatch.challan.vehicle'))}</td><td>${e(invoice.vehicleNo)} · ${e(t('dispatch.challan.driver'))}: ${e(invoice.driver)}</td></tr></table>
<table><tr><th>${e(t('dispatch.challan.size'))}</th><th class="n">${e(t('dispatch.challan.pipes'))}</th><th class="n">${e(t('accounts.invoice.rate'))}</th><th class="n">${e(t('accounts.invoice.amount'))}</th></tr>
${rows}
<tr><td colspan="3">${e(t('accounts.invoice.subtotal'))}</td><td class="n">${e(money(invoice.subtotal))}</td></tr>
<tr><td colspan="3">${e(taxLabel(invoice.withTax, invoice.taxRatePct, t))}</td><td class="n">${e(money(invoice.taxAmount))}</td></tr>
<tr><th colspan="3">${e(t('accounts.invoice.total'))}</th><th class="n">${e(money(invoice.total))}</th></tr></table>
</body></html>`;
}
