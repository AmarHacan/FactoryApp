import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  changePercent, finishProblem, firstFinishProblem, formatChange, reductionText, rolledWeightKg, wasteOf, wasteText, weightProblem,
} from './rolling-math.ts';

const startedAt = new Date(2026, 10, 21, 12, 30);
const now = new Date(2026, 10, 21, 13, 30);
const base = { thicknessInMm: '2.500', actualThickness: '1.52', width: '620', startedAt, endAt: new Date(2026, 10, 21, 13, 10), now };

describe('reduction (FR-ROL-007)', () => {
  it('shows the thickness reduction as in the design', () => {
    assert.equal(reductionText(2500, 1520), '0.98 mm thinner (−39.2%)');
  });
  it('formats changes and percentages', () => {
    assert.equal(formatChange(2500, 1520), '−0.98');
    assert.equal(formatChange(620000, 620000), '0');
    assert.equal(formatChange(620000, 621500), '+1.5');
    assert.equal(changePercent(620000, 620000), '0%');
  });
});

describe('finish checks (FR-ROL-006)', () => {
  it('accepts valid values', () => assert.equal(firstFinishProblem(base), null));
  it('names a missing or invalid thickness', () => {
    assert.equal(firstFinishProblem({ ...base, actualThickness: '' }), 'Enter actual thickness');
    assert.equal(firstFinishProblem({ ...base, actualThickness: '1.5205' }), 'Use a number above 0, e.g. 1.52');
    assert.equal(firstFinishProblem({ ...base, actualThickness: '0' }), 'Use a number above 0, e.g. 1.52');
  });
  it('requires the actual thickness to be thinner than the thickness in', () => {
    assert.equal(firstFinishProblem({ ...base, actualThickness: '2.5' }), 'Actual thickness must be thinner than 2.5 mm');
  });
  it('checks the width', () => {
    assert.equal(firstFinishProblem({ ...base, width: '' }), 'Enter width after rolling');
    assert.equal(firstFinishProblem({ ...base, width: 'abc' }), 'Use a number above 0, e.g. 620');
  });
  it('checks the end time', () => {
    assert.equal(firstFinishProblem({ ...base, endAt: new Date(2026, 10, 21, 12, 0) }), 'End time must be after 12:30');
    assert.equal(firstFinishProblem({ ...base, endAt: new Date(2026, 10, 21, 15, 0) }), "Time can't be later than now");
  });
});

describe('actual weight and rolling waste (FR-ROL-006, 008, 017, 018)', () => {
  const weighed = { ...base, weightInKg: '3931.000', weight: '3878' };
  it('accepts a weight up to the weight in', () => {
    assert.equal(firstFinishProblem(weighed), null);
    assert.equal(firstFinishProblem({ ...weighed, weight: '3931' }), null);
  });
  it('names a missing, invalid or too heavy weight, after the width and before the time', () => {
    assert.deepEqual(finishProblem({ ...weighed, weight: '' }), { text: 'Enter actual weight', about: 'weight' });
    assert.equal(firstFinishProblem({ ...weighed, weight: '0' }), 'Use a number above 0, e.g. 3878');
    assert.equal(firstFinishProblem({ ...weighed, weight: '3931.001' }), "Weight can't be more than 3,931 kg");
    assert.equal(firstFinishProblem({ ...weighed, width: '', weight: '' }), 'Enter width after rolling');
    assert.equal(firstFinishProblem({ ...weighed, weight: '', endAt: new Date(2026, 10, 21, 12, 0) }), 'Enter actual weight');
    assert.equal(weightProblem('3931.000', '3878.5'), null);
  });
  it('asks no weight while the database takes none (PROP-025 not applied)', () => {
    assert.equal(firstFinishProblem({ ...base, weightInKg: '3931.000' }), null);
  });
  it('shows the waste as in the design', () => {
    assert.deepEqual(wasteOf(3_931_000, 3_878_000), { kg: '53', pct: '1.3%' });
    assert.deepEqual(wasteOf(3_931_000, 3_931_000), { kg: '0', pct: '0%' });
    assert.equal(wasteText(3_931_000, 3_878_000), 'Waste 53 kg (1.3%) · 3,931 kg in');
    assert.equal(changePercent(3_931_000, 3_878_000), '−1.3%');
    assert.equal(formatChange(3_931_000, 3_878_000), '−53');
  });
  it('a rolled coil weighs its weight after rolling; the weight in before PROP-025', () => {
    assert.equal(rolledWeightKg({ weightKg: '3931.000', weightOutKg: '3878.000' }), '3878.000');
    assert.equal(rolledWeightKg({ weightKg: '3931.000', weightOutKg: null }), '3931.000');
  });
});
