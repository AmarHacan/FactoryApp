import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { textFor } from '../../i18n/text.ts';
import {
  factoryClock, filterCounts, lastSavedRoute, lastSavedText, matchesFilter, platformSignal, platformText, routeKey, screenLabel,
  screenSignal, seenText, settingsLine, sortByPresence, statusOf, statusText, toActivity, toPresenceMap,
} from './presence-logic.ts';

// Times are UTC; Karachi is UTC+5. Every fixture stays before 19:00 UTC so the factory day is the same in CI (P-35).
const NOW = new Date('2026-12-13T05:12:00Z'); // 10:12 in the factory
const map = toPresenceMap([
  { user_id: 'a', status: 'active', last_seen_at: '2026-12-13T05:10:00Z', disabled_at: null },
  { user_id: 'b', status: 'away', last_seen_at: '2026-12-13T04:42:00Z', disabled_at: null },
  { user_id: 'c', status: 'none', last_seen_at: '2026-12-12T12:05:00Z', disabled_at: null },
  { user_id: 'e', status: 'active', last_seen_at: '2026-12-13T05:11:00Z', disabled_at: '2026-12-02T06:00:00Z' },
  { user_id: null, status: 'active' },
]);
const users = [
  { id: 'd', firstName: 'Usman', isActive: true },
  { id: 'e', firstName: 'Ahmed', isActive: false },
  { id: 'c', firstName: 'Kamran', isActive: true },
  { id: 'b', firstName: 'Bilal', isActive: true },
  { id: 'a', firstName: 'Waqar', isActive: true },
  { id: 'f', firstName: 'Imran', isActive: true },
];

describe('presence marks and lines (FR-USR-025, 026)', () => {
  it('reads user_presence rows and skips bad ones', () => {
    assert.equal(map.size, 4);
    assert.equal(toPresenceMap(null).size, 0);
  });
  it('a disabled user is none, whatever an old row says', () => {
    assert.equal(statusOf(users[1], map), 'none');
    assert.equal(statusOf(users[0], map), 'none');
  });
  it('sorts active, away, the rest by first name, disabled last', () => {
    assert.deepEqual(sortByPresence(users, map).map((user) => user.firstName), ['Waqar', 'Bilal', 'Imran', 'Kamran', 'Usman', 'Ahmed']);
  });
  it('counts and filters All · Active · Away · No login', () => {
    assert.deepEqual(filterCounts(users, map), { all: 6, active: 1, away: 1, none: 4 });
    assert.deepEqual(users.filter((user) => matchesFilter(user, map, 'none')).map((user) => user.id), ['d', 'e', 'c', 'f']);
    assert.equal(users.filter((user) => matchesFilter(user, map, 'all')).length, 6);
  });
  it('writes the status part of each line', () => {
    assert.equal(statusText(true, map.get('a'), NOW), 'Online');
    assert.equal(statusText(true, map.get('b'), NOW), 'Last active 09:42');
    assert.equal(statusText(true, map.get('c'), NOW), 'Yesterday 17:05');
    assert.equal(statusText(true, undefined, NOW), 'Never signed in');
    assert.equal(statusText(false, map.get('e'), NOW), 'Disabled 2 Dec');
    assert.equal(statusText(false, undefined, NOW), 'Disabled');
  });
  it('older days show the date, in the reader\'s language', () => {
    assert.equal(seenText('2026-12-10T06:00:00Z', NOW), '10 Dec');
    assert.equal(seenText('2026-12-10T06:00:00Z', NOW, textFor('zh')), '12月10日');
    assert.equal(seenText('2026-12-12T12:05:00Z', NOW, textFor('zh')), '昨天 17:05');
  });
  it('reads the clock in factory time', () => {
    assert.equal(factoryClock('2026-12-13T04:42:00Z'), '09:42');
  });
  it('the Settings row counts online, active and disabled', () => {
    assert.equal(settingsLine(users, map), '1 online · 5 active · 1 disabled');
  });
});

describe('the heartbeat (FR-USR-024)', () => {
  it('sends the route key and a record name, never more than 80 characters', () => {
    assert.equal(routeKey('/pipe-machine'), 'pipe-machine');
    assert.equal(routeKey('/'), 'dashboard');
    assert.equal(screenSignal('/pipe-machine', ' M2 '), 'pipe-machine › M2');
    assert.equal(screenSignal('/washing', null), 'washing');
    assert.equal(screenSignal('/pipe-machine', 'x'.repeat(100)).length, 80);
  });
  it('sends only a known platform', () => {
    assert.equal(platformSignal('android'), 'android');
    assert.equal(platformSignal('windows'), null);
  });
  it('shows a stored screen as its process, in the reader\'s language', () => {
    assert.equal(screenLabel('pipe-machine › M2'), 'Pipe making › M2');
    assert.equal(screenLabel('washing-coil'), 'Washing');
    assert.equal(screenLabel('dashboard'), 'Home');
    assert.equal(screenLabel('settings'), 'Settings');
    assert.equal(screenLabel('sales-order'), 'Sales orders');
    assert.equal(screenLabel('gone-screen'), 'gone-screen');
    assert.equal(screenLabel(null), null);
  });
});

describe('the Activity card (FR-USR-027)', () => {
  const card = toActivity({
    status: 'active', screen: 'pipe-machine › M2', last_seen_at: '2026-12-13T05:12:00Z', platform: 'android',
    last_sign_in_at: '2026-12-13T02:58:00Z', disabled_at: null,
    last_saved: { card: 'pipe_making', code: 'B-1213-04', record_id: 'r1', at: '2026-12-13T05:05:00Z' },
  });
  it('reads the card and its last saved record', () => {
    assert.equal(card?.status, 'active');
    assert.equal(card && lastSavedText(card.lastSaved, NOW), 'Bundle B-1213-04 · 10:05');
    assert.deepEqual(lastSavedRoute(card?.lastSaved ?? null), { pathname: '/pipe-bundle', params: { id: 'r1' } });
    assert.equal(platformText(card?.platform ?? null), 'Android');
  });
  it('a receiving, order or dispatch record opens its own screen', () => {
    assert.equal(lastSavedRoute({ card: 'receiving', code: 'C1', recordId: 'd1', at: '' })?.pathname, '/receiving-coil');
    assert.equal(lastSavedRoute({ card: 'sales', code: 'SO-0001', recordId: 's1', at: '' })?.pathname, '/sales-order');
    assert.equal(lastSavedRoute({ card: 'dispatch', code: 'DSP-0001', recordId: null, at: '' }), null);
  });
  it('nothing saved, an unknown card, or no answer', () => {
    assert.equal(toActivity({ status: 'none', last_saved: null })?.lastSaved, null);
    assert.equal(toActivity({ status: 'x', last_saved: { card: 'unknown', code: 'A', at: '2026-12-13T05:05:00Z' } })?.lastSaved, null);
    assert.equal(toActivity({ status: 'x' })?.status, 'none');
    assert.equal(toActivity(null), null);
  });
});
