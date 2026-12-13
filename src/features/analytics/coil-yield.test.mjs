import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  coilSize, coilSizes, coilTotals, filterCoils, lossLevel, NO_COIL_FILTER, parseCoilYield, reachedSteps,
} from './coil-yield-logic.ts';

// ANL-011 (analytics-frd FR-ANL-040–043). Sample codes only (P-41). The design's coil: 21,765 received = 17,520 pipes +
// 2,194 in process + 2,051 lost (470 + 405 + 191 + 405 + 520 scrap + 60).
const steps = (list) => list.map(([step, inKg, outKg, wasteKg]) => ({ step, in_kg: inKg, out_kg: outKg, waste_kg: wasteKg }));
const coil = (code, extra = {}) => ({
  id: code, code, thickness_mm: 2.5, width_mm: 1250, received_on: '2026-12-02', received_kg: 21765, started: true, slit_coils: 3, strips: 14,
  steps: steps([['big_slitting', 21765, 21295, 470], ['washing', 21295, 20890, null], ['cold_rolling', 20890, 20699, 191],
    ['small_slitting', 20699, 20294, 405], ['pipe_making', 18100, 17520, 520]]),
  pipes: [{ mold_code: '25x25', gauge_name: '18 G', pipes: 2400, kg: 12480 }, { mold_code: 'SQ-40', gauge_name: '18 G', pipes: 250, kg: 5040 }],
  in_process: [{ stage: 'strips', machine: null, count: 3, kg: 1494 }, { stage: 'on_machine', machine: 'M2', count: 1, kg: 700 }],
  ...extra,
});
const done = (code, receivedKg, lostKg, extra = {}) => coil(code, {
  received_kg: receivedKg, in_process: [], pipes: [{ mold_code: 'SQ-A', gauge_name: '16 G', pipes: 10, kg: receivedKg - lostKg }],
  steps: steps([['big_slitting', receivedKg, receivedKg - lostKg, lostKg], ['washing', receivedKg - lostKg, receivedKg - lostKg, null],
    ['cold_rolling', receivedKg - lostKg, receivedKg - lostKg, 0], ['small_slitting', receivedKg - lostKg, receivedKg - lostKg, 0],
    ['pipe_making', receivedKg - lostKg, receivedKg - lostKg, 0]]), ...extra,
});
const fresh = coil('YC-4', {
  started: false, received_kg: 21600, slit_coils: 0, strips: 0, pipes: [], in_process: [{ stage: 'hr', machine: null, count: 1, kg: 21600 }],
  steps: steps([['big_slitting', 0, 0, 0], ['washing', 0, 0, null], ['cold_rolling', 0, 0, 0], ['small_slitting', 0, 0, 0], ['pipe_making', 0, 0, 0]]),
});

describe('Coil yield: one coil adds up (FR-ANL-042, 043)', () => {
  const [one] = parseCoilYield({ coils: [coil('YC-1')] }).coils;

  it('received = pipes + still in process + lost', () => {
    assert.equal(one.pipesMilli, 17520000);
    assert.equal(one.holdMilli, 2194000);
    assert.equal(one.lostMilli, 2051000);
    assert.equal(one.pipesMilli + one.holdMilli + one.lostMilli, one.receivedMilli);
    assert.equal(one.lostPct.toFixed(3), '0.094');
  });

  it('each step: lost = in − out; difference = lost − waste; Washing has no waste record', () => {
    const byStep = Object.fromEntries(one.steps.map((step) => [step.step, step]));
    assert.deepEqual([byStep.washing.wasteMilli, byStep.washing.lostMilli, byStep.washing.diffMilli], [null, 405000, 405000]);
    assert.deepEqual([byStep.pipe_making.wasteMilli, byStep.pipe_making.diffMilli], [520000, 60000]);
    assert.equal(byStep.big_slitting.diffMilli, 0);
    assert.equal(reachedSteps(one).maxLost, 580000);
  });

  it('in progress at the furthest step with kg still in it', () => {
    assert.deepEqual([one.state, one.at], ['in_progress', 'pipe_making']);
    const rolling = parseCoilYield({ coils: [coil('YC-2', { in_process: [{ stage: 'washed', machine: null, count: 1, kg: 5 }, { stage: 'slit', machine: null, count: 1, kg: 5 }] })] }).coils[0];
    assert.deepEqual([rolling.state, rolling.at], ['in_progress', 'cold_rolling']);
  });
});

describe('Coil yield list (FR-ANL-041)', () => {
  const { coils, openingItems } = parseCoilYield({
    opening_items: 2,
    coils: [done('YC-3', 22140, 1572), fresh, coil('YC-1'), done('YC-5', 18420, 1087, { thickness_mm: 1.6, width_mm: 1000 })],
  });

  it('highest % lost first, not started last', () => {
    assert.deepEqual(coils.map((c) => c.code), ['YC-1', 'YC-3', 'YC-5', 'YC-4']);
    assert.deepEqual(coils.map((c) => c.state), ['in_progress', 'finished', 'finished', 'not_started']);
    assert.equal(coils[3].lostPct, null);
    assert.equal(openingItems, 2);
  });

  it('red above 8%, amber above 7%', () => {
    assert.deepEqual(coils.map((c) => lossLevel(c.lostPct)), ['red', 'amber', null, null]);
    assert.equal(lossLevel(0.08), 'amber');
    assert.equal(lossLevel(0.07), null);
  });

  it('chips: Finished, In progress (not started included), Size', () => {
    assert.deepEqual(filterCoils(coils, { state: 'finished', size: null }).map((c) => c.code), ['YC-3', 'YC-5']);
    assert.deepEqual(filterCoils(coils, { state: 'in_progress', size: null }).map((c) => c.code), ['YC-1', 'YC-4']);
    assert.deepEqual(coilSizes(coils), ['1.60 × 1000', '2.50 × 1250']);
    assert.deepEqual(filterCoils(coils, { state: null, size: '1.60 × 1000' }).map((c) => c.code), ['YC-5']);
    assert.equal(filterCoils(coils, NO_COIL_FILTER).length, 4);
    assert.equal(coilSize(coils[0]), '2.50 × 1250');
  });

  it('sum bar: coils, kg received, pipes and % lost of the coils started', () => {
    const total = coilTotals(coils);
    assert.deepEqual([total.coils, total.receivedMilli], [4, 83925000]);
    assert.equal(total.pipesMilli, 17520000 + (22140 - 1572) * 1000 + (18420 - 1087) * 1000);
    assert.equal(total.lostPct, (2051 + 1572 + 1087) / (21765 + 22140 + 18420));
  });

  it('a coil not started reaches no step', () => {
    assert.deepEqual(reachedSteps(coils[3]), { steps: [], maxLost: 0 });
  });
});
