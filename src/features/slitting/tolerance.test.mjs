import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  completionOutcome, computeBalance, firstSlittingProblem, formatPctMilli, isWithinTolerance, kgToFinishMilli, leftPercent,
  pctToMilli, suggestChildCode, toleranceKgMilli, toleranceUsedLabel, validateLines, washStateOf, coilStageOf, stageFromName,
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

describe('every save finishes the coil (bookkeeping only, FR-SLT-030)', () => {
  // 25 NOV from the phone test: 1,000 kg parent, 1% = 10 kg.
  const p = { coilCode: '25 NOV', widthMm: '100', originalWeightKg: '1000' };
  const lines = (weights) => weights.map((weightKg, index) => ({ key: String(index), type: 'coil', childCode: `25 NOV-${index + 1}`, widthMm: '50', weightKg }));
  const problemFor = (weights) => {
    const l = lines(weights);
    return firstSlittingProblem(l, validateLines(l, new Set()), computeBalance(p, [], l), onePct);
  };

  it('blocks a save that leaves more than the tolerance and says how much more to record', () => {
    assert.equal(kgToFinishMilli(20_000, 1_000_000, onePct), 10_000);
    assert.equal(problemFor(['500', '480']), 'Record 10 kg more to continue');
  });

  it('allows a save that leaves 0 kg or is within the tolerance', () => {
    assert.equal(problemFor(['500', '500']), null);
    assert.equal(problemFor(['500', '490']), null);
    assert.equal(problemFor(['500', '495']), null);
  });

  it('still names an over-weight save first', () => {
    assert.equal(problemFor(['500', '520']), 'Reduce weight by 20 kg to continue');
  });
});

describe('Tolerance used (FR-SLT-029)', () => {
  it('shows the stored %', () => {
    assert.equal(toleranceUsedLabel('1.000', '2026-11-25T08:00:00+00:00'), '1%');
  });
  it('shows "–" for operations completed before the tolerance existed (stored as 0)', () => {
    assert.equal(toleranceUsedLabel('0.000', '2026-11-20T05:12:00.123+00:00'), '–');
    assert.equal(toleranceUsedLabel('0.000', null), '–');
    assert.equal(toleranceUsedLabel(null, null), '–');
  });
  it('keeps a real 0% chosen after the tolerance existed', () => {
    assert.equal(toleranceUsedLabel('0.000', '2026-11-26T08:00:00+00:00'), '0%');
  });
});

describe('wash state of a slit coil (FR-SLT-024)', () => {
  it('is none without washing records', () => assert.equal(washStateOf([]), 'none'));
  it('is in washing while a record has no out time', () => assert.equal(washStateOf([{ outAt: null }]), 'in_washing'));
  it('is washed once weighed out', () => assert.equal(washStateOf([{ outAt: '2026-11-27T05:00:00Z' }]), 'washed'));
  it('is in washing for a legacy rewash still in the tank', () =>
    assert.equal(washStateOf([{ outAt: '2026-11-21T05:00:00Z' }, { outAt: null }]), 'in_washing'));
});

describe('stage after slitting (FR-SLT-024, Cold rolling)', () => {
  const washed = [{ outAt: '2026-11-27T05:00:00Z' }];
  it('falls back to the wash state without a rolling', () => assert.equal(coilStageOf(washed, []), 'washed'));
  it('is in rolling while the rolling is open', () => assert.equal(coilStageOf(washed, [{ status: 'rolling' }]), 'in_rolling'));
  it('is rolled once finished', () => assert.equal(coilStageOf(washed, [{ status: 'finished' }]), 'rolled'));
});

describe('coil_stage from the server (USR-004)', () => {
  it('maps each stage name to the History label stage', () => {
    assert.deepEqual(['slit', 'washing', 'washed', 'rolling', 'rolled', 'small', 'other'].map(stageFromName),
      ['none', 'in_washing', 'washed', 'in_rolling', 'rolled', 'rolled', 'none']);
  });
});
