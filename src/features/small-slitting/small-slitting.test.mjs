import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allocateStripWeights, firstSmallProblem, outputStatus, ratioText, suggestOutputCode, widthBar } from './small-slitting-math.ts';
import { en } from '../../i18n/en.ts';
import { zh } from '../../i18n/zh.ts';

const coil = '3931.000';
const strip = (key, width, weight = '', typed = false) => ({ key, type: 'strip', code: `CCC-1-${key}`, widthMm: width, weightKg: weight, typed });
const waste = (weight) => ({ key: 'w', type: 'waste', code: 'CCC-1-W1', widthMm: '', weightKg: weight, typed: false });

describe('strip weights from widths (FR-SSL-019)', () => {
  it('shows ratios before the waste is weighed and leaves weights empty', () => {
    const result = allocateStripWeights(coil, [waste(''), strip('1', '200'), strip('2', '250'), strip('3', '150')]);
    assert.deepEqual(result.ratios, [null, '33.33%', '41.67%', '25.00%']);
    assert.equal(result.wasteWeighed, false);
    assert.deepEqual(result.weights.slice(1), [null, null, null]);
  });
  it('shares coil − waste by width (design example)', () => {
    const result = allocateStripWeights(coil, [waste('127'), strip('1', '200'), strip('2', '250'), strip('3', '150')]);
    assert.equal(result.shareMilli, 3_804_000);
    assert.deepEqual(result.weights, [127_000, 1_268_000, 1_585_000, 951_000]);
    assert.deepEqual(result.prefilled, [false, true, true, true]);
  });
  it('keeps a typed weight and shares the rest between the others', () => {
    const result = allocateStripWeights(coil, [waste('127'), strip('1', '200', '1260', true), strip('2', '250'), strip('3', '150')]);
    assert.deepEqual(result.weights, [127_000, 1_260_000, 1_590_000, 954_000]);
    assert.deepEqual(result.prefilled, [false, false, true, true]);
  });
  it('puts the rounding remainder on the last untyped strip so the total is exact', () => {
    const result = allocateStripWeights('1000', [waste('0.5'), strip('1', '100'), strip('2', '100'), strip('3', '100')]);
    assert.deepEqual(result.weights, [500, 333_167, 333_167, 333_166]);
    assert.equal(result.weights.reduce((a, b) => a + b, 0), 1_000_000);
  });
  it('recalculates when the waste changes', () => {
    const result = allocateStripWeights(coil, [waste('131'), strip('1', '200'), strip('2', '200')]);
    assert.deepEqual(result.weights, [131_000, 1_900_000, 1_900_000]);
  });
  it('formats ratios', () => assert.equal(ratioText(1, 3), '33.33%'));
});

describe('first problem (FR-SSL-008, 019)', () => {
  const problem = (lines, taken = new Set()) => firstSmallProblem(lines, allocateStripWeights(coil, lines), taken, coil, 1000);
  it('asks for the waste weight first', () => {
    assert.equal(problem([waste(''), strip('1', '200')]), 'Enter the waste weight to continue');
  });
  it('names a missing strip width', () => {
    assert.equal(problem([waste('127'), strip('1', '')]), 'Enter width on record 2');
  });
  it('names duplicate codes', () => {
    assert.equal(problem([waste('127'), strip('1', '200')], new Set(['ccc-1-1'])), 'Strip ID CCC-1-1 already exists');
  });
  it('accepts worked-out weights', () => {
    assert.equal(problem([waste('127'), strip('1', '200'), strip('2', '250'), strip('3', '150')]), null);
  });
  it('blocks typed weights that leave more than the tolerance (design: 130 kg of 3,931)', () => {
    const lines = [waste('127'), strip('1', '200', '1268', true), strip('2', '250', '1500', true), strip('3', '150', '906', true)];
    assert.equal(problem(lines), 'Record 90.69 kg more to continue');
  });
  it('blocks typed weights over the coil', () => {
    const lines = [waste('127'), strip('1', '200', '2000', true), strip('2', '250', '1834', true)];
    assert.equal(problem(lines), 'Reduce weight by 30 kg to continue');
  });
});

describe('codes (FR-SSL-005)', () => {
  it('suggests strip and waste codes from the coil (DEC-043)', () => {
    assert.equal(suggestOutputCode('CCC-A', 'strip', []), 'CCC-A1');
    assert.equal(suggestOutputCode('CCC-A', 'strip', ['CCC-A1', 'ccc-a2', 'CCC-A-W1']), 'CCC-A3');
    assert.equal(suggestOutputCode('CCC-A', 'strip', ['CCC-A9']), 'CCC-A10');
    assert.equal(suggestOutputCode('CCC-A', 'waste', ['CCC-A1']), 'CCC-A-W1');
    assert.equal(suggestOutputCode('CCC-A', 'waste', ['CCC-A-W1']), 'CCC-A-W2');
  });
  it('old numeric coils (ID ends in a digit) get {coil}-{n} (SSL-002)', () => {
    assert.equal(suggestOutputCode('CCC-1', 'strip', []), 'CCC-1-1');
    assert.equal(suggestOutputCode('CCC-1', 'strip', ['CCC-1-1', 'ccc-1-2']), 'CCC-1-3');
    assert.equal(suggestOutputCode('CCC-1', 'strip', ['CCC-1-W1', 'CCC-11', 'CCC-1A']), 'CCC-1-1');
    assert.equal(suggestOutputCode('CCC-1', 'waste', ['CCC-1-1']), 'CCC-1-W1');
    assert.equal(suggestOutputCode('CCC-1', 'waste', ['CCC-1-W1']), 'CCC-1-W2');
    assert.equal(suggestOutputCode('CCC-A', 'strip', ['CCC-A-1']), 'CCC-A1');
  });
  it('ignores old letter IDs, other coils and typed IDs', () => {
    assert.equal(suggestOutputCode('CCC-A', 'strip', ['CCC-AA', 'CCC-AB', 'CCC-B4', 'XCCC-A2', 'CCC-A-1']), 'CCC-A1');
    assert.equal(suggestOutputCode('A.B', 'strip', ['AXB3']), 'A.B1');
  });
});

describe('status words (FR-SSL-003, 011; DEC-046)', () => {
  const out = (over) => ({ outputType: 'strip', status: 'available', isToleranceWaste: false, remainingKg: null, ...over });
  it('shows a strip loaded in pipe making with its weight left', () => {
    assert.deepEqual(outputStatus(out({ status: 'in_process', remainingKg: '1326.000' })),
      { kind: 'in_pipe_making', label: 'In pipe making · 1,326 kg left' });
    assert.equal(outputStatus(out({ status: 'in_process', remainingKg: '57.5' })).label, 'In pipe making · 57.5 kg left');
  });
  it('keeps the old words before PROP-014 (no remaining_kg)', () => {
    assert.equal(outputStatus(out({})).label, 'Available');
    assert.equal(outputStatus(out({ status: 'consumed' })).label, 'Used');
    assert.equal(outputStatus(out({ status: 'in_process' })).label, 'In pipe making');
  });
  it('labels waste and tolerance waste', () => {
    assert.equal(outputStatus(out({ outputType: 'waste', status: 'recorded' })).label, 'Waste');
    assert.equal(outputStatus(out({ outputType: 'waste', status: 'recorded', isToleranceWaste: true })).label, 'Tolerance waste');
  });
});

describe('width bar (FR-SSL-024, SSL-004): information only', () => {
  it('adds strip widths only; waste and empty widths count as 0', () => {
    assert.deepEqual(widthBar('620.000', [waste('127'), strip('1', '200'), strip('2', '250'), strip('3', '150')]),
      { used: 600_000, total: 620_000, left: 20_000 });
    assert.deepEqual(widthBar('620.000', [waste(''), strip('1', ''), strip('2', 'abc'), strip('3', '150')]),
      { used: 150_000, total: 620_000, left: 470_000 });
  });
  it('wider than the coil gives a negative left (mm over)', () => {
    assert.deepEqual(widthBar('620', [strip('1', '300'), strip('2', '350')]), { used: 650_000, total: 620_000, left: -30_000 });
  });
  it('is never a problem: Review stays as it was', () => {
    const lines = [waste('127'), strip('1', '300'), strip('2', '350')];
    const allocation = allocateStripWeights(coil, lines);
    assert.equal(firstSmallProblem(lines, allocation, new Set(), coil, 1000), null);
  });
  it('has English and Chinese lines', () => {
    assert.deepEqual([en['slitting.meter.width'], en['slitting.width.left'], en['slitting.width.over']], ['Width', '{mm} mm left', '{mm} mm over']);
    assert.deepEqual([zh['slitting.meter.width'], zh['slitting.width.left'], zh['slitting.width.over']], ['宽度', '剩余 {mm} mm', '超出 {mm} mm']);
  });
});
