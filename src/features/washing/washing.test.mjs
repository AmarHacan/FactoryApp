import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkWeigh, formatDiff, formatDuration, formatPercent } from './washing-math.ts';

const start = new Date(2026, 10, 21, 10, 30);
const now = new Date(2026, 10, 21, 12, 0);
const out = new Date(2026, 10, 21, 11, 55);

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

describe('weigh one coil (FR-WSH-006, 007, 017)', () => {
  it('needs a weight', () => {
    assert.equal(checkWeigh('3950', '', out, start, now).error, 'Enter the weight after washing');
  });
  it('computes the difference exactly', () => {
    const check = checkWeigh('3950.000', '3931', out, start, now);
    assert.equal(check.error, undefined);
    assert.equal(check.diffMilli, -19000);
  });
  it('allows a heavier coil with a warning naming the extra kg', () => {
    const check = checkWeigh('3950', '3955.5', out, start, now);
    assert.equal(check.error, undefined);
    assert.equal(check.warning, 'Heavier than before washing (+5.5 kg). Check the scale reading.');
  });
  it('rejects an out time before the start or later than now', () => {
    assert.equal(checkWeigh('3950', '3931', new Date(2026, 10, 21, 10, 0), start, now).error, 'Out time must be after 10:30');
    assert.equal(checkWeigh('3950', '3931', new Date(2026, 10, 21, 13, 0), start, now).error, "Time can't be later than now");
  });
  it('rejects invalid weights', () => {
    assert.equal(checkWeigh('3950', '0', out, start, now).error, 'Use a number above 0, e.g. 3931');
    assert.equal(checkWeigh('3950', '1.2345', out, start, now).error, 'Use a number above 0, e.g. 3931');
  });
});
