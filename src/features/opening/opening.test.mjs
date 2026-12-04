import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  coilFrom, formatKg, fromParent, isTyped, lineAfter, lineProblems, nextId, saveLabel, savedNotice, shippedStages, stageById, STAGES, totalLine,
} from './opening-logic.ts';

const line = (over = {}) => ({ key: 'k', code: 'KKK', thicknessMm: '2.00', widthMm: '1250', weightKg: '18400', ...over });

describe('stages (FR-OPN-003, 004)', () => {
  it('nine stages in factory order, each saying where it shows up', () => {
    assert.deepEqual(STAGES.map((stage) => stage.id), ['coils', 'slit', 'in_tank', 'washed', 'on_mill', 'rolled', 'strips', 'on_machine', 'bundles']);
    assert.equal(stageById('coils')?.joins, 'Receiving › Available');
    assert.equal(stageById('nope'), undefined);
  });
  it('names the weight for the stage', () => {
    assert.deepEqual(['coils', 'in_tank', 'washed', 'on_mill', 'rolled'].map((id) => stageById(id)?.weightLabel),
      ['Weight now', 'Before wash', 'After wash', 'Before rolling', 'After rolling']);
  });
  it('lists only the stages whose database part is applied (step by step)', () => {
    assert.deepEqual(shippedStages(0), []);
    assert.deepEqual(shippedStages(1), ['coils']);
    assert.deepEqual(shippedStages(2), ['coils', 'slit', 'in_tank', 'washed', 'on_mill', 'rolled']);
    assert.deepEqual(shippedStages(9), shippedStages(2));
  });
});

describe('Add line (FR-OPN-004)', () => {
  it('suggests the next ID after a number or a dash-letter', () => {
    assert.equal(nextId('GGG-A3'), 'GGG-A4');
    assert.equal(nextId('KKK-9'), 'KKK-10');
    assert.equal(nextId('A-009'), 'A-010');
    assert.equal(nextId('CCC-A'), 'CCC-B');
    assert.equal(nextId('CCC-Z'), 'CCC-AA');
    assert.equal(nextId('ccc-b'), 'ccc-c');
  });
  it('suggests nothing otherwise', () => {
    assert.equal(nextId('KKK'), '');
    assert.equal(nextId(''), '');
  });
  it('copies thickness and width, not the weight', () => {
    assert.deepEqual(lineAfter(line({ code: 'GGG-A3', weightKg: '500' }), 'n'),
      { key: 'n', code: 'GGG-A4', thicknessMm: '2.00', widthMm: '1250', weightKg: '' });
    assert.deepEqual(lineAfter(undefined, 'f'), { key: 'f', code: '', thicknessMm: '', widthMm: '', weightKg: '' });
  });
});

describe('Save (FR-OPN-008)', () => {
  it('names the first problem on the button', () => {
    assert.equal(saveLabel(1, []), 'Save 1 item');
    assert.equal(saveLabel(3, []), 'Save 3 items');
    const missing = lineProblems([line(), line({ code: 'LLL' }), line({ code: '', weightKg: '' })]);
    assert.equal(saveLabel(3, missing), 'Enter the ID on line 3');
    const twice = lineProblems([line(), line({ code: ' kkk ' })]);
    assert.equal(saveLabel(2, twice), 'Fix line 2: ID already used');
    assert.equal(saveLabel(1, lineProblems([line({ weightKg: '0' })])), 'Fix line 1: More than 0');
  });
  it('checks each field: required, above 0, at most 3 decimals', () => {
    assert.deepEqual(lineProblems([line({ thicknessMm: '2.0001', widthMm: 'x', weightKg: '' })]), [
      { line: 1, field: 'thickness_mm', message: 'At most 3 decimals.' },
      { line: 1, field: 'width_mm', message: 'Enter a number.' },
      { line: 1, field: 'weight_kg', message: 'Enter the weight.' },
    ]);
    assert.deepEqual(lineProblems([line()]), []);
  });
  it('totals the lines and says what was saved', () => {
    assert.equal(totalLine([line(), line({ weightKg: '17848' }), line({ weightKg: '' })]), '3 lines · 36,248 kg');
    assert.equal(totalLine([line({ weightKg: '' })]), '1 line');
    assert.equal(formatKg(6400.5), '6,400.5');
    assert.equal(savedNotice(3, stageById('coils')), '3 items saved in Coils not slit yet. They are live now.');
    assert.ok(isTyped(line()));
    assert.ok(!isTyped(line({ code: '', weightKg: '' })));
  });
});

describe('Opening tag text (FR-OPN-011)', () => {
  it('drops "From {parent}" for an opening item, which shows the tag instead', () => {
    assert.equal(fromParent('FST-8532', false, 'not washed'), 'From FST-8532 · not washed');
    assert.equal(fromParent('—', true, 'not washed'), 'not washed');
  });
  it('names an opening coil on a form', () => {
    assert.equal(coilFrom('FST-8532', false), 'Coil · from FST-8532');
    assert.equal(coilFrom('—', true, ' · washed 1 Dec'), 'Coil · opening stock · washed 1 Dec');
  });
});
