import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatDecimal, formatLongDate, formatShortDate, kgToTonnes, toIsoDate } from './receiving-format.ts';
import { firstProblemLabel, isPositiveDecimal, validateReceivingFields } from './receiving-validation.ts';

const valid = { thicknessMm: '2.8', widthMm: '1210', weightKg: '8105', entryDate: '2026-11-20' };

describe('kgToTonnes (FR-REC-019)', () => {
  it('converts kg to tonnes with exactly 3 decimals', () => {
    assert.equal(kgToTonnes('8105'), '8.105');
    assert.equal(kgToTonnes('81050'), '81.050');
    assert.equal(kgToTonnes('7980.000'), '7.980');
    assert.equal(kgToTonnes('0.5'), '0.000');
    assert.equal(kgToTonnes('1234567'), '1,234.567');
  });
  it('keeps precision without float error', () => {
    assert.equal(kgToTonnes('999999.999'), '999.999');
  });
  it('returns null for input that is not a decimal', () => {
    assert.equal(kgToTonnes(''), null);
    assert.equal(kgToTonnes('8,105'), null);
    assert.equal(kgToTonnes('1.2345'), null);
  });
});

describe('display formatting', () => {
  it('groups thousands and drops trailing zero decimals', () => {
    assert.equal(formatDecimal('7980.000'), '7,980');
    assert.equal(formatDecimal('8105.5'), '8,105.5');
    assert.equal(formatDecimal('1250', false), '1250');
    assert.equal(formatDecimal('2.500'), '2.5');
  });
  it('formats ISO dates', () => {
    assert.equal(formatShortDate('2026-11-20'), '20 Nov');
    assert.equal(formatLongDate('2026-01-05'), '5 Jan 2026');
  });
  it('uses the local calendar date for today', () => {
    assert.equal(toIsoDate(new Date(2026, 10, 20, 23, 59)), '2026-11-20');
  });
});

describe('receiving validation (FR-REC-015, FR-REC-018)', () => {
  it('accepts positive decimals with at most 3 decimals', () => {
    assert.equal(isPositiveDecimal('2.8'), true);
    assert.equal(isPositiveDecimal('8105.125'), true);
    assert.equal(isPositiveDecimal('0'), false);
    assert.equal(isPositiveDecimal('1.2345'), false);
    assert.equal(isPositiveDecimal('-2'), false);
    assert.equal(isPositiveDecimal('2.'), false);
  });
  it('has no errors for a valid form; coil ID is not validated here because it is optional', () => {
    assert.deepEqual(validateReceivingFields(valid), {});
    assert.equal(firstProblemLabel(valid, {}), null);
  });
  it('marks empty required fields and names the first one on the button', () => {
    const input = { ...valid, widthMm: '', weightKg: '' };
    const errors = validateReceivingFields(input);
    assert.equal(errors.widthMm, 'Required');
    assert.equal(errors.weightKg, 'Required');
    assert.equal(firstProblemLabel(input, errors), 'Enter width to continue');
  });
  it('says Fix for an invalid typed value', () => {
    const input = { ...valid, weightKg: '81.0505' };
    assert.equal(firstProblemLabel(input, validateReceivingFields(input)), 'Fix weight to continue');
  });
  it('rejects impossible calendar dates', () => {
    const input = { ...valid, entryDate: '2026-02-30' };
    assert.equal(validateReceivingFields(input).entryDate, 'Pick the date the coil arrived.');
  });
});
