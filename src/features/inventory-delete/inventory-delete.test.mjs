import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { en } from '../../i18n/en.ts';
import { zh } from '../../i18n/zh.ts';
import { textFor } from '../../i18n/text.ts';
import { ACCESS_CATALOG } from '../access/catalog.ts';
import {
  activityText, confirmText, DELETE_CARDS, DELETE_KEY, deletedNotice, EFFECTS, PART2_CARDS, filterActivity, groupByDay, inUseFromError, inUseText, isGone, reasonOk,
  removedLines, swipeAction, toActivity, toStates, USE_REASONS,
} from './delete-logic.ts';

const state = (extra) => toStates([{ id: 'x', can_delete: true, reason: null, label: 'RT-4068', items: null, kg: null, pipes: null, back: null, ...extra }]).get('x');

describe('Delete keys (docs/44 FR-DEL-001)', () => {
  it('every card has a red Delete operation that needs one of its views', () => {
    for (const process of ACCESS_CATALOG) {
      const op = process.operations.find((item) => item.key === `${process.id}.delete`);
      // ACT-001 (B5): an invoice is never deleted; Accounts has Void instead.
      if (['approvals', 'prices', 'short_orders', 'accounts', 'analytics', 'users', 'roles', 'slitting_planner'].includes(process.id)) {
        assert.equal(op, undefined, `${process.id} has no Delete (design: no Delete tick)`);
        continue;
      }
      assert.ok(op, process.id);
      assert.equal(op.label, 'Delete');
      assert.equal(op.danger, true);
      assert.ok(process.views.some((view) => view.key === op.needs), process.id);
    }
  });
  it('every card with a Delete operation deletes with its own key (part 1: Inventory; part 2: settings, sales, dispatch)', () => {
    assert.deepEqual(DELETE_CARDS.map((card) => DELETE_KEY[card]), ['receiving.delete', 'big_slitting.delete', 'washing.delete',
      'cold_rolling.delete', 'small_slitting.delete', 'pipe_making.delete', 'opening_stock.delete', 'molds.delete', 'gauges.delete',
      'machines.delete', 'sales_orders.delete', 'customers.delete', 'dispatch.delete']);
    const withDelete = ACCESS_CATALOG.filter((process) => process.operations.some((op) => op.key === `${process.id}.delete`)).map((p) => p.id);
    assert.deepEqual([...DELETE_CARDS].sort(), withDelete.sort());
    assert.deepEqual(PART2_CARDS, ['molds', 'gauges', 'machines', 'sales_orders', 'customers', 'dispatch']);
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
    // Part 2 (PROP-039) recreates del_use_text with its reasons added.
    const sql = readFileSync(new URL('../../../supabase/migrations/20261209200000_delete_part2.sql', import.meta.url), 'utf8');
    for (const reason of USE_REASONS) {
      const line = en[`del.use.${reason}`].replace('{ref}', '%s').replace('{place}', '%s').replace(/'/g, "''");
      assert.ok(sql.includes(line), reason);
    }
  });
});

describe('Part 2: settings, sales and dispatch (DEL-003, FR-DEL-007–010)', () => {
  it('Molds, Gauges, Machines: removed for good; a used one says why', () => {
    assert.deepEqual(confirmText('molds', state({ label: 'RT-4060' })), { title: 'Delete RT-4060?', body: 'It was never used. It is removed for good.' });
    assert.equal(inUseText(state({ can_delete: false, reason: 'gauges', ref: 'RT-4060' }).use), 'RT-4060 has gauges. Delete its gauges first.');
    assert.equal(inUseText(state({ can_delete: false, reason: 'settings_used', ref: 'M3' }).use),
      'M3 is used, so it can\'t be deleted. Turn Active off to hide it.');
  });
  it('Customer: grey with "Has orders" (DEL-CUST); the confirm names its code', () => {
    assert.equal(inUseText(state({ can_delete: false, reason: 'has_orders', ref: 'Customer A' }).use),
      'Has orders, so it can\'t be deleted. Turn Active off to hide it.');
    assert.equal(confirmText('customers', state({ label: 'Customer A', back: 'CUST-0001' })).body,
      'Customer A (CUST-0001) has no orders. It leaves the Customers list.');
  });
  it('Order: Cancel order, not Delete; it counts the locked pipes freed (DEL-ORDER)', () => {
    const order = confirmText('sales_orders', state({ label: 'SO-0012', pipes: 40 }));
    assert.equal(order.title, 'Cancel order SO-0012?');
    assert.equal(order.action, 'Cancel order');
    assert.equal(order.body, 'Nothing has been dispatched. Its 40 locked pipes are freed and its short orders are closed. The order is kept as Cancelled.');
    assert.equal(deletedNotice('SO-0012', undefined, 'sales_orders'), 'SO-0012 cancelled.');
    assert.equal(deletedNotice('RT-4060', undefined, 'molds'), 'RT-4060 deleted.');
    assert.equal(inUseText(state({ can_delete: false, reason: 'order_dispatched', ref: 'SO-0012' }).use),
      'Pipes of SO-0012 have been dispatched, so it can\'t be cancelled. Close it short instead.');
  });
  it('Activity: cancels read as Cancelled, with what happened; older dispatch cancels as Changed', () => {
    const rows = toActivity([
      { id: '1', happened_at: '2026-12-07T10:00:00Z', kind: 'deleted', action: 'deleted', code: 'SO-0012', by_name: 'Admin', reason: 'x',
        effect: 'order_cancelled', summary: { label: 'SO-0012', pipes: 40 }, removed: null },
      { id: '2', happened_at: '2026-12-07T09:00:00Z', kind: 'deleted', action: 'deleted', code: 'DSP-0004', by_name: 'Asif', reason: 'y',
        effect: 'dispatch_cancelled', summary: { label: 'DSP-0004', back: 'CHL-0004' }, removed: null },
      { id: '3', happened_at: '2026-12-06T09:00:00Z', kind: 'changed', action: 'dispatch_cancelled', code: 'DSP-0002', by_name: 'Admin',
        reason: 'z', effect: null, summary: { back: 'CHL-0002' }, removed: null },
      { id: '4', happened_at: '2026-12-05T09:00:00Z', kind: 'deleted', action: 'deleted', code: 'RT-4060', by_name: 'Admin', reason: 'z',
        effect: 'removed', summary: { label: 'RT-4060' }, removed: null },
    ]);
    assert.deepEqual(rows.map((row) => activityText(row)), [
      { title: 'Cancelled: SO-0012', line: 'by Admin · locked pipes freed, short orders closed' },
      { title: 'Cancelled: DSP-0004', line: 'by Asif · pipes back to inventory, challan CHL-0004 void' },
      { title: 'Cancelled: DSP-0002', line: 'by Admin · pipes back to inventory, challan CHL-0002 void' },
      { title: 'Deleted: RT-4060', line: 'by Admin · removed' },
    ]);
    assert.equal(filterActivity(rows, 'changed').length, 1);
  });
  it('every new line has its Chinese line', () => {
    for (const key of Object.keys(en).filter((k) => k.startsWith('del.'))) assert.ok(zh[key], key);
  });
});
