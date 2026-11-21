import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkWeighLine, firstWeighProblem, formatDiff, formatDuration, formatPercent } from './washing-math.ts';

const start = new Date(2026, 10, 21, 10, 30);
const now = new Date(2026, 10, 21, 12, 0);
const line = (code, before, after, outAt) => ({ childId: code, childCode: code, weightBeforeKg: before, weightAfterKg: after, outAt });

describe('formatting', () => {
  it('formats durations', () => {
    assert.equal(formatDuration(85 * 60000), '1 h 25 min');
    assert.equal(formatDuration(45 * 60000), '45 min');
    assert.equal(formatDuration((2 * 1440 + 180) * 60000), '2 d 3 h');
  });
  it('formats differences and percentages', () => {
    assert.equal(formatDiff(-19000), '−19');
    assert.equal(formatDiff(5500), '+5.5');
    assert.equal(formatDiff(0), '0');
    assert.equal(formatPercent(-38000, 7890000), '0.48%');
  });
});

describe('weigh lines (FR-WSH-008–010, DEC-031)', () => {
  it('skips a coil still in the tank', () => {
    const check = checkWeighLine(line('CCC-2', '3940.000', '', null), start, now);
    assert.equal(check.error, undefined);
    assert.equal(check.diffMilli, null);
  });
  it('computes the difference exactly', () => {
    const check = checkWeighLine(line('CCC-1', '3950.000', '3931', new Date(2026, 10, 21, 11, 55)), start, now);
    assert.equal(check.error, undefined);
    assert.equal(check.diffMilli, -19000);
  });
  it('allows a heavier coil with a warning', () => {
    const check = checkWeighLine(line('CCC-1', '3950', '3955', new Date(2026, 10, 21, 11, 55)), start, now);
    assert.equal(check.error, undefined);
    assert.match(check.warning, /Heavier than before washing/);
  });
  it('rejects an out time before the start and in the future', () => {
    assert.equal(checkWeighLine(line('CCC-1', '3950', '3931', new Date(2026, 10, 21, 10, 0)), start, now).error, 'Out time for CCC-1 must be after 10:30');
    assert.match(checkWeighLine(line('CCC-1', '3950', '3931', new Date(2026, 10, 21, 13, 0)), start, now).error, /future/);
  });
  it('rejects invalid weights', () => {
    assert.match(checkWeighLine(line('CCC-1', '3950', '0', new Date(2026, 10, 21, 11, 0)), start, now).error, /above 0/);
    assert.match(checkWeighLine(line('CCC-1', '3950', '1.2345', new Date(2026, 10, 21, 11, 0)), start, now).error, /above 0/);
  });
  it('needs at least one weighed coil', () => {
    const lines = [line('CCC-1', '3950', '', null), line('CCC-2', '3940', '', null)];
    assert.equal(firstWeighProblem(lines, lines.map((l) => checkWeighLine(l, start, now))), 'Enter the weight of a coil that is out');
    lines[0].weightAfterKg = '3931';
    lines[0].outAt = new Date(2026, 10, 21, 11, 55);
    assert.equal(firstWeighProblem(lines, lines.map((l) => checkWeighLine(l, start, now))), null);
  });
});
