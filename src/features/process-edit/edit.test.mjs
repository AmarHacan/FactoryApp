import assert from 'node:assert/strict';
import test from 'node:test';
import { changeLine, diffKg, savedToast, toPayload, toRecordHistory, washChanges, washFormFrom } from './edit-logic.ts';
import { activityText, toActivity } from '../inventory-delete/delete-logic.ts';

// EDT-001 Washing (process-edit FRD FR-EDT-003–007): what the edit form sends and what history and Activity say.
const coil = { weightAfterKg: '2955.000', outAt: '2026-12-11T04:30:00Z', reference: 'WR-2026-044', remarks: null };

test('the form starts from the stored coil; only changed fields count', () => {
  const before = washFormFrom(coil);
  assert.deepEqual(before, { weight_after_kg: '2955', out_at: '2026-12-11T04:30:00.000Z', reference: 'WR-2026-044', remarks: '' });
  assert.deepEqual(washChanges(before, { ...before, weight_after_kg: '2955.0', reference: ' WR-2026-044 ', out_at: '2026-12-11T04:30:40.000Z' }), [],
    'same kg, same reference trimmed, the same minute');
  const changes = washChanges(before, { ...before, weight_after_kg: '2975', remarks: 'Scale 2' }, 'BS-1207-A');
  assert.deepEqual(changes, [
    { lineId: null, code: 'BS-1207-A', field: 'weight_after_kg', old: '2955', new: '2975' },
    { lineId: null, code: 'BS-1207-A', field: 'remarks', old: null, new: 'Scale 2' },
  ]);
  assert.deepEqual(toPayload(changes), { weight_after_kg: '2975', remarks: 'Scale 2' });
  assert.deepEqual(toPayload([{ lineId: null, code: 'X', field: 'reference', old: 'A', new: null }]), { reference: '' }, 'empty clears it');
  assert.equal(diffKg(changes, 'weight_after_kg'), 20);
  assert.equal(diffKg(changes, 'out_at'), null);
});

test('toast, history and Activity read the log rows', () => {
  const change = { lineId: null, code: 'BS-1207-A', field: 'weight_after_kg', old: '2955.000', new: '2975.000' };
  assert.equal(changeLine(change), 'kg out 2,955 kg → 2,975 kg');
  assert.equal(changeLine({ ...change, lineId: 'l1', code: 'CCC-B' }), 'CCC-B kg out 2,955 kg → 2,975 kg', 'a line starts with its code');
  assert.equal(savedToast('BS-1207-A', [change]), 'BS-1207-A updated: kg out 2,955 kg → 2,975 kg.');
  const history = toRecordHistory({ saved_by: 'Sami', saved_at: '2026-12-11T04:31:00Z',
    edits: [{ edit_id: 'e1', at: '2026-12-11T07:05:00Z', by: 'Kamran', reason: 'Scale re-checked',
      changes: [{ line_id: null, code: 'BS-1207-A', field: 'weight_after_kg', old: '2955.000', new: '2975.000' }] }] });
  assert.equal(history?.savedBy, 'Sami');
  assert.deepEqual(history?.edits[0]?.changes, [change]);
  assert.equal(toRecordHistory(null), null);
  const [row] = toActivity([{ id: 'e1', happened_at: '2026-12-11T07:05:00Z', kind: 'changed', action: 'edited', code: 'BS-1207-A', by_name: 'Kamran',
    reason: 'Scale re-checked', effect: null, summary: { record_id: 'c1', changes: [{ line_id: null, code: 'BS-1207-A', field: 'weight_after_kg',
      old: '2955.000', new: '2975.000' }] }, removed: null }]);
  assert.deepEqual(activityText(row), { title: 'Edited: BS-1207-A', line: 'by Kamran · kg out 2,955 kg → 2,975 kg' });
});

test('Big slitting: line changes, payload, stock difference (coils only) and duplicate IDs', async () => {
  const { bsChanges, bsDuplicateIds, bsFormFrom, bsPayload, bsStockDiffKg, showValue } = await import('./edit-logic.ts');
  const before = bsFormFrom({ operationDate: '2026-12-10', reference: 'BS-2026-015', remarks: null, children: [
    { id: 'a', childCode: 'CCC-A', childType: 'coil', widthMm: '620.000', weightKg: '3950.000', locked: true },
    { id: 'b', childCode: 'CCC-B', childType: 'coil', widthMm: '620.000', weightKg: '4060.000', locked: false },
    { id: 'w', childCode: 'CCC-W1', childType: 'waste', widthMm: '8.000', weightKg: '25.000', locked: false },
  ] });
  assert.equal(before.lines[1].weight_kg, '4060');
  const form = { ...before, reference: 'BS-2026-016', lines: before.lines.map((line) =>
    line.id === 'b' ? { ...line, weight_kg: '3940' } : line.id === 'w' ? { ...line, weight_kg: '30', width_mm: '8.0' } : line) };
  const changes = bsChanges(before, form, 'CCC');
  assert.deepEqual(changes, [
    { lineId: null, code: 'CCC', field: 'reference', old: 'BS-2026-015', new: 'BS-2026-016' },
    { lineId: 'b', code: 'CCC-B', field: 'weight_kg', old: '4060', new: '3940' },
    { lineId: 'w', code: 'CCC-W1', field: 'weight_kg', old: '25', new: '30' },
  ], '8 and 8.0 are the same width');
  assert.deepEqual(bsPayload(changes), { reference: 'BS-2026-016', lines: [{ id: 'b', weight_kg: '3940' }, { id: 'w', weight_kg: '30' }] });
  assert.equal(bsStockDiffKg(before, changes), -120, 'waste is not stock');
  assert.deepEqual([...bsDuplicateIds({ ...form, lines: form.lines.map((line) => (line.id === 'b' ? { ...line, child_code: ' ccc-a' } : line)) })], ['ccc-a']);
  assert.equal(showValue('operation_date', '2026-12-10'), '10 Dec 2026');
});

test('Cold rolling: the form from the rolling; numbers by value, times to the minute', async () => {
  const { crChanges, crFormFrom, diffKg, toPayload } = await import('./edit-logic.ts');
  const before = crFormFrom({ actualThicknessMm: '1.120', widthOutMm: '97.000', weightOutKg: '2515.000', startedAt: '2026-12-11T05:00:00Z',
    finishedAt: '2026-12-11T07:20:00Z', reference: null, remarks: 'Pass 2' });
  assert.equal(before.actual_thickness_mm, '1.12');
  assert.deepEqual(crChanges(before, { ...before, width_out_mm: '97.0', finished_at: '2026-12-11T07:20:30.000Z' }), []);
  const changes = crChanges(before, { ...before, weight_out_kg: '2505', remarks: '' }, 'BS-1205-B');
  assert.deepEqual(changes.map((change) => [change.field, change.old, change.new]), [['weight_out_kg', '2515', '2505'], ['remarks', 'Pass 2', null]]);
  assert.deepEqual(toPayload(changes), { weight_out_kg: '2505', remarks: '' });
  assert.equal(diffKg(changes, 'weight_out_kg'), -10);
});

test('Small slitting: strips and waste (no width), stock difference (strips only), total and duplicate IDs', async () => {
  const { bsPayload, duplicateIds, ssChanges, ssFormFrom, ssStockDiffKg, ssTotalKg, RECORD_ROUTE } = await import('./edit-logic.ts');
  const before = ssFormFrom({ operationDate: '2026-12-11', reference: null, remarks: null, outputs: [
    { id: 'a', code: 'SE-A1', outputType: 'strip', widthMm: '200.000', weightKg: '1000.000', locked: false },
    { id: 'b', code: 'SE-A2', outputType: 'strip', widthMm: '200.000', weightKg: '900.000', locked: true },
    { id: 'w', code: 'SE-A-W', outputType: 'waste', widthMm: null, weightKg: '40.000', locked: false },
  ] });
  assert.deepEqual(before.lines.map((line) => [line.width_mm, line.weight_kg]), [['200', '1000'], ['200', '900'], ['', '40']]);
  const form = { ...before, lines: before.lines.map((line) =>
    line.id === 'a' ? { ...line, weight_kg: '990', code: 'SE-A1X', width_mm: '200.0' } : line.id === 'w' ? { ...line, weight_kg: '50' } : line) };
  const changes = ssChanges(before, form, 'SE-A');
  assert.deepEqual(changes, [
    { lineId: 'a', code: 'SE-A1X', field: 'code', old: 'SE-A1', new: 'SE-A1X' },
    { lineId: 'a', code: 'SE-A1X', field: 'weight_kg', old: '1000', new: '990' },
    { lineId: 'w', code: 'SE-A-W', field: 'weight_kg', old: '40', new: '50' },
  ], '200 and 200.0 are the same width; waste has no width');
  assert.deepEqual(bsPayload(changes), { lines: [{ id: 'a', code: 'SE-A1X', weight_kg: '990' }, { id: 'w', weight_kg: '50' }] });
  assert.equal(ssStockDiffKg(before, changes), -10, 'waste is not stock');
  assert.equal(ssTotalKg(form), 1940);
  assert.deepEqual([...duplicateIds(['SE-A1', ' se-a1', 'SE-A2'])], ['se-a1']);
  assert.equal(RECORD_ROUTE.small_slitting, '/small-slitting-operation');
});

test('Pipe making: pipes and kg by value; Activity opens the bundle', async () => {
  const { pmChanges, pmFormFrom, toPayload, RECORD_ROUTE } = await import('./edit-logic.ts');
  const before = pmFormFrom({ pipes: 70, weightKg: '963.000' });
  assert.deepEqual(before, { pipes_qty: '70', weight_kg: '963' });
  assert.deepEqual(pmChanges(before, { pipes_qty: '70', weight_kg: '963.0' }), []);
  const changes = pmChanges(before, { pipes_qty: '68', weight_kg: '935' }, '281126-5');
  assert.deepEqual(changes.map((change) => [change.code, change.field, change.old, change.new]),
    [['281126-5', 'pipes_qty', '70', '68'], ['281126-5', 'weight_kg', '963', '935']]);
  assert.deepEqual(toPayload(changes), { pipes_qty: '68', weight_kg: '935' });
  assert.equal(RECORD_ROUTE.pipe_making, '/pipe-bundle');
});
