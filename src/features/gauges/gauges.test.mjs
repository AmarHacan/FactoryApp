import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addedNotice, deactivateBlocked, decimals, gaugeErrorPlace, gaugePreview, gaugeRange, gaugesHeader, gaugeSubtitle, gaugeTitle, gaugeUseLine,
  kgError, matchesGauge, nameError, overlapError, rangeErrors, saveLabel, sortGauges, toleranceErrors,
} from './gauges-logic.ts';

const gauge = (over = {}) => ({
  id: 'g', moldId: 'sq', moldCode: 'SQ-50', name: '16 G', fromMm: '1.45', toMm: '1.65', stdKg: '13.75', minKg: '13.4', maxKg: '14.1',
  isActive: true, machines: [], ...over,
});

describe('gauge text (FR-PIP-033, 034)', () => {
  it('keeps at least two decimals, as the design', () => {
    assert.equal(decimals('1.2'), '1.20');
    assert.equal(decimals('9.200'), '9.20');
    assert.equal(decimals('13.755'), '13.755');
    assert.equal(decimals('2'), '2.00');
    // PROP-020: 3-decimal limits show as stored; 2-decimal ones keep their padding.
    assert.equal(gaugeRange({ fromMm: '1.098', toMm: '1.141' }), '1.098–1.141 mm');
    assert.equal(gaugeRange({ fromMm: '1.450', toMm: '1.6' }), '1.45–1.60 mm');
  });
  it('title, list line and use line', () => {
    assert.equal(gaugeTitle(gauge()), 'SQ-50 · 16 G');
    assert.equal(gaugeSubtitle(gauge({ machines: ['M3'] })), '1.45–1.65 mm · 13.75 kg/pipe · on M3');
    assert.equal(gaugeSubtitle(gauge({ stdKg: null, machines: [] })), '1.45–1.65 mm · no standard · not on a machine');
    assert.equal(gaugeUseLine(gauge({ machines: ['M4', 'M3'] })), 'On M3, M4');
    assert.equal(gaugeUseLine(gauge()), 'Not on a machine');
  });
  it('previews exactly as the design', () => {
    assert.equal(gaugePreview(gauge()), 'SQ-50 · 16 G · 1.45–1.65 mm · 13.75 kg/pipe (13.40–14.10)');
    assert.equal(gaugePreview(gauge({ moldCode: 'RT-4060', name: '20 G', fromMm: '0.9', toMm: '1.05', stdKg: '11.2', minKg: '10.9', maxKg: '11.5' })),
      'RT-4060 · 20 G · 0.90–1.05 mm · 11.20 kg/pipe (10.90–11.50)');
    assert.equal(gaugePreview(gauge({ stdKg: null, minKg: null, maxKg: null })), 'SQ-50 · 16 G · 1.45–1.65 mm');
    assert.equal(gaugePreview(gauge({ maxKg: null })), 'SQ-50 · 16 G · 1.45–1.65 mm · 13.75 kg/pipe (from 13.40)');
  });
  it('counts, searches and the added toast', () => {
    assert.equal(gaugesHeader(1), '1 gauge');
    assert.equal(gaugesHeader(6), '6 gauges');
    assert.ok(matchesGauge(gauge(), 'sq-50'));
    assert.ok(matchesGauge(gauge(), '16 g'));
    assert.ok(!matchesGauge(gauge(), 'RT'));
    assert.equal(addedNotice('RT-4060', '20 G'), 'RT-4060 · 20 G added. Pick it on a machine in Settings → Manage machines.');
  });
});

describe('sort (FR-PIP-033)', () => {
  it('by mold, then thickness', () => {
    const list = [
      gauge({ moldCode: 'SQ-50', name: '16 G' }), gauge({ moldCode: 'RT-4060', name: '14 G', fromMm: '1.8', toMm: '2.1' }),
      gauge({ moldCode: 'RT-4060', name: '20 G', fromMm: '0.9', toMm: '1.05' }), gauge({ moldCode: 'RT-3030', name: '12 G', fromMm: '2.4', toMm: '2.8' }),
    ];
    assert.deepEqual(sortGauges(list).map(gaugeTitle), ['RT-3030 · 12 G', 'RT-4060 · 20 G', 'RT-4060 · 14 G', 'SQ-50 · 16 G']);
  });
});

describe('overlap (FR-PIP-034)', () => {
  const list = [
    gauge({ id: 'a', moldId: 'rt', moldCode: 'RT-4060', name: '16 G', fromMm: '1.2', toMm: '1.6' }),
    gauge({ id: 'b', moldId: 'rt', moldCode: 'RT-4060', name: '14 G', fromMm: '1.8', toMm: '2.1', isActive: false }),
    gauge({ id: 'c', moldId: 'sq', moldCode: 'SQ-50', name: '16 G', fromMm: '1.0', toMm: '3.0' }),
  ];
  const input = (over = {}) => ({ id: null, moldId: 'rt', fromMm: '1.25', toMm: '1.40', isActive: true, ...over });
  it('refuses a range that overlaps an active gauge of the same mold', () => {
    assert.equal(overlapError(list, input()), 'Overlaps RT-4060 · 16 G (1.20–1.60 mm).');
    assert.equal(overlapError(list, input({ fromMm: '1.6', toMm: '1.7' })), 'Overlaps RT-4060 · 16 G (1.20–1.60 mm).');
  });
  it('ignores inactive gauges, other molds, itself, and an inactive new gauge', () => {
    assert.equal(overlapError(list, input({ fromMm: '1.9', toMm: '2.0' })), null);
    assert.equal(overlapError(list, input({ fromMm: '0.9', toMm: '1.05' })), null);
    assert.equal(overlapError(list, input({ id: 'a' })), null);
    assert.equal(overlapError(list, input({ isActive: false })), null);
  });
});

describe('form rules (FR-PIP-034, FR-SET-002)', () => {
  const list = [gauge({ id: 'a' })];
  it('name: required, at most 10, unique within the mold ignoring case', () => {
    assert.equal(nameError(' ', list, 'sq', null), 'Enter the name.');
    assert.equal(nameError('12345678901', list, 'sq', null), 'Use at most 10 characters.');
    assert.equal(nameError('16 g', list, 'sq', null), '“16 G” is already a gauge of SQ-50.');
    assert.equal(nameError('16 g', list, 'rt', null), null);
    assert.equal(nameError('16 g', list, 'sq', 'a'), null);
  });
  it('limits: required, 2 decimals, lower ≤ upper', () => {
    assert.deepEqual(rangeErrors('', '1.6'), { lower: 'Enter the lower limit.', upper: null });
    // PROP-020: limits take 3 decimals (1.098), not 4.
    assert.deepEqual(rangeErrors('1.098', '1.141'), { lower: null, upper: null });
    assert.deepEqual(rangeErrors('1.0985', '1.6'), { lower: 'Use at most 3 decimals.', upper: null });
    assert.deepEqual(rangeErrors('1.7', '1.6'), { lower: 'Must not be above the upper limit.', upper: null });
    assert.deepEqual(rangeErrors('1.6', '1.6'), { lower: null, upper: null });
  });
  it('tolerance: only with a standard; low ≤ standard ≤ high; kg at most 3 decimals', () => {
    assert.deepEqual(toleranceErrors('', '12.9', ''), { std: null, min: 'Enter the standard first.', max: null });
    assert.deepEqual(toleranceErrors('13.75', '14', '13'), { std: null, min: 'Must not be above the standard.', max: 'Must not be below the standard.' });
    assert.deepEqual(toleranceErrors('13.75', '13.75', '13.75'), { std: null, min: null, max: null });
    assert.deepEqual(toleranceErrors('', '', ''), { std: null, min: null, max: null });
    assert.equal(kgError('1.2345'), 'Use at most 3 decimals.');
    assert.equal(kgError('0'), 'Must be above 0.');
  });
  it('a gauge on a machine is blocked in the database words', () => {
    assert.equal(deactivateBlocked(gauge({ machines: ['M3'] })), "16 G is set on M3. Change the machine's gauge first.");
    assert.equal(deactivateBlocked(gauge()), null);
  });
  it('puts database refusals under their field', () => {
    assert.equal(gaugeErrorPlace("16 G is set on M3. Change the machine's gauge first."), 'active');
    assert.equal(gaugeErrorPlace("A gauge's mold can't change. Add a new gauge instead."), 'mold');
    assert.equal(gaugeErrorPlace('Mold RT-2040 is inactive'), 'mold');
    assert.equal(gaugeErrorPlace('Overlaps SQ-50 · 16 G (1.45–1.65 mm).'), 'upper');
    assert.equal(gaugeErrorPlace('The lower limit must not be above the upper limit'), 'lower');
    assert.equal(gaugeErrorPlace('This name already exists.'), 'name');
    assert.equal(gaugeErrorPlace('A tolerance needs a standard weight'), 'min');
    assert.equal(gaugeErrorPlace('Tolerance upper must not be below the standard weight'), 'max');
    assert.equal(gaugeErrorPlace('Standard weight must be above 0'), 'std');
    assert.equal(gaugeErrorPlace('You don’t have access to do this.'), 'form');
  });
  it('the Save button says what to do', () => {
    assert.equal(saveLabel('', false, null), 'Choose the mold');
    assert.equal(saveLabel('', true, null), 'Enter the name');
    assert.equal(saveLabel('20 G', true, null), 'Save 20 G');
    assert.equal(saveLabel('17 G', true, 'upper'), 'Fix the range');
    assert.equal(saveLabel('16 G', true, 'active'), 'Fix Active');
  });
});
