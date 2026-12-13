import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  base64ToBytes, borrowPlan, challanBalance, challanHtml, defaultPipes, driverText, lineCounts, phoneError, dispatchLinesPayload, isLocksMoved, kgExact, lineKgError, loadedGrams,
  filterSalesDispatches, groupByDay, leftToSend, maxPipes, photoPath, pipesError, postedNotice, postMissing, releasePlan, takeFrom,
} from './dispatch-logic.ts';
import { inYard, yardPart } from '../pipe-making/pipe-logic.ts';

const line = (over = {}) => ({
  lineId: 'l1', moldId: 'm', gaugeId: 'g', moldCode: 'SQ-25', moldWidthMm: '25', moldLengthMm: '25', gaugeName: '16 G', qtyPipes: 60,
  sentPipes: 0, releasedPipes: 0, shortCancelledPipes: 0, lockedPipes: 60, inStock: 80, avgKgPerPipe: '19.000', donors: [], ...over,
});

describe('pipes on this vehicle (FR-DSP-008, 009), as post_dispatch takes them', () => {
  it('starts with what is left to send, up to the lock and the stock', () => {
    assert.equal(defaultPipes(line()), 60);
    assert.equal(defaultPipes(line({ sentPipes: 55, lockedPipes: 5 })), 5);
    assert.equal(defaultPipes(line({ lockedPipes: 20, inStock: 12 })), 12, 'a lock larger than stock never offers missing pipes');
  });
  it('more than the lock comes from other orders, newest lock first, only as far as they hold', () => {
    const l = line({ qtyPipes: 40, lockedPipes: 20, inStock: 30, donors: [{ orderId: 'a', orderCode: 'SO-0007', pipes: 3 }, { orderId: 'b', orderCode: 'SO-0004', pipes: 10 }] });
    assert.deepEqual(borrowPlan(l, 20), []);
    assert.deepEqual(borrowPlan(l, 25), [{ orderId: 'a', orderCode: 'SO-0007', pipes: 3 }, { orderId: 'b', orderCode: 'SO-0004', pipes: 2 }]);
    assert.equal(maxPipes(l), 30, 'capped by stock');
    assert.equal(maxPipes(line({ qtyPipes: 99, lockedPipes: 10, inStock: 99, donors: [{ orderId: 'a', orderCode: 'SO-0007', pipes: 5 }] })), 15);
  });
  it('the confirm names each order once with all its pipes', () => {
    const donors = [{ orderId: 'a', orderCode: 'SO-0007', pipes: 10 }];
    assert.deepEqual(takeFrom([{ line: line({ lineId: 'x', lockedPipes: 2, donors }), pipes: 5 }, { line: line({ lineId: 'y', lockedPipes: 0, donors }), pipes: 4 }]),
      [{ orderId: 'a', orderCode: 'SO-0007', pipes: 7 }]);
  });
  it('checks a typed number against left to send, stock and locks; 0 is allowed', () => {
    const l = line({ qtyPipes: 60, sentPipes: 50, lockedPipes: 10, inStock: 8 });
    assert.equal(pipesError('0', l), null);
    assert.equal(pipesError('8', l), null);
    assert.equal(pipesError('2.5', l), 'Enter a whole number');
    assert.equal(pipesError('11', l), 'Only 10 pipes are left to send');
    assert.equal(pipesError('9', l), 'Only 8 pipes are in stock');
    assert.equal(pipesError('9', line({ lockedPipes: 8 })), 'Only 8 pipes are locked to orders');
  });
  it('sends only the sizes with pipes, with the typed weight (empty → null)', () => {
    assert.deepEqual(dispatchLinesPayload([{ lineId: 'a', pipes: 3, weightKg: ' 57.5 ' }, { lineId: 'b', pipes: 0, weightKg: '9' },
      { lineId: 'c', pipes: 2, weightKg: '' }]), [{ line_id: 'a', pipes: 3, weight_kg: '57.5' }, { line_id: 'c', pipes: 2, weight_kg: null }]);
  });
});

describe('weight (FR-DSP-008, PROP-037): typed per size, the total is their sum', () => {
  it('a size\'s weight is required, above 0, up to 3 decimals', () => {
    assert.equal(lineKgError(''), 'Enter the weight');
    assert.equal(lineKgError('0'), 'Enter kg above 0, up to 3 decimals');
    assert.equal(lineKgError('10.1234'), 'Enter kg above 0, up to 3 decimals');
    assert.equal(lineKgError(' 1050.5 '), null);
  });
  it('total loaded weight = the typed weights of the sizes on this vehicle', () => {
    assert.equal(loadedGrams([{ pipes: 55, weightKg: '1050.5' }, { pipes: 4, weightKg: '80.25' }]), 1130750);
    assert.equal(loadedGrams([{ pipes: 55, weightKg: '1050.5' }, { pipes: 0, weightKg: '80' }, { pipes: 3, weightKg: '' }]), 1050500);
  });
  it('kg on the challan keeps its decimals', () => {
    assert.equal(kgExact('1050.500'), '1,050.5 kg');
    assert.equal(kgExact('95.000'), '95 kg');
    assert.equal(kgExact(null), '–');
  });
});

describe('post needs every field and both photos (FR-DSP-007, 010)', () => {
  const form = { date: '2026-12-06', vehicle: 'LES-4471', driver: 'Imran', front: true, back: true,
    lines: [{ pipes: 55, weightKg: '1050' }, { pipes: 0, weightKg: '' }] };
  it('lists what is missing in screen order', () => {
    assert.deepEqual(postMissing(form), []);
    assert.deepEqual(postMissing({ ...form, vehicle: ' ', back: false, lines: [{ pipes: 0, weightKg: '' }] }), ['vehicle', 'pipes', 'back']);
  });
  it('every size on the vehicle needs its weight', () => {
    assert.deepEqual(postMissing({ ...form, lines: [{ pipes: 55, weightKg: '1050' }, { pipes: 4, weightKg: '' }] }), ['weight']);
  });
  it('stores a photo under the dispatch as the bucket policy expects', () => {
    assert.equal(photoPath('d1', 'front', 'f1'), 'd1/front-f1.jpg');
  });
  it('decodes the camera\'s base64 JPEG', () => {
    assert.deepEqual([...base64ToBytes('/9j/4A==')], [0xff, 0xd8, 0xff, 0xe0]);
    assert.deepEqual([...base64ToBytes('TWFu')], [77, 97, 110]);
  });
  it('knows when the locks moved under the dispatcher (DSP01)', () => {
    assert.equal(isLocksMoved({ code: 'DSP01' }), true);
    assert.equal(isLocksMoved({ code: 'P0001' }), false);
  });
});

describe('challan (FR-DSP-013): no prices', () => {
  const detail = {
    id: 'd', code: 'DSP-0001', status: 'posted', orderId: 'o', orderCode: 'SO-0001', orderStatus: 'partly', customerName: 'Customer <A>',
    customerCity: 'Lahore', customerAddress: null, customerPhone: '0300', dispatchDate: '2026-12-06', vehicleNo: 'LES-4471', driver: 'Imran',
    expectedKg: '1045.000', actualKg: '1050.500', tolerancePct: '1.000', frontPhoto: null, backPhoto: null, challanCode: 'CHL-0001',
    postedAt: null, postedByName: null, cancelledAt: null, cancelledByName: null, cancelReason: null,
    lines: [{ lineId: 'l', moldCode: 'SQ-25', moldWidthMm: '25', moldLengthMm: '25', gaugeName: '16 G', pipes: 55, expectedKg: '1045.000',
      weightKg: '1050.500' }],
  };
  it('has the challan number, pipes and kg, escapes text, and never a price', () => {
    const html = challanHtml(detail, { front: null, back: null }, '6 Dec 2026');
    assert.ok(html.includes('CHL-0001') && html.includes('Delivery challan') && html.includes('1,050.5 kg') && html.includes('>55<'));
    assert.ok(html.includes('Customer &lt;A&gt;'));
    assert.doesNotMatch(html, /\b(Rs|rate|price|amount|tax)\b/i);
    assert.ok(!html.includes('VOID'));
    assert.ok(challanHtml({ ...detail, status: 'cancelled' }, { front: null, back: null }, '').includes('VOID'));
  });
  it('shows the typed kg and the total loaded, never the worked-out kg (PROP-037)', () => {
    const html = challanHtml(detail, { front: null, back: null }, '');
    assert.ok(html.includes('Total loaded') && !html.includes('1,045'));
    const old = challanHtml({ ...detail, lines: [{ ...detail.lines[0], weightKg: null }] }, { front: null, back: null }, '');
    assert.ok(old.includes('<td class="n"></td>') && old.includes('1,050.5 kg'));
  });
});

describe('Pipe making inventory counts pipes left (FR-DSP-011)', () => {
  const bundle = { pipes: 30, pipesLeft: 30, weightKg: '570.000', perPipeKg: '19.000' };
  it('a bundle nothing went from keeps its own weight; a part-sent one counts what is left', () => {
    assert.deepEqual(yardPart(bundle), { pipes: 30, weightKg: '570.000' });
    assert.deepEqual(yardPart({ ...bundle, pipesLeft: 25 }), { pipes: 25, weightKg: '475.000' });
  });
  it('a bundle sent in full leaves Inventory', () => {
    assert.deepEqual(inYard([{ ...bundle, pipesLeft: 0 }, bundle]).length, 1);
  });
});

// SAL-010 (FR-DSP-021 to 023, 026): the review figures match post_dispatch; the toast; the Dispatches tab.
describe('release on post (SAL-010)', () => {
  const sizes = [
    { line: line({ lineId: 'a', qtyPipes: 100, lockedPipes: 100 }), pipes: 60 },
    { line: line({ lineId: 'b', qtyPipes: 72, lockedPipes: 52 }), pipes: 50 },
    { line: line({ lineId: 'c', qtyPipes: 50, lockedPipes: 30 }), pipes: 30 },
  ];
  it('left to send takes off pipes released on an earlier dispatch', () => {
    assert.equal(leftToSend(line({ qtyPipes: 60, sentPipes: 20, releasedPipes: 15 })), 25);
    assert.equal(leftToSend(line({ qtyPipes: 60, sentPipes: 20, releasedPipes: 15, shortCancelledPipes: 10 })), 15, 'and short cancelled (owner 13 Dec)');
  });
  it('tick off: ready not loaded is released per size; loaded less than ready cancels that size short, all ready loaded keeps it', () => {
    const plan = releasePlan(sizes, false);
    assert.deepEqual(plan.rows.map((r) => [r.ready, r.loaded, r.released, r.kept, r.short, r.shortCancelled]),
      [[100, 60, 40, 0, 0, 0], [52, 50, 2, 0, 0, 20], [30, 30, 0, 0, 20, 0]]);
    assert.deepEqual([plan.released, plan.short, plan.shortCancelled, plan.closes], [42, 20, 20, false]);
  });
  it('tick on: nothing released or cancelled, the rest is kept', () => {
    const plan = releasePlan(sizes, true);
    assert.deepEqual([plan.released, plan.kept, plan.short, plan.shortCancelled, plan.closes], [0, 42, 40, 0, false]);
  });
  it('every size loaded less than ready: no short left, the order closes', () => {
    const plan = releasePlan([{ line: line({ qtyPipes: 40, lockedPipes: 30 }), pipes: 20 }], false);
    assert.deepEqual([plan.released, plan.short, plan.shortCancelled, plan.closes], [10, 0, 10, true]);
  });
  it('nothing short and the tick off: the order closes; sizes already done are left out', () => {
    const plan = releasePlan([{ line: line({ qtyPipes: 30, lockedPipes: 30 }), pipes: 20 },
      { line: line({ lineId: 'x', qtyPipes: 10, sentPipes: 10, lockedPipes: 0 }), pipes: 0 }], false);
    assert.deepEqual([plan.rows.length, plan.released, plan.short, plan.closes], [1, 10, 0, true]);
  });
  it('pipes taken from another order are loaded, not ready', () => {
    const plan = releasePlan([{ line: line({ qtyPipes: 40, lockedPipes: 10 }), pipes: 25 }], false);
    assert.deepEqual([plan.rows[0].released, plan.rows[0].short], [0, 15]);
  });
  it('the toast says what was released, kept or short', () => {
    assert.equal(postedNotice('DSP-0007', 'CHL-0004', { released: 62, short: 20, shortCancelled: 20 }, false),
      'DSP-0007 posted · challan CHL-0004 · 62 ready pipes released · 20 short cancelled · 20 short stay on order');
    assert.equal(postedNotice('DSP-0007', 'CHL-0004', { released: 0, short: 20, shortCancelled: 0 }, true),
      'DSP-0007 posted · challan CHL-0004 · more trucks coming · 20 short stay on order');
    assert.equal(postedNotice('DSP-0007', 'CHL-0004', { released: 0, short: 0, shortCancelled: 0 }, false), 'DSP-0007 posted · challan CHL-0004');
  });
});

describe('Sales › Dispatches (FR-DSP-026)', () => {
  const row = (over) => ({ id: over.code, status: 'posted', challanCode: 'CHL-0001', orderId: 'o', orderCode: 'SO-0001', customerName: 'Customer A',
    postedAt: null, loaded: 10, ordered: 20, released: 0, short: 0, moreTrucks: false, shortCancelled: 0, ...over });
  const rows = [row({ code: 'DSP-0003', dispatchDate: '2026-12-13', released: 5 }), row({ code: 'DSP-0002', dispatchDate: '2026-12-13', moreTrucks: true }),
    row({ code: 'DSP-0001', dispatchDate: '2026-12-01', customerName: 'Customer B', orderCode: 'SO-0009' })];
  it('chips and search narrow the rows', () => {
    const codes = (chips, q = '') => filterSalesDispatches(rows, new Set(chips), q, '2026-12-13').map((r) => r.code);
    assert.deepEqual(codes(['released']), ['DSP-0003']);
    assert.deepEqual(codes(['more']), ['DSP-0002']);
    assert.deepEqual(codes(['week']), ['DSP-0003', 'DSP-0002']);
    assert.deepEqual(codes([], 'customer b'), ['DSP-0001']);
    assert.deepEqual(codes([], 'so-0009'), ['DSP-0001']);
  });
  it('groups by day, newest first', () => {
    assert.deepEqual(groupByDay(rows).map((g) => [g.day, g.rows.length]), [['2026-12-13', 2], ['2026-12-01', 1]]);
  });
});

describe('partial dispatch counts and driver phone (SAL-009, FR-DSP-016–018, 028)', () => {
  const line = { lineId: 'l', moldCode: 'SQ-25', moldWidthMm: '25', moldLengthMm: '25', gaugeName: '16 G', pipes: 10, expectedKg: null,
    weightKg: '200.000', qtyPipes: 30, sentBefore: 10, balanceAfter: 10 };
  const detail = {
    id: 'd', code: 'DSP-0002', status: 'posted', orderId: 'o', orderCode: 'SO-0001', orderStatus: 'partly', customerName: 'Customer A',
    customerCity: 'City A', customerAddress: null, customerPhone: '0000', dispatchDate: '2026-12-13', vehicleNo: 'TRK-101', driver: 'Driver A',
    expectedKg: null, actualKg: '200.000', tolerancePct: null, frontPhoto: null, backPhoto: null, challanCode: 'CHL-0002', postedAt: null,
    postedByName: null, cancelledAt: null, cancelledByName: null, cancelReason: null, driverPhone: '+00 0000 000000', lines: [line],
  };
  it('the phone is optional: 7 to 15 digits, spaces and a leading +', () => {
    assert.equal(phoneError(''), null);
    assert.equal(phoneError(' +00 0000 000000 '), null);
    assert.equal(phoneError('0000000'), null);
    assert.equal(phoneError('000000'), 'Enter 7 to 15 digits; spaces and a leading + are allowed');
    assert.equal(phoneError('0000000000000000'), 'Enter 7 to 15 digits; spaces and a leading + are allowed');
    assert.equal(phoneError('00-000 0000'), 'Enter 7 to 15 digits; spaces and a leading + are allowed');
    assert.equal(phoneError('0+000000000'), 'Enter 7 to 15 digits; spaces and a leading + are allowed');
  });
  it('first, middle and last truck lines', () => {
    assert.equal(lineCounts({ qtyPipes: 30, pipes: 10, sentBefore: 0, left: 20 }), 'Ordered 30 · this truck 10 · sent before 0 · left 20');
    assert.equal(lineCounts({ qtyPipes: 30, pipes: 10, sentBefore: 10, left: 10 }), 'Ordered 30 · this truck 10 · sent before 10 · left 10');
    assert.equal(lineCounts({ qtyPipes: 30, pipes: 10, sentBefore: 20, left: 0 }), 'Ordered 30 · this truck 10 · sent before 20 · left 0');
  });
  it('the challan balance is the frozen one, and none on a dispatch without counts', () => {
    assert.equal(challanBalance(line), 'Order 30 · this delivery 10 · balance 10');
    assert.equal(challanBalance({ ...line, balanceAfter: null }), null);
    const html = challanHtml(detail, { front: null, back: null }, '');
    assert.ok(html.includes('Order 30 · this delivery 10 · balance 10'));
    assert.ok(html.includes('Driver A · +00 0000 000000'));
    assert.doesNotMatch(html, /\b(Rs|rate|price|amount|tax)\b/i);
  });
  it('the driver line leaves out a missing phone', () => {
    assert.equal(driverText(detail), 'Driver A · +00 0000 000000');
    assert.equal(driverText({ driver: 'Driver A', driverPhone: null }), 'Driver A');
    assert.equal(driverText({ driver: null, driverPhone: null }), '–');
  });
});
