import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  approvalOrders, kgText, lineErrors, lineGrams, lineStock, lockIsOld, matchesOrder, orderErrorPlace, orderSummary, orderTotals, pctError,
  linePctsPayload, overallLabel, overallTenths, pctLabel, ratePaise, shownOrders, stepPct, tenthsOf, toGrams,
} from './order-logic.ts';
import { sizeLockText } from '../pipe-making/pipe-logic.ts';

const row = (over = {}) => ({
  id: 'o', code: 'SO-0001', status: 'pending', customerName: 'Al-Madina Traders', customerCity: 'Lahore', salespersonName: 'Kamran', mine: true,
  requiredOn: '2026-12-12', reference: null, pricePct: 10, withTax: false, total: '485760.00', totalKg: '1800.000', kgUnknownLines: 0,
  avgRatePerKg: '269.87', sizes: 1, pipes: 96, shortSizes: 0, lockedPipes: 0, sentPipes: 0, lockSince: null, decisionReason: null,
  createdAt: '2026-12-06T09:00:00Z', ...over,
});

describe('order money and weight (FR-SAL-012, 013), as price_order works it out', () => {
  it('rate per length = base × (1 + %) in whole rupees', () => {
    assert.equal(ratePaise(460000, 10), 506000);
    assert.equal(ratePaise(475000, 10), 522500);
    assert.equal(ratePaise(475000, -5), 451300); // 4,512.5 → 4,513
  });
  it('totals, tax and the average Rs/kg over the lines with a weight', () => {
    const lines = [
      { pipes: 96, baseRatePerLength: '4600.00', avgKgPerPipe: '19.000' },
      { pipes: 24, baseRatePerLength: '4750.00', avgKgPerPipe: null },
    ];
    const totals = orderTotals(lines, 10, false, '18.00');
    assert.equal(totals.subtotalPaise, 61116000);
    assert.equal(totals.taxPaise, 0);
    assert.equal(totals.grams, 1824000);
    assert.equal(totals.unknownLines, 1);
    assert.equal(totals.avgPerKgPaise, 26632); // 485,760 ÷ 1,824 = 266.32
    const taxed = orderTotals([{ pipes: 100, baseRatePerLength: '4600', avgKgPerPipe: null }, { pipes: 24, baseRatePerLength: '4750', avgKgPerPipe: null }],
      0, true, '18.00');
    assert.deepEqual([taxed.subtotalPaise, taxed.taxPaise, taxed.totalPaise, taxed.avgPerKgPaise], [57400000, 10332000, 67732000, null]);
  });
  it('Per size (FR-SAL-032): each line at its own %, the overall % = total ÷ base total − 1, one decimal', () => {
    const lines = [
      { pipes: 24, baseRatePerLength: '5000.00', avgKgPerPipe: '20.000', pct: -3 },
      { pipes: 48, baseRatePerLength: '3480.00', avgKgPerPipe: '17.333', pct: -8 },
    ];
    const totals = orderTotals(lines, 0, false, '18.00');
    assert.equal(totals.subtotalPaise, 27009600); // 116,400 + 153,696
    assert.equal(totals.basePaise, 28704000);
    assert.equal(overallTenths(totals.basePaise, totals.subtotalPaise), -59);
    assert.equal(overallLabel(-59), '−5.9%');
    assert.equal(overallTenths(100, 110), 100);
    assert.equal(overallLabel(100), '+10.0%');
    assert.equal(overallLabel(0), '0.0%');
    assert.equal(overallTenths(0, 0), null);
    // a line with no % of its own uses the order's
    assert.equal(orderTotals([{ ...lines[0], pct: undefined }], 10, false, '18').subtotalPaise, 13200000);
  });
  it('the overall % from the database, and the % per size sent by size', () => {
    assert.equal(tenthsOf('-5.9'), -59);
    assert.equal(tenthsOf('10.0'), 100);
    assert.equal(tenthsOf(null), null);
    assert.equal(tenthsOf(''), null);
    assert.deepEqual(linePctsPayload([{ moldId: 'm', gaugeId: 'g', pct: -3 }]), [{ mold_id: 'm', gauge_id: 'g', pct: -3 }]);
  });
  it('a size with no price is counted, never priced', () => {
    assert.equal(orderTotals([{ pipes: 5, baseRatePerLength: null, avgKgPerPipe: null }], 0, false, '18').unpriced, 1);
  });
  it('weight = pipes × average kg per pipe; unknown when no bundle was made', () => {
    assert.equal(toGrams('19.000'), 19000);
    assert.equal(lineGrams(96, '18.750'), 1800000);
    assert.equal(lineGrams(96, null), null);
    assert.equal(kgText(1312400), '1,312 kg');
  });
});

describe('the one % (FR-SAL-013)', () => {
  it('whole numbers from −20 to +15', () => {
    assert.equal(pctError('10'), null);
    assert.equal(pctError('+15'), null);
    assert.equal(pctError('−20'), null);
    assert.equal(pctError('16'), 'Use −20% to +15%.');
    assert.equal(pctError('-21'), 'Use −20% to +15%.');
    assert.equal(pctError('2.5'), 'Use −20% to +15%.');
    assert.equal(pctError(''), 'Use −20% to +15%.');
    assert.deepEqual([pctLabel(10), pctLabel(-5), pctLabel(0)], ['+10%', '−5%', '0%']);
    assert.deepEqual([stepPct(15, 1), stepPct(-20, -1), stepPct(0, 1)], [15, -20, 1]);
  });
});

describe('lines (FR-SAL-011, 019)', () => {
  it('each line needs a size and 1 … 99999 pipes; a size is on one line', () => {
    const line = (over) => ({ key: 'k', moldId: 'm', gaugeId: 'g', pipes: '10', ...over });
    assert.deepEqual(lineErrors([line({ moldId: null }), line({ gaugeId: 'h', pipes: '0' }), line({}), line({ key: 'z' })]), ['size', 'pipes', null, 'duplicate']);
  });
  it('approval locks what is free; the rest goes to Short orders', () => {
    assert.deepEqual(lineStock(96, 192), { locks: 96, short: 0 });
    assert.deepEqual(lineStock(150, 92), { locks: 92, short: 58 });
    assert.deepEqual(lineStock(24, 0), { locks: 0, short: 24 });
  });
});

describe('lists (FR-SAL-010, 015)', () => {
  it('Open / Closed / All and search by customer or SO number', () => {
    const orders = [row(), row({ id: 'p', code: 'SO-0002', status: 'cancelled', customerName: 'Hassan Pipe House' })];
    assert.deepEqual(shownOrders(orders, 'open', '').map((o) => o.id), ['o']);
    assert.deepEqual(shownOrders(orders, 'closed', '').map((o) => o.id), ['p']);
    assert.deepEqual(shownOrders(orders, 'all', 'hassan').map((o) => o.id), ['p']);
    assert.equal(matchesOrder(row(), 'so-0001'), true);
  });
  it('Approvals: Pending, and Approved with partly sent', () => {
    const orders = [row(), row({ id: 'a', status: 'approved' }), row({ id: 'b', status: 'partly' }), row({ id: 'c', status: 'closed' })];
    assert.deepEqual(approvalOrders(orders, 'pending').map((o) => o.id), ['o']);
    assert.deepEqual(approvalOrders(orders, 'approved').map((o) => o.id), ['a', 'b']);
  });
  it('locks older than 10 days are flagged', () => {
    const now = new Date('2026-12-20T00:00:00Z');
    assert.equal(lockIsOld({ lockedPipes: 10, lockSince: '2026-12-05T00:00:00Z' }, now), true);
    assert.equal(lockIsOld({ lockedPipes: 10, lockSince: '2026-12-12T00:00:00Z' }, now), false);
    assert.equal(lockIsOld({ lockedPipes: 0, lockSince: '2026-12-01T00:00:00Z' }, now), false);
  });
  it('summary: sizes · pipes · kg, and sizes without weight', () => {
    assert.equal(orderSummary(row({ sizes: 2, pipes: 72, totalKg: '1312.000', kgUnknownLines: 1 })), '2 sizes · 72 pipes · 1,312 kg (1 size without weight)');
  });
  it('a refusal lands on its place', () => {
    assert.equal(orderErrorPlace('Use −20% to +15%.'), 'pct');
    assert.equal(orderErrorPlace('SO-A · 14 G has no price. Ask Admin to add one.'), 'lines');
    assert.equal(orderErrorPlace('Choose the customer'), 'customer');
    assert.equal(orderErrorPlace('This order is no longer pending'), 'form');
  });
});

describe('Pipe making inventory locks (FR-SAL-023)', () => {
  it('all free, locked and free, or fewer pipes than locks', () => {
    assert.equal(sizeLockText(192, undefined), null);
    assert.equal(sizeLockText(192, 0).text, 'all free');
    assert.equal(sizeLockText(192, 72).text, '72 locked · 120 free');
    assert.deepEqual(sizeLockText(68, 72), { text: '72 locked · 4 short of locks', gap: true });
  });
});
