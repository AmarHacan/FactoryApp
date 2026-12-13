import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { textFor } from '../../i18n/text.ts';
import {
  cancelBlockedText, invoiceCustomers, invoiceHtml, invoiceSum, issuedToast, money, NO_FILTER, orderInvoiced, shownInvoices, taxLabel,
  voidReasonOk,
} from './accounts-logic.ts';
import { noticeTarget, noticeText, receivableKinds, toNotice } from '../notifications/notification-logic.ts';

const en = textFor('en');
const zh = textFor('zh');

// Sample data only (P-41). Times at midday UTC so the phone's month is the same in Pakistan and in CI (P-35).
const row = (extra) => ({
  id: 'i1', code: 'INV-0001', status: 'issued', issuedAt: '2026-12-10T12:00:00Z', dispatchId: 'd1', dispatchCode: 'DSP-0001',
  challanCode: 'CHL-0001', orderCode: 'SO-0001', customerId: 'c1', customerName: 'Customer A', pipes: 30, total: '167560.00',
  voidReason: null, replacedBy: null, ...extra,
});
const rows = [
  row({ id: 'i3', code: 'INV-0003', customerId: 'c2', customerName: 'Customer B', pipes: 10, total: '1000.00' }),
  row({ id: 'i2', code: 'INV-0002' }),
  row({ id: 'i1', code: 'INV-0001', status: 'void', voidReason: 'Wrong rate', replacedBy: 'INV-0002' }),
  row({ id: 'i0', code: 'INV-0000', issuedAt: '2026-11-10T12:00:00Z', pipes: 5, total: '500.00' }),
];
const now = new Date('2026-12-13T12:00:00Z');

describe('Accounts (ACT-001, accounts-frd FR-ACT-001–009)', () => {
  it('acceptance figures: 40 × 4,494 + 100 × 3,306 = Rs 510,360', () => {
    assert.equal(money('510360.00'), 'Rs 510,360');
    assert.equal(money(String(40 * 4494 + 100 * 3306)), 'Rs 510,360');
  });

  it('Invoices tab: voided rows stay (struck through) unless Voided is on; the sum counts live ones (FR-ACT-007)', () => {
    assert.deepEqual(shownInvoices(rows, NO_FILTER, now).map((r) => r.code), ['INV-0003', 'INV-0002', 'INV-0001', 'INV-0000']);
    assert.deepEqual(invoiceSum(shownInvoices(rows, NO_FILTER, now), NO_FILTER), { count: 3, pipes: 45, totalPaise: 16906000 });
    const voided = { ...NO_FILTER, voided: true };
    assert.deepEqual(shownInvoices(rows, voided, now).map((r) => r.code), ['INV-0001']);
    assert.deepEqual(invoiceSum(shownInvoices(rows, voided, now), voided), { count: 1, pipes: 30, totalPaise: 16756000 });
  });

  it('This month and Customer chips', () => {
    assert.deepEqual(shownInvoices(rows, { ...NO_FILTER, thisMonth: true }, now).map((r) => r.code), ['INV-0003', 'INV-0002', 'INV-0001']);
    assert.deepEqual(shownInvoices(rows, { ...NO_FILTER, customerId: 'c2' }, now).map((r) => r.code), ['INV-0003']);
    assert.deepEqual(invoiceCustomers(rows), [{ id: 'c1', name: 'Customer A' }, { id: 'c2', name: 'Customer B' }]);
  });

  it('Sales order detail: invoiced and not yet invoiced (FR-ACT-008)', () => {
    assert.deepEqual(orderInvoiced('300000.00', [{ invoiceTotal: '167560.00' }, { invoiceTotal: null }]), { invoicedPaise: 16756000, leftPaise: 13244000 });
    assert.deepEqual(orderInvoiced(null, [{ invoiceTotal: '1.00' }]), { invoicedPaise: 100, leftPaise: 0 });
  });

  it('texts: issued toast, tax line, void reason 1–200 (FR-ACT-005, 006)', () => {
    assert.equal(issuedToast({ code: 'INV-0001', total: '167560.00' }, en), 'INV-0001 issued · Rs 167,560');
    assert.equal(issuedToast({ code: 'INV-0001', total: '167560.00' }, zh), 'INV-0001 已开具 · Rs 167,560');
    assert.equal(taxLabel(true, '18.00', en), 'Tax 18%');
    assert.equal(taxLabel(false, null, en), 'No tax');
    assert.equal(voidReasonOk('  '), false);
    assert.equal(voidReasonOk('Wrong rate'), true);
    assert.equal(voidReasonOk('x'.repeat(201)), false);
  });

  it('cancel refused with a live invoice reads in the phone language (B6, ACT01)', () => {
    const error = { code: 'ACT01', message: 'Void INV-0007 in Accounts first.' };
    assert.equal(cancelBlockedText(error, en), 'Void INV-0007 in Accounts first.');
    assert.equal(cancelBlockedText(error, zh), '请先在财务中作废 INV-0007。');
    assert.equal(cancelBlockedText({ code: '42501', message: 'x' }, en), null);
  });

  it('the PDF has rates and Rs but no weight (B9), and escapes text', () => {
    const html = invoiceHtml({
      id: 'i1', code: 'INV-0001', status: 'issued', dispatchId: 'd1', dispatchCode: 'DSP-0001', challanCode: 'CHL-0001', dispatchDate: '2026-12-10',
      vehicleNo: 'TRK-201', driver: 'Driver A', orderId: 'o1', orderCode: 'SO-0001', reference: 'PO-1', customerName: 'Customer <A>',
      customerCity: 'City A', customerAddress: null, customerPhone: null, pipes: 30, subtotal: '142000.00', withTax: true, taxRatePct: '18.00',
      taxAmount: '25560.00', total: '167560.00', issuedAt: '2026-12-10T12:00:00Z', issuedByName: 'Worker 5', voidedAt: null, voidedByName: null,
      voidReason: null, replacedBy: null, already: false,
      lines: [{ lineId: 'l1', lineNo: 1, moldCode: 'AC-A', moldWidthMm: '27', moldLengthMm: '6096', gaugeName: 'AC 14 G', pipes: 20,
        ratePerLength: '4800.00', amount: '96000.00' }],
    }, '10 Dec 2026', en);
    assert.match(html, /Rs 96,000/);
    assert.match(html, /Rs 167,560/);
    assert.match(html, /Customer &lt;A&gt;/);
    assert.doesNotMatch(html, /\bkg\b/i);
  });

  it('notifications: Accounts gets "invoice to make" and opens the draft; the salesperson gets "{INV} issued by {name}"', () => {
    const dispatched = toNotice({ id: 'n1', kind: 'order_dispatched', order_id: 'o1', dispatch_id: 'd1', created_at: '2026-12-13T12:00:00Z', read_at: null,
      params: { code: 'SO-0001', customer: 'Customer A', dispatch: 'DSP-0001', pipes: 30, ordered: 50, to: 'accounts' } });
    assert.deepEqual(noticeText(dispatched, en), { title: 'SO-0001 dispatched · invoice to make', line: 'Customer A · DSP-0001' });
    assert.deepEqual(noticeTarget(dispatched), { screen: 'invoice', pathname: '/invoice', params: { dispatchId: 'd1' } });
    const issued = toNotice({ id: 'n2', kind: 'invoice_issued', order_id: 'o1', dispatch_id: 'd1', created_at: '2026-12-13T12:00:00Z', read_at: null,
      params: { code: 'INV-0001', order: 'SO-0001', customer: 'Customer A', dispatch: 'DSP-0001', by: 'Worker 5' } });
    assert.deepEqual(noticeText(issued, en), { title: 'INV-0001 issued by Worker 5', line: 'SO-0001 · Customer A · DSP-0001' });
    assert.equal(noticeTarget(issued)?.screen, 'sales-order');
    assert.deepEqual(receivableKinds((key) => key === 'accounts.to_invoice'), ['order_dispatched']);
    assert.ok(receivableKinds((key) => key === 'sales_orders.edit').includes('invoice_issued'));
  });
});
