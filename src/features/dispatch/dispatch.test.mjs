import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  actualKgError, base64ToBytes, borrowPlan, challanHtml, defaultPipes, diffText, dispatchLinesPayload, expectedGrams, isLocksMoved, kgExact,
  maxPipes, photoPath, pipesError, postMissing, takeFrom, weightDiff,
} from './dispatch-logic.ts';
import { inYard, yardPart } from '../pipe-making/pipe-logic.ts';

const line = (over = {}) => ({
  lineId: 'l1', moldId: 'm', gaugeId: 'g', moldCode: 'SQ-25', moldWidthMm: '25', moldLengthMm: '25', gaugeName: '16 G', qtyPipes: 60,
  sentPipes: 0, lockedPipes: 60, inStock: 80, avgKgPerPipe: '19.000', donors: [], ...over,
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
  it('sends only the sizes with pipes', () => {
    assert.deepEqual(dispatchLinesPayload([{ lineId: 'a', pipes: 3 }, { lineId: 'b', pipes: 0 }]), [{ line_id: 'a', pipes: 3 }]);
  });
});

describe('weight (FR-DSP-008): actual against expected only warns', () => {
  it('expected = pipes × kg per pipe; a size never made adds nothing', () => {
    assert.equal(expectedGrams([{ line: line(), pipes: 55 }, { line: line({ avgKgPerPipe: null }), pipes: 4 }]), 1045000);
  });
  it('the actual weight is required, above 0, up to 3 decimals', () => {
    assert.equal(actualKgError(''), 'Enter the weighbridge weight');
    assert.equal(actualKgError('0'), 'Enter kg above 0, up to 3 decimals');
    assert.equal(actualKgError('10.1234'), 'Enter kg above 0, up to 3 decimals');
    assert.equal(actualKgError(' 1050.5 '), null);
  });
  it('"+5 kg (+0.5%)" within 1%; amber over it; no % without an expected weight', () => {
    const within = weightDiff(1045000, 1050500, '1.000');
    assert.deepEqual(within, { grams: 5500, pct: 0.5, over: false });
    assert.equal(diffText(within), '+6 kg (+0.5%)');
    const over = weightDiff(95000, 200000, '1.000');
    assert.equal(over.over, true);
    assert.equal(diffText(weightDiff(1000000, 980000, '1')), '−20 kg (−2.0%)');
    assert.deepEqual(weightDiff(0, 5000, '1'), { grams: 5000, pct: null, over: false });
  });
  it('kg on the challan keeps its decimals', () => {
    assert.equal(kgExact('1050.500'), '1,050.5 kg');
    assert.equal(kgExact('95.000'), '95 kg');
    assert.equal(kgExact(null), '–');
  });
});

describe('post needs every field and both photos (FR-DSP-007, 010)', () => {
  const form = { date: '2026-12-06', vehicle: 'LES-4471', driver: 'Imran', actualKg: '1050', front: true, back: true, pipes: 55 };
  it('lists what is missing in screen order', () => {
    assert.deepEqual(postMissing(form), []);
    assert.deepEqual(postMissing({ ...form, vehicle: ' ', back: false, pipes: 0 }), ['vehicle', 'pipes', 'back']);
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
    id: 'd', code: 'DSP-0001', status: 'posted', orderId: 'o', orderCode: 'SO-0001', orderStatus: 'partly', customerName: 'Al <Madina>',
    customerCity: 'Lahore', customerAddress: null, customerPhone: '0300', dispatchDate: '2026-12-06', vehicleNo: 'LES-4471', driver: 'Imran',
    expectedKg: '1045.000', actualKg: '1050.500', tolerancePct: '1.000', frontPhoto: null, backPhoto: null, challanCode: 'CHL-0001',
    postedAt: null, postedByName: null, cancelledAt: null, cancelledByName: null, cancelReason: null,
    lines: [{ lineId: 'l', moldCode: 'SQ-25', moldWidthMm: '25', moldLengthMm: '25', gaugeName: '16 G', pipes: 55, expectedKg: '1045.000' }],
  };
  it('has the challan number, pipes and kg, escapes text, and never a price', () => {
    const html = challanHtml(detail, { front: null, back: null }, '6 Dec 2026');
    assert.ok(html.includes('CHL-0001') && html.includes('Delivery challan') && html.includes('1,050.5 kg') && html.includes('>55<'));
    assert.ok(html.includes('Al &lt;Madina&gt;'));
    assert.doesNotMatch(html, /\b(Rs|rate|price|amount|tax)\b/i);
    assert.ok(!html.includes('VOID'));
    assert.ok(challanHtml({ ...detail, status: 'cancelled' }, { front: null, back: null }, '').includes('VOID'));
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
