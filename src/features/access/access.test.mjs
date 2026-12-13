import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  allowedTab, canAnyView, isMissingFunction, keysToSave, LEGACY_ACCESS, processCount, roleNameError, roleSummary, tickState,
  toAccess, toggleKey,
} from './access-logic.ts';
import { ACCESS_CATALOG, ALL_KEYS, catalogRows, isAdminFeature, processOf } from './catalog.ts';
import { catalogSnapshotSql } from './catalog-sql.ts';
import { guardMarkup, SCREEN_ACCESS } from './screens.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const norm = (text) => text.replace(/\r\n/g, '\n').trimEnd();
const row = (over = {}) => ({
  is_admin: false, roles: [], extra_keys: [], access_keys: [], is_active: true, first_name: 'Ali', last_name: 'Khan', username: 'ali', ...over,
});
// Process views ("Views all"); admin features (ACC-001) are named on their own.
const VIEWS = catalogRows().filter((r) => r.kind === 'section' && r.isActive && !isAdminFeature(r.key)).map((r) => r.key);

describe('access registry', () => {
  it('equals the committed database snapshot (run npm run access:sql after changing catalog.ts)', () => {
    const committed = readFileSync(join(root, 'supabase', 'tests', 'access_catalog.expected.sql'), 'utf8');
    assert.equal(norm(catalogSnapshotSql()), norm(committed));
  });

  it('has unique keys named <process>.<item>, and every operation needs a view of its own process', () => {
    const rows = catalogRows();
    assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
    for (const r of rows) {
      // The key's prefix is where it was born; USR-008 moved operators.* into Manage machines, so membership decides.
      assert.match(r.key, /^[a-z_]+\.[a-z_]+$/);
      assert.equal(processOf(r.key).id, r.process, r.key);
      if (r.kind === 'operation') {
        const needs = rows.find((other) => other.key === r.needsKey);
        assert.ok(needs && needs.kind === 'section' && needs.process === r.process, r.key);
      } else assert.equal(r.needsKey, null);
    }
  });
});

describe('screen inventory (FR-USR-017)', () => {
  const dir = join(root, 'app', '(app)');
  const files = readdirSync(dir).filter((name) => name.endsWith('.tsx') && !name.startsWith('_')).map((name) => name.slice(0, -4));

  it('lists every signed-in screen, and nothing else', () => {
    assert.deepEqual([...files].sort(), Object.keys(SCREEN_ACCESS).sort());
  });

  it('each screen wraps itself in its listed guard', () => {
    for (const name of files) {
      const markup = guardMarkup(SCREEN_ACCESS[name]);
      if (markup) assert.ok(readFileSync(join(dir, `${name}.tsx`), 'utf8').includes(markup), `${name}.tsx needs ${markup}`);
    }
  });
});

describe('toAccess', () => {
  it('unions role and extra keys as the database returns them, and drops unknown keys', () => {
    const access = toAccess(row({ roles: ['Washer'], access_keys: ['washing.ready', 'washing.start', 'old.key'] }));
    assert.equal(access.mode, 'roles');
    assert.deepEqual([...access.keys].sort(), ['washing.ready', 'washing.start']);
    assert.equal(canAnyView(access, 'washing'), true);
    assert.equal(canAnyView(access, 'receiving'), false);
  });

  it('a disabled user has no keys and is not admin', () => {
    const access = toAccess(row({ is_admin: true, is_active: false, access_keys: ALL_KEYS }));
    assert.equal(access.isActive, false);
    assert.equal(access.isAdmin, false);
    assert.equal(access.keys.size, 0);
  });

  it('no app_users row means signed in with no access', () => {
    const access = toAccess(null);
    assert.equal(access.mode, 'roles');
    assert.equal(access.isActive, true);
    assert.equal(access.keys.size, 0);
  });

  it('legacy mode (PROP-015 not applied) keeps every key but no admin screens', () => {
    assert.equal(LEGACY_ACCESS.mode, 'legacy');
    assert.equal(LEGACY_ACCESS.isAdmin, false);
    assert.deepEqual([...LEGACY_ACCESS.keys], ALL_KEYS.filter((key) => !isAdminFeature(key)));
    assert.equal(LEGACY_ACCESS.keys.has('users.list'), false, 'no admin features (ACC-001)');
    assert.equal(isMissingFunction({ code: 'PGRST202' }), true);
    assert.equal(isMissingFunction({ code: '42883' }), true);
    assert.equal(isMissingFunction({ code: '42501' }), false);
    assert.equal(isMissingFunction(null), false);
  });
});

describe('tabs (FR-USR-017 d)', () => {
  const items = [{ key: 'ready', accessKey: 'washing.ready' }, { key: 'in_washing', accessKey: 'washing.in_washing' }];
  it('keeps the picked tab when allowed, else falls back to the first allowed one', () => {
    assert.equal(allowedTab(items, 'in_washing', new Set(['washing.ready', 'washing.in_washing'])), 'in_washing');
    assert.equal(allowedTab(items, 'ready', new Set(['washing.in_washing'])), 'in_washing');
    assert.equal(allowedTab(items, 'ready', new Set()), null);
  });
});

describe('access picker (FR-ACC-002, FR-USR-005)', () => {
  it('an operation is greyed until its view is on', () => {
    assert.deepEqual(tickState('washing.start', new Set()), { checked: false, disabled: true, lockedBy: null });
    assert.deepEqual(tickState('washing.start', new Set(['washing.ready', 'washing.start'])), { checked: true, disabled: false, lockedBy: null });
  });

  it('a key a role gives is ticked, locked and labelled; it also unlocks the operations that need it', () => {
    const locked = [{ key: 'washing.ready', roleName: 'Washer' }];
    assert.deepEqual(tickState('washing.ready', new Set(), locked), { checked: true, disabled: true, lockedBy: 'Washer' });
    assert.equal(tickState('washing.start', new Set(), locked).disabled, false);
  });

  it('unticking a view unticks its operations', () => {
    const next = toggleKey(new Set(['washing.ready', 'washing.start', 'washing.in_washing']), 'washing.ready');
    assert.deepEqual([...next].sort(), ['washing.in_washing']);
    assert.deepEqual([...toggleKey(new Set(), 'receiving.history')], ['receiving.history']);
  });

  it('saves only keys that make sense and are not already given by a role', () => {
    const value = new Set(['washing.start', 'receiving.available', 'receiving.receive_coil']);
    assert.deepEqual(keysToSave(value), ['receiving.available', 'receiving.receive_coil']);
    const locked = [{ key: 'washing.ready', roleName: 'Washer' }];
    assert.deepEqual(keysToSave(new Set(['washing.ready', 'washing.start']), locked), ['washing.start']);
  });

  it('counts ticks per process card', () => {
    const washing = ACCESS_CATALOG.find((p) => p.id === 'washing');
    assert.deepEqual(processCount(washing, new Set(['washing.ready', 'washing.start'])), { on: 2, total: 7 });
  });
});

describe('roles list (FR-ACC-001)', () => {
  it('summarises a role in one line', () => {
    assert.equal(roleSummary([], true), 'Everything');
    assert.equal(roleSummary([]), 'No access');
    const name = (id) => ACCESS_CATALOG.find((p) => p.id === id).name;
    assert.equal(roleSummary(['receiving.available', 'receiving.receive_coil', 'washing.ready']), `${name('receiving')} · ${name('washing')}`);
    assert.equal(roleSummary(['machines.list', 'molds.list']), 'Pipe making setup');
    assert.equal(roleSummary([...VIEWS]), 'Views all');
    assert.equal(roleSummary([...VIEWS, 'machines.edit']), 'Views all · Pipe making setup');
  });

  it('checks the role name', () => {
    assert.equal(roleNameError('  ', []), 'Enter a role name.');
    assert.equal(roleNameError('x'.repeat(31), []), 'Use at most 30 characters.');
    assert.equal(roleNameError(' washer ', ['Washer']), '“washer” is already a role.');
    assert.equal(roleNameError('Washer', ['Receiver']), null);
  });
});

describe('Sales access entries (docs/41 FR-SAL-008, SAL-001, SAL-002)', () => {
  it('come after the processes: Sales (Sales orders, Approvals, Customers, Prices), then Short orders', () => {
    const grouped = ACCESS_CATALOG.filter((p) => p.group);
    assert.deepEqual(ACCESS_CATALOG.slice(-grouped.length).map((p) => p.id), grouped.map((p) => p.id), 'grouped cards are last');
    assert.deepEqual(grouped.filter((p) => p.group === 'sales').map((p) => p.id), ['sales_orders', 'approvals', 'customers', 'prices']);
    assert.deepEqual(grouped.filter((p) => p.group === 'short_orders').map((p) => p.id), ['short_orders']);
    // ANL-001 (docs/42 FR-ANL-001, 015): Analytics after the Sales groups, before Admin features.
    // ACT-001 (accounts-frd FR-ACT-001): Accounts after Dispatch, before Analytics.
    assert.deepEqual([...new Set(grouped.map((p) => p.group))], ['sales', 'short_orders', 'dispatch', 'accounts', 'analytics', 'admin']);
    assert.deepEqual(catalogRows().filter((r) => r.process === 'accounts').map((r) => [r.key, r.kind, r.needsKey]), [
      ['accounts.to_invoice', 'section', null], ['accounts.invoices', 'section', null],
      ['accounts.issue', 'operation', 'accounts.to_invoice'], ['accounts.void', 'operation', 'accounts.invoices'],
    ]);
    assert.deepEqual(catalogRows().filter((r) => r.process === 'analytics').map((r) => [r.key, r.kind, r.needsKey]), [
      ['analytics.view', 'section', null], ['analytics.export', 'operation', 'analytics.view'],
    ]);
    assert.deepEqual(catalogRows().filter((r) => ['sales_orders', 'approvals', 'short_orders'].includes(r.process)).map((r) => [r.key, r.needsKey]), [
      ['sales_orders.list', null], ['sales_orders.edit', 'sales_orders.list'], ['sales_orders.submit', 'sales_orders.list'],
      ['sales_orders.dispatch_alerts', 'sales_orders.list'], // SAL-010 (FR-DSP-020)
      ['sales_orders.delete', 'sales_orders.list'], ['approvals.pending', null], ['approvals.approved', null], ['approvals.decide', 'approvals.pending'], ['short_orders.list', null],
    ]);
    assert.deepEqual(catalogRows().filter((r) => r.process === 'customers' || r.process === 'prices').map((r) => [r.key, r.needsKey]), [
      ['customers.list', null], ['customers.edit', 'customers.list'], ['customers.delete', 'customers.list'], ['prices.list', null],
      ['prices.edit', 'prices.list'],
    ]);
  });
});

describe('Manage machines process (USR-008)', () => {
  const machines = ACCESS_CATALOG.find((p) => p.id === 'machines');
  it('is one process after Gauges, with Assign operators on the Machines list view', () => {
    assert.equal(machines.name, 'Manage machines');
    // The grouped cards (Sales, docs/41) follow the processes.
    assert.deepEqual(ACCESS_CATALOG.filter((p) => !p.group).slice(-3).map((p) => p.id), ['molds', 'gauges', 'machines']);
    assert.ok(!ACCESS_CATALOG.some((p) => p.id === 'operators'));
    assert.deepEqual(machines.operations.map((op) => [op.key, op.needs]), [
      ['machines.edit', 'machines.list'], ['machines.set_mold_gauge', 'machines.list'], ['operators.assign', 'machines.list'],
      ['machines.delete', 'machines.list'],
    ]);
  });
  it('drops the view operators.list (the generated migration makes it inactive in the database)', () => {
    assert.ok(!catalogRows().some((r) => r.key === 'operators.list'));
    assert.ok(!ALL_KEYS.includes('operators.list'));
  });
  it('finds a key\'s process by membership, not by its prefix', () => {
    assert.equal(processOf('operators.assign').id, 'machines');
    assert.equal(processOf('molds.edit').id, 'molds');
    assert.throws(() => processOf('old.key'), /Unknown access key old\.key/);
  });
  it('counts its five keys (Delete, FR-DEL-001) and opens only with Machines list', () => {
    assert.deepEqual(processCount(machines, new Set(['machines.list', 'operators.list'])), { on: 1, total: 5 });
    const stale = toAccess(row({ access_keys: ['operators.list'] }));
    assert.equal(stale.keys.has('operators.list'), false);
    assert.equal(canAnyView(stale, 'machines'), false);
    assert.equal(canAnyView(toAccess(row({ access_keys: ['machines.list'] })), 'machines'), true);
  });
});
