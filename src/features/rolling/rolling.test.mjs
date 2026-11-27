import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changePercent, firstFinishProblem, formatChange, reductionText } from './rolling-math.ts';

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
