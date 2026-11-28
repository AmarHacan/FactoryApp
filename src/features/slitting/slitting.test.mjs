import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeBalance, firstSlittingProblem, formatMilli, idLetters, lettersToNumber, storedToMilli, suggestChildCode, toMilli, validateLines,
} from './slitting-math.ts';

const parent = { coilCode: 'CCC', widthMm: '1250.000', originalWeightKg: '7980.000' };
const line = (key, type, childCode, widthMm, weightKg) => ({ key, type, childCode, widthMm, weightKg });

describe('decimal handling', () => {
  it('converts to integer thousandths exactly', () => {
    assert.equal(toMilli('7980'), 7980000);
    assert.equal(toMilli('0.001'), 1);
    assert.equal(toMilli('3950.125'), 3950125);
    assert.equal(toMilli('0'), null);
    assert.equal(toMilli('1.2345'), null);
    assert.equal(toMilli('abc'), null);
    assert.equal(storedToMilli('7980.000'), 7980000);
    assert.equal(storedToMilli('0'), 0);
  });
  it('formats thousandths for display', () => {
    assert.equal(formatMilli(7980000), '7,980');
    assert.equal(formatMilli(90500), '90.5');
    assert.equal(formatMilli(-30000), '-30');
  });
});

describe('suggested IDs (FR-SLT-012, FR-SLT-013)', () => {
  it('starts at A and continues after saved records (DEC-043)', () => {
    assert.equal(suggestChildCode('CCC', 'coil', []), 'CCC-A');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-A', 'ccc-b', 'CCC-W1']), 'CCC-C');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-Z']), 'CCC-AA');
    assert.equal(suggestChildCode('CCC', 'waste', ['CCC-A', 'CCC-W1']), 'CCC-W2');
    assert.equal(suggestChildCode('CCC', 'waste', ['CCC-W']), 'CCC-W1');
  });
  it('ignores old numeric IDs, other parents, and escapes regex characters in the parent ID', () => {
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-1', 'CCC-2']), 'CCC-A');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCCX-E', 'AAA-I', 'CCC-A1']), 'CCC-A');
    assert.equal(suggestChildCode('A.B', 'coil', ['AXB-D', 'A.B-B']), 'A.B-C');
  });
  it('skips W in every position (SLT-002, DR-05)', () => {
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-V']), 'CCC-X');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-Z']), 'CCC-AA');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-AV']), 'CCC-AX');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-VZ']), 'CCC-XA');
    assert.deepEqual([1, 22, 23, 25, 26, 47, 48, 650, 651].map(idLetters), ['A', 'V', 'X', 'Z', 'AA', 'AV', 'AX', 'ZZ', 'AAA']);
    for (let n = 1; n <= 20_000; n += 1) assert.doesNotMatch(idLetters(n), /W/);
  });
  it('ignores child IDs containing W when finding the highest letter (SLT-002)', () => {
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-W']), 'CCC-A');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-A', 'CCC-W']), 'CCC-B');
    assert.equal(suggestChildCode('CCC', 'coil', ['CCC-AW', 'CCC-B']), 'CCC-C');
    assert.equal(lettersToNumber('W'), null);
    assert.equal(lettersToNumber('aw'), null);
  });
  it('a typed child ID with W still saves when it is free', () => {
    const errors = validateLines([line('1', 'coil', 'CCC-W', '620', '3950')], new Set(['ccc-a']));
    assert.equal(errors[0].childCode, undefined);
  });
  it('idLetters and lettersToNumber are exact inverses', () => {
    for (let n = 1; n <= 20_000; n += 1) assert.equal(lettersToNumber(idLetters(n)), n);
    assert.equal(lettersToNumber('x'), 23);
  });
});

describe('balance and problems (FR-SLT-014, FR-SLT-015, FR-SLT-018, FR-SLT-023)', () => {
  it('reports the exact amount over the parent weight', () => {
    const lines = [line('1', 'coil', 'CCC-1', '620', '3950'), line('2', 'coil', 'CCC-2', '620', '4060')];
    const balance = computeBalance(parent, [], lines);
    assert.equal(balance.weightLeft, -30000);
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set()), balance), 'Reduce weight by 30 kg to continue');
  });
  it('allows a partial save that leaves weight and width', () => {
    const lines = [line('1', 'coil', 'CCC-1', '620', '3950'), line('2', 'coil', 'CCC-2', '620', '3940')];
    const balance = computeBalance(parent, [], lines);
    assert.equal(balance.weightLeft, 90000);
    assert.equal(balance.widthLeft, 10000);
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set()), balance), null);
  });
  it('includes saved records and reaches exactly zero', () => {
    const existing = [{ childCode: 'CCC-1', widthMm: '620', weightKg: '3950' }, { childCode: 'CCC-2', widthMm: '620', weightKg: '3940' }];
    const lines = [line('3', 'waste', 'CCC-W1', '10', '90')];
    const balance = computeBalance(parent, existing, lines);
    assert.equal(balance.weightLeft, 0);
    assert.equal(balance.widthLeft, 0);
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set(['ccc-1', 'ccc-2'])), balance), null);
  });
  it('V2: allows the full width while weight is left (FR-SLT-022 withdrawn)', () => {
    const lines = [line('1', 'coil', 'CCC-1', '1250', '7900')];
    const balance = computeBalance(parent, [], lines);
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set()), balance), null);
  });
  it('V2: allows widths totalling more than the parent and reports the excess (FR-SLT-023)', () => {
    const lines = [line('1', 'coil', 'CCC-1', '700', '3950'), line('2', 'coil', 'CCC-2', '700', '3940')];
    const balance = computeBalance(parent, [], lines);
    assert.equal(balance.widthLeft, -150000);
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set()), balance), null);
  });
  it('V2: still blocks weight over the parent even when width is over too', () => {
    const lines = [line('1', 'coil', 'CCC-1', '1300', '8000')];
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set()), computeBalance(parent, [], lines)), 'Reduce weight by 20 kg to continue');
  });
});

describe('line validation (FR-SLT-011, FR-SLT-018)', () => {
  it('names the first missing field by record number', () => {
    const lines = [line('1', 'coil', 'CCC-1', '620', '3950'), line('2', 'coil', 'CCC-2', '', '')];
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set()), computeBalance(parent, [], lines)), 'Enter width on record 2');
  });
  it('rejects duplicates within the lines and against saved IDs, ignoring case', () => {
    const lines = [line('1', 'coil', 'CCC-1', '620', '100'), line('2', 'coil', 'ccc-1', '600', '100')];
    const errors = validateLines(lines, new Set());
    assert.equal(errors[1].childCode, 'Child ID ccc-1 already exists');
    const saved = validateLines([line('1', 'coil', 'AAA-1', '10', '10')], new Set(['aaa-1']));
    assert.equal(saved[0].childCode, 'Child ID AAA-1 already exists');
  });
  it('needs at least one record', () => {
    assert.equal(firstSlittingProblem([], [], computeBalance(parent, [], [])), 'Add a record to continue');
  });
});
