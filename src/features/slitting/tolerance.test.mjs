import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  completionOutcome, formatPctMilli, isWithinTolerance, leftPercent, pctToMilli, suggestChildCode, toleranceKgMilli,
} from './slitting-math.ts';

// CCC, 7,980 kg; default tolerance 1% = 79.8 kg (FR-SLT-015).
const parentWeight = 7_980_000;
const onePct = pctToMilli('1.000');

describe('tolerance (FR-SLT-015, 025, 027)', () => {
  it('parses and shows the percentage', () => {
    assert.equal(onePct, 1000);
    assert.equal(formatPctMilli(onePct), '1');
    assert.equal(formatPctMilli(pctToMilli('1.5')), '1.5');
  });

  it('compares exactly: 79.8 kg is within 1% of 7,980 kg, 79.801 kg is not', () => {
    assert.equal(isWithinTolerance(79_800, parentWeight, onePct), true);
    assert.equal(isWithinTolerance(79_801, parentWeight, onePct), false);
  });

  it('shows the tolerance in kg', () => {
    assert.equal(toleranceKgMilli(parentWeight, onePct), 79_800);
    assert.equal(toleranceKgMilli(7_985_500, onePct), 79_855);
  });

  it('classifies the outcome of a save', () => {
    assert.equal(completionOutcome(0, parentWeight, onePct), 'complete');
    assert.equal(completionOutcome(65_000, parentWeight, onePct), 'tolerance');
    assert.equal(completionOutcome(90_000, parentWeight, onePct), 'open');
    assert.equal(completionOutcome(-30_000, parentWeight, onePct), 'over');
    assert.equal(completionOutcome(65_000, parentWeight, 0), 'open');
  });

  it('shows kg left as a percentage with 2 decimals', () => {
    assert.equal(leftPercent(90_000, parentWeight), '1.13');
    assert.equal(leftPercent(65_000, parentWeight), '0.81');
  });

  it('names the Tolerance waste the same way the database does (highest W number + 1)', () => {
    assert.equal(suggestChildCode('CCC', 'waste', ['CCC-1', 'CCC-2', 'CCC-W1']), 'CCC-W2');
    assert.equal(suggestChildCode('CCC', 'waste', ['CCC-1']), 'CCC-W1');
  });
});
