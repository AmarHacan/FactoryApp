import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { pushFiles } from '../../../scripts/push-text.mjs';
import { en } from '../../i18n/en.ts';
import { zh } from '../../i18n/zh.ts';
import { english, textFor } from '../../i18n/text.ts';
import { canOpenScreen } from '../access/screens.ts';
import {
  badgeText, groupNotices, keepSince, NOTICE_KINDS, noticeIcon, noticeTarget, noticeText, noticeTime, noticeTone, pushNotice, receivableKinds, toNotice,
} from './notification-logic.ts';

const row = (kind, params, extra = {}) => ({
  id: extra.id ?? kind, kind, order_id: 'o1', dispatch_id: null, params, created_at: '2026-12-06T04:42:00.000Z', read_at: null, ...extra,
});
const notice = (kind, params, extra) => toNotice(row(kind, params, extra));
const text = (kind, params, t = english) => noticeText(notice(kind, params), t);

describe('Message text (docs/43 FR-NTF-001, 011; design table N1–N11)', () => {
  it('N1, N2: the order, customer, pipes and who sent it', () => {
    const p = { code: 'SO-0012', customer: 'Customer A', pipes: 1240, from: 'Bilal' };
    assert.deepEqual(text('order_submitted', p), { title: 'New order to approve', line: 'SO-0012 · Customer A · 1,240 pipes · from Bilal' });
    assert.deepEqual(text('order_resubmitted', p), { title: 'SO-0012 resubmitted', line: 'Customer A · 1,240 pipes · from Bilal' });
  });
  it('N3, N6: pipes locked, and the short part only when there is one', () => {
    assert.equal(text('order_approved', { code: 'SO-0012', customer: 'Customer A', locked: 1040, short: 200 }).line,
      'Customer A · 1,040 pipes locked · 200 to short orders');
    assert.equal(text('order_approved', { code: 'SO-0012', customer: 'Customer A', locked: 1040, short: 0 }).line, 'Customer A · 1,040 pipes locked');
    assert.equal(text('dispatch_ready', { code: 'SO-0012', customer: 'Customer A', locked: 1040 }).title, 'SO-0012 ready to dispatch');
  });
  it('N4, N5, N11: the reason in quotes', () => {
    assert.deepEqual(text('order_sent_back', { code: 'SO-0012', reason: 'Rate too low for 16G' }), { title: 'SO-0012 sent back', line: '“Rate too low for 16G”' });
    assert.equal(text('order_rejected', { code: 'SO-0012', reason: 'Unpaid' }).title, 'SO-0012 rejected');
    assert.equal(text('order_closed_short', { code: 'SO-0012', reason: 'Customer cancelled the rest' }).line, '“Customer cancelled the rest”');
  });
  it('N7–N10: size, pipes, dispatch and kg', () => {
    assert.deepEqual(text('short_order_new', { code: 'SO-0012', mold: '2x2', gauge: '16G', pipes: 200 }),
      { title: 'New short order: 2x2 16G', line: '200 pipes for SO-0012' });
    assert.deepEqual(text('short_order_filled', { code: 'SO-0010', mold: '2x2', gauge: '16G', pipes: 240 }),
      { title: 'Short order filled: 2x2 16G', line: 'SO-0010 · 240 pipes made and locked' });
    assert.deepEqual(text('order_dispatched', { code: 'SO-0008', dispatch: 'DSP-0031', pipes: 600, kg: 6240.5, left: 400 }),
      { title: 'SO-0008 dispatched', line: 'DSP-0031 · 600 pipes · 6,240.5 kg · 400 left' });
    assert.deepEqual(text('pipes_taken', { code: 'SO-0007', mold: '2x2', gauge: '16G', pipes: 12, for_order: 'SO-0008' }),
      { title: 'SO-0007: 12 pipes taken', line: '2x2 16G used for SO-0008 · back at the front of Short orders' });
  });
  it('N3–N6 name who decided (FR-NTF-013); older messages with no name keep their text', () => {
    const p = { code: 'SO-0012', customer: 'Customer A', locked: 1040, short: 0, reason: 'Unpaid', by: 'Tariq' };
    assert.equal(text('order_approved', p).title, 'SO-0012 approved by Tariq');
    assert.deepEqual(text('order_sent_back', p), { title: 'SO-0012 sent back by Tariq', line: '“Unpaid”' });
    assert.equal(text('order_rejected', p).title, 'SO-0012 rejected by Tariq');
    assert.deepEqual(text('dispatch_ready', p),
      { title: 'SO-0012 ready to dispatch', line: 'Customer A · 1,040 pipes locked · approved by Tariq' });
    const zh = textFor('zh');
    assert.equal(text('order_approved', p, zh).title, 'SO-0012 已由 Tariq 批准');
    assert.equal(text('order_sent_back', p, zh).title, 'SO-0012 已由 Tariq 退回');
    assert.equal(text('order_rejected', p, zh).title, 'SO-0012 已由 Tariq 拒绝');
    assert.equal(text('dispatch_ready', p, zh).line, 'Customer A · 已锁定 1,040 根 · Tariq 批准');
    for (const by of [undefined, null, '', '  ']) {
      const old = { ...p, by };
      assert.equal(text('order_approved', old).title, 'SO-0012 approved');
      assert.equal(text('order_sent_back', old).title, 'SO-0012 sent back');
      assert.equal(text('order_rejected', old).title, 'SO-0012 rejected');
      assert.equal(text('dispatch_ready', old).line, 'Customer A · 1,040 pipes locked');
    }
  });
  it('Chinese text for every kind; figures and IDs stay', () => {
    const zh = textFor('zh');
    assert.equal(text('order_submitted', { code: 'SO-0012', customer: 'A', pipes: 1240, from: 'Bilal' }, zh).line, 'SO-0012 · A · 1,240 根 · 来自 Bilal');
    for (const kind of NOTICE_KINDS) {
      const out = text(kind, { code: 'SO-1', customer: 'A', pipes: 1, locked: 1, short: 1, reason: 'r', mold: 'M', gauge: 'G', dispatch: 'D', kg: 1, left: 1, for_order: 'SO-2', from: 'B', by: 'T' }, zh);
      assert.doesNotMatch(out.title + out.line, /ntf\.|\{/, kind);
      assert.match(out.title, /[一-鿿]/, kind);
    }
  });
});

describe('Rows (FR-NTF-002, 005)', () => {
  it('an unknown kind (from a later update) is left out', () => {
    assert.equal(toNotice(row('coil_received', {})), null);
    assert.equal(notice('order_approved', null).params.constructor, Object);
  });
  it('icons and tones: red for sent back, rejected and pipes taken; amber for short orders', () => {
    assert.deepEqual(NOTICE_KINDS.filter((kind) => noticeTone(kind) === 'red'), ['order_sent_back', 'order_rejected', 'pipes_taken']);
    assert.deepEqual(NOTICE_KINDS.filter((kind) => noticeTone(kind) === 'amber'), ['short_order_new', 'short_order_filled']);
    for (const kind of NOTICE_KINDS) assert.ok(noticeIcon(kind));
  });
  it('newest first, grouped Today / Yesterday / Earlier by the phone day', () => {
    const now = new Date(2026, 11, 6, 10, 0);
    const at = (d, h) => new Date(2026, 11, d, h, 0).toISOString();
    const groups = groupNotices([notice('order_approved', {}, { id: 'a', created_at: at(4, 9) }), notice('order_approved', {}, { id: 'b', created_at: at(6, 9) }),
      notice('order_approved', {}, { id: 'c', created_at: at(5, 23) }), notice('order_approved', {}, { id: 'd', created_at: at(6, 0) })], now);
    assert.deepEqual(groups.map((g) => [g.group, g.items.map((n) => n.id)]), [['today', ['b', 'd']], ['yesterday', ['c']], ['earlier', ['a']]]);
    assert.equal(noticeTime(at(6, 9), now, english), '09:00');
    assert.equal(noticeTime(at(5, 23), now, english), '5 Dec 23:00');
    assert.equal(keepSince(now).getTime(), now.getTime() - 30 * 86_400_000);
  });
  it('the bell: none at 0, the count up to 9, then 9+ (FR-NTF-004)', () => {
    assert.deepEqual([0, 1, 9, 10, 250].map(badgeText), ['', '1', '9', '9+', '9+']);
  });
});

describe('Tap opens (FR-NTF-006)', () => {
  const to = (kind, params = {}) => { const target = noticeTarget(notice(kind, params)); return target && `${target.pathname} ${JSON.stringify(target.params)}`; };
  it('each kind opens the screen to act on', () => {
    assert.equal(to('order_submitted'), '/sales-order {"id":"o1"}');
    assert.equal(to('order_resubmitted'), '/sales-order {"id":"o1"}');
    assert.equal(to('order_approved'), '/sales-order {"id":"o1"}');
    assert.equal(to('order_sent_back'), '/order-edit {"id":"o1"}');
    assert.equal(to('order_rejected'), '/sales-order {"id":"o1"}');
    assert.equal(to('dispatch_ready'), '/dispatch-new {"orderId":"o1"}');
    assert.equal(to('short_order_new'), '/short-orders {}');
    assert.equal(to('short_order_filled', { to: 'dispatch' }), '/dispatch-new {"orderId":"o1"}');
    assert.equal(to('short_order_filled', { to: 'owner' }), '/sales-order {"id":"o1"}');
    assert.equal(to('order_dispatched'), '/sales-order {"id":"o1"}');
    assert.equal(to('pipes_taken', { to: 'owner' }), '/sales-order {"id":"o1"}');
    assert.equal(to('pipes_taken', { to: 'short_orders' }), '/short-orders {}');
    assert.equal(to('order_closed_short'), '/sales-order {"id":"o1"}');
  });
  it('without access to that screen now, the app goes Home instead', () => {
    const target = noticeTarget(notice('dispatch_ready', {}));
    const none = { can: () => false, canProcess: () => false };
    assert.equal(canOpenScreen(target.screen, none), false);
    assert.equal(canOpenScreen(target.screen, { can: (key) => key === 'dispatch.create', canProcess: () => false }), true);
    assert.equal(canOpenScreen('sales-order', { can: () => false, canProcess: (p) => p === 'approvals' }), true);
    assert.equal(canOpenScreen('notifications', none), true);
  });
});

describe('Phone notifications (FR-NTF-008 to 010; NTF-003)', () => {
  it('the kinds a person can receive follow their ticks; Admin (every key) gets all', () => {
    const keys = (...list) => (key) => list.includes(key);
    assert.deepEqual(receivableKinds(keys('approvals.decide')), ['order_submitted', 'order_resubmitted']);
    assert.deepEqual(receivableKinds(keys('dispatch.ready')), ['dispatch_ready', 'short_order_filled', 'order_closed_short']);
    assert.deepEqual(receivableKinds(keys('short_orders.list')), ['short_order_new', 'pipes_taken']);
    assert.deepEqual(receivableKinds(keys('sales_orders.dispatch_alerts')), ['order_dispatched']); // SAL-010
    assert.deepEqual(receivableKinds(keys('sales_orders.edit')),
      ['order_approved', 'order_sent_back', 'order_rejected', 'short_order_filled', 'order_dispatched', 'pipes_taken', 'order_closed_short',
        'invoice_issued']); // ACT-001 (FR-ACT-005)
    assert.deepEqual(receivableKinds(keys('accounts.to_invoice')), ['order_dispatched']); // ACT-001 (FR-ACT-002)
    assert.deepEqual(receivableKinds(() => true), [...NOTICE_KINDS]);
    assert.deepEqual(receivableKinds(() => false), []);
  });
  it('a tapped phone notification opens like a row of the list', () => {
    const tapped = pushNotice({ id: 'n1', kind: 'short_order_filled', order_id: 'o1', dispatch_id: null, to: 'dispatch' });
    assert.equal(noticeTarget(tapped).pathname, '/dispatch-new');
    assert.equal(tapped.readAt, null);
    assert.equal(pushNotice({ kind: 'order_approved' }), null);
    assert.equal(pushNotice(null), null);
  });
  it('the push function uses the app\'s text code and lines (run `npm run push:text` after changing them)', () => {
    for (const [path, content] of Object.entries(pushFiles())) {
      assert.equal(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'), content, path);
    }
  });
  it('every Settings switch has its title and line in both languages', () => {
    for (const kind of NOTICE_KINDS) {
      for (const key of [`ntfSet.kind.${kind}`, `ntfSet.kindSub.${kind}`]) {
        assert.ok(en[key], key);
        assert.ok(zh[key], key);
      }
    }
  });
});

describe('order_dispatched with release figures (SAL-010, FR-DSP-024)', () => {
  const base = { code: 'SO-0012', customer: 'Customer A', dispatch: 'DSP-0007', pipes: 140, kg: '2660.5', left: 20, ordered: 222 };
  it('released and short', () => {
    assert.deepEqual(text('order_dispatched', { ...base, released: 62, short: 20, more: false }),
      { title: 'SO-0012 dispatched · 140 of 222 · 62 released', line: 'Customer A · DSP-0007 · 20 short stay on order' });
  });
  it('short cancelled beside the short that stays (owner 13 Dec)', () => {
    assert.deepEqual(text('order_dispatched', { ...base, released: 62, short: 20, short_cancelled: 20, more: false }),
      { title: 'SO-0012 dispatched · 140 of 222 · 62 released', line: 'Customer A · DSP-0007 · 20 short stay on order · 20 short cancelled' });
    assert.equal(text('order_dispatched', { ...base, released: 10, short: 0, short_cancelled: 10, more: false }).line,
      'Customer A · DSP-0007 · 10 short cancelled');
  });
  it('more trucks coming, nothing short', () => {
    assert.deepEqual(text('order_dispatched', { ...base, released: 0, short: 0, more: true }),
      { title: 'SO-0012 dispatched · 140 of 222 · more trucks coming', line: 'Customer A · DSP-0007' });
  });
  it('nothing released', () => {
    assert.equal(text('order_dispatched', { ...base, released: 0, short: 0, more: false }).title, 'SO-0012 dispatched · 140 of 222');
  });
});
