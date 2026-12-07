import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { en } from '../../i18n/en.ts';
import { zh } from '../../i18n/zh.ts';
import { textFor } from '../../i18n/text.ts';
import { ACCESS_CATALOG } from '../access/catalog.ts';
import {
  activityText, confirmText, DELETE_CARDS, DELETE_KEY, EFFECTS, filterActivity, groupByDay, inUseFromError, inUseText, isGone, reasonOk,
  removedLines, swipeAction, toActivity, toStates, USE_REASONS,
} from './delete-logic.ts';

const state = (extra) => toStates([{ id: 'x', can_delete: true, reason: null, label: 'RT-4068', items: null, kg: null, pipes: null, back: null, ...extra }]).get('x');

describe('Delete keys (docs/44 FR-DEL-001)', () => {
  it('every card has a red Delete operation that needs one of its views', () => {
    for (const process of ACCESS_CATALOG) {
      const op = process.operations.find((item) => item.key === `${process.id}.delete`);
      if (['approvals', 'prices', 'short_orders', 'analytics', 'users', 'roles', 'slitting_planner'].includes(process.id)) {
        assert.equal(op, undefined, `${process.id} has no Delete (design: no Delete tick)`);
        continue;
      }
      assert.ok(op, process.id);
      assert.equal(op.label, 'Delete');
      assert.equal(op.danger, true);
      assert.ok(process.views.some((view) => view.key === op.needs), process.id);
    }
  });
  it('part 1 deletes from the seven Inventory cards with their own key', () => {
    assert.deepEqual(DELETE_CARDS.map((card) => DELETE_KEY[card]), ['receiving.delete', 'big_slitting.delete', 'washing.delete',
      'cold_rolling.delete', 'small_slitting.delete', 'pipe_making.delete', 'opening_stock.delete']);
  });
});

describe('Swipe and In use (FR-DEL-002, 004)', () => {
  it('red Delete, grey In use, nothing without the key or before the state loaded', () => {
    assert.deepEqual(swipeAction(state({}), true), { label: 'Delete', danger: true });
    assert.deepEqual(swipeAction(state({ can_delete: false, reason: 'washed', ref: 'B-1187' }), true), { label: 'In use', danger: false });
    assert.equal(swipeAction(state({}), false), null);
    assert.equal(swipeAction(undefined, true), null);
  });
  it('In use names what uses it and where to delete first', () => {
    const blocked = state({ can_delete: false, reason: 'washed', ref: 'B-1187' });
    assert.equal(blocked.canDelete, false);
    assert.equal(inUseText(blocked.use), 'B-1187 has been washed. Delete that washing first in Washing › Inventory.');
    assert.equal(inUseText({ reason: 'on_machine', ref: 'S-2043', place: 'M3' }), 'S-2043 was loaded on M3. Take it off in Pipe making first.');
    // An unknown reason from a later database still reads as a sentence.
    assert.equal(inUseText(state({ can_delete: false, reason: 'later_kind', ref: 'X' }).use), 'X is used by a later step.');
  });
  it('a refused delete carries its reason (DEL01); a vanished one is DEL02', () => {
    assert.deepEqual(inUseFromError({ code: 'DEL01', details: '{"reason": "slit", "ref": "RT-4071", "place": null}' }),
      { reason: 'slit', ref: 'RT-4071', place: null });
    assert.equal(inUseFromError({ code: 'P0001', details: '{}' }), null);
    assert.equal(inUseFromError({ code: 'DEL01', details: 'not json' }), null);
    assert.equal(isGone({ code: 'DEL02' }), true);
  });
});

describe('Confirm (FR-DEL-003)', () => {
  it('says what goes and where the stock goes back', () => {
    assert.deepEqual(confirmText('receiving', state({ label: 'RT-4071', kg: '5120.000' })),
      { title: 'Delete RT-4071?', body: 'Removed: RT-4071, 5,120 kg. Stock: 5,120 kg less in Receiving.' });
    assert.deepEqual(confirmText('big_slitting', state({ items: ['B-1190', 'B-1191', 'B-1192'], kg: '40', back: 'RT-4068' })), {
      title: 'Delete the slitting of RT-4068?',
      body: 'Removed: B-1190, B-1191 and B-1192, with 40 kg waste. RT-4068 goes back to Available coils.',
    });
    assert.equal(confirmText('small_slitting', state({ label: 'B-1150', items: ['S-2050'], kg: '0', back: 'B-1150' })).body,
      'Removed: S-2050. B-1150 goes back to Available coils.');
    assert.equal(confirmText('washing', state({ label: 'B-1187', kg: '1350' })).body, 'B-1187 goes back to Ready to wash at 1,350 kg.');
    assert.equal(confirmText('pipe_making', state({ label: '281126-4', kg: '1212', pipes: 120, back: 'ready_strips' })).body,
      '120 pipes, 1,212 kg. It is the last bundle of a completed process: the process is cancelled and its strips go back to Ready strips.');
  });
  it('a reason is required, at most 200 characters', () => {
    assert.equal(reasonOk('  '), false);
    assert.equal(reasonOk('Entered twice'), true);
    assert.equal(reasonOk('x'.repeat(201)), false);
  });
});

describe('Activity (FR-DEL-013)', () => {
  const rows = toActivity([
    { id: '1', happened_at: '2026-12-07T07:31:00Z', kind: 'deleted', action: 'deleted', code: 'RT-4068', by_name: 'Admin', reason: 'Wrong widths',
      effect: 'coil_back', summary: { back: 'RT-4068', items: ['B-1190', 'B-1191', 'B-1192'] }, removed: { big_slitting_children: [{ child_code: 'B-1190', weight_kg: '1250.000' }] } },
    { id: '2', happened_at: '2026-12-05T11:40:00Z', kind: 'changed', action: 'corrected', code: '281126-4', by_name: 'Imran', reason: 'Recount',
      effect: 'waste', summary: { old_pipes: 120, new_pipes: 118, old_kg: '1212.000', new_kg: '1190.000' }, removed: null },
  ]);
  it('newest first; chips All / Deleted / Changed; grouped by day', () => {
    assert.deepEqual(rows.map((row) => row.id), ['1', '2']);
    assert.deepEqual(filterActivity(rows, 'deleted').map((row) => row.id), ['1']);
    assert.deepEqual(filterActivity(rows, 'changed').map((row) => row.id), ['2']);
    assert.equal(groupByDay(rows).length, 2);
  });
  it('a row says what, who and where the stock went back', () => {
    assert.deepEqual(activityText(rows[0]), { title: 'Deleted: RT-4068', line: 'by Admin · 3 removed · RT-4068 back to Available coils' });
    assert.deepEqual(activityText(rows[1]), { title: 'Corrected: 281126-4', line: 'by Imran · 120 → 118 pipes, 1,212 → 1,190 kg' });
    assert.deepEqual(removedLines(rows[0].removed), [{ table: 'big_slitting_children', lines: ['B-1190 · 1,250 kg'] }]);
  });
});

describe('Language (FR-DEL-012)', () => {
  it('every reason, effect and delete line is in English and Chinese', () => {
    const keys = Object.keys(en).filter((key) => key.startsWith('del.'));
    for (const reason of USE_REASONS) assert.ok(keys.includes(`del.use.${reason}`), reason);
    for (const effect of EFFECTS) assert.ok(keys.includes(`del.effect.${effect}`), effect);
    for (const key of keys) assert.ok(zh[key], key);
    assert.match(confirmText('washing', state({ label: 'B-1', kg: '1' }), textFor('zh')).title, /[一-鿿]/);
  });
  it('the database sentences match the app\'s English lines', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/20261209100000_delete_from_inventory.sql', import.meta.url), 'utf8');
    for (const reason of USE_REASONS) {
      const line = en[`del.use.${reason}`].replace('{ref}', '%s').replace('{place}', '%s').replace(/'/g, "''");
      assert.ok(sql.includes(line), reason);
    }
  });
});
