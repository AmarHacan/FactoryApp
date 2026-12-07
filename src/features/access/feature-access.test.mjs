import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { en } from '../../i18n/en.ts';
import { zh } from '../../i18n/zh.ts';
import { textFor } from '../../i18n/text.ts';
import { canAnyView, processCount, roleSummary, tickState, toAccess } from './access-logic.ts';
import { ACCESS_CATALOG, catalogRows, isAdminFeature } from './catalog.ts';
import { SCREEN_ACCESS } from './screens.ts';

const NEW_KEYS = ['pipe_making.all_machines', 'users.list', 'roles.list', 'opening_stock.list', 'opening_stock.enter', 'slitting_planner.use'];
const PROCESS_VIEWS = catalogRows().filter((r) => r.kind === 'section' && r.isActive && !isAdminFeature(r.key)).map((r) => r.key);
const ADMIN_VIEWS = ['users.list', 'roles.list', 'opening_stock.list', 'slitting_planner.use', 'pipe_making.all_machines'];
const access = (keys) => toAccess({ is_admin: false, roles: ['CEO'], extra_keys: [], access_keys: keys, is_active: true,
  first_name: 'Tariq', last_name: 'Khan', username: 'tariq' });

describe('feature access: the catalog (ACC-001, FR-ACC-007, 008, 011)', () => {
  it('has the six new keys, each an admin feature, and Enter opening stock needs its view', () => {
    const rows = catalogRows().filter((r) => NEW_KEYS.includes(r.key));
    assert.deepEqual(rows.map((r) => r.key).sort(), [...NEW_KEYS].sort());
    assert.ok(rows.every((r) => r.isActive && isAdminFeature(r.key)));
    assert.equal(rows.find((r) => r.key === 'opening_stock.enter').needsKey, 'opening_stock.list');
    assert.equal(isAdminFeature('pipe_making.my_machines'), false);
    assert.equal(isAdminFeature('customers.list'), false);
  });
  it('the Admin features group comes last: Users, Roles, Opening stock, Slitting planner; Users and Roles have no operation', () => {
    const admin = ACCESS_CATALOG.filter((p) => p.group === 'admin');
    assert.deepEqual(admin.map((p) => p.id), ['users', 'roles', 'opening_stock', 'slitting_planner']);
    assert.deepEqual(ACCESS_CATALOG.slice(-admin.length).map((p) => p.id), admin.map((p) => p.id));
    assert.deepEqual(admin.filter((p) => p.adminOnly).map((p) => [p.id, p.operations.length]), [['users', 0], ['roles', 0]]);
  });
  it('every new line has English and Chinese text, and the Admin-only notes exist', () => {
    for (const key of [...NEW_KEYS, 'process.users', 'process.roles', 'process.opening_stock', 'process.slitting_planner',
      'group.admin', 'short.slitting_planner']) {
      assert.ok(`accessCatalog.${key}` in en && `accessCatalog.${key}` in zh, key);
    }
    for (const id of ['users', 'roles']) assert.ok(`access.adminOnly.${id}` in en && `access.adminOnly.${id}` in zh, id);
  });
});

describe('feature access: what the CEO gets (FR-ACC-008–010)', () => {
  const ceo = access([...PROCESS_VIEWS, ...ADMIN_VIEWS]);
  it('opens Users, Roles, Opening stock and the planner by key, not by Admin', () => {
    for (const process of ['users', 'roles', 'opening_stock', 'slitting_planner']) assert.equal(canAnyView(ceo, process), true, process);
    assert.equal(ceo.isAdmin, false);
    for (const process of ['users', 'roles', 'opening_stock', 'slitting_planner']) assert.equal(canAnyView(access(['washing.ready']), process), false);
  });
  it('screens use the keys (no Admin-only guard left); Add opening stock needs Enter opening stock', () => {
    assert.ok(Object.values(SCREEN_ACCESS).every((entry) => entry.kind !== 'admin'));
    assert.deepEqual(SCREEN_ACCESS.users, { kind: 'process', process: 'users' });
    assert.deepEqual(SCREEN_ACCESS['role-edit'], { kind: 'process', process: 'roles' });
    assert.deepEqual(SCREEN_ACCESS['opening-stock-add'], { kind: 'op', op: 'opening_stock.enter' });
    assert.deepEqual(SCREEN_ACCESS['slitting-planner'], { kind: 'process', process: 'slitting_planner' });
  });
  it('All machines alone does not open Pipe making (it widens My machines)', () => {
    assert.equal(canAnyView(access(['pipe_making.all_machines']), 'pipe_making'), false);
    assert.equal(canAnyView(access(['pipe_making.all_machines', 'pipe_making.my_machines']), 'pipe_making'), true);
  });
  it('Enter opening stock is greyed until Opening stock is ticked', () => {
    assert.equal(tickState('opening_stock.enter', new Set()).disabled, true);
    assert.equal(tickState('opening_stock.enter', new Set(['opening_stock.list'])).disabled, false);
    const card = ACCESS_CATALOG.find((p) => p.id === 'opening_stock');
    assert.deepEqual(processCount(card, new Set(['opening_stock.list'])), { on: 1, total: 3 });
  });
});

describe('feature access: before PROP-027 is applied', () => {
  it('Admin keeps every admin feature even when the database doesn’t list the new keys yet', () => {
    const admin = toAccess({ is_admin: true, roles: ['Admin'], extra_keys: [], access_keys: PROCESS_VIEWS, is_active: true,
      first_name: 'Ada', last_name: 'Raza', username: 'ada' });
    for (const process of ['users', 'roles', 'opening_stock', 'slitting_planner']) assert.equal(canAnyView(admin, process), true, process);
    assert.equal(admin.keys.has('opening_stock.enter'), true);
    assert.equal(admin.keys.has('pipe_making.all_machines'), true);
  });
  it('a non-admin gets only what the database gives', () => {
    assert.equal(access(['washing.ready']).keys.has('users.list'), false);
  });
});

describe('feature access: the roles list summary (FR-ACC-011)', () => {
  it('a CEO reads "Views all · Users, Roles, Opening stock, Planner"', () => {
    assert.equal(roleSummary([...PROCESS_VIEWS, ...ADMIN_VIEWS]), 'Views all · Users, Roles, Opening stock, Planner');
    assert.equal(roleSummary([...PROCESS_VIEWS, 'pipe_making.all_machines']), 'Views all', 'All machines is not named');
  });
  it('names admin features after the processes and setup, in Chinese too', () => {
    assert.equal(roleSummary(['washing.ready', 'molds.list', 'users.list']), 'Washing · Pipe making setup · Users');
    assert.equal(roleSummary(['opening_stock.list', 'opening_stock.enter']), 'Opening stock');
    assert.equal(roleSummary(['users.list', 'slitting_planner.use'], false, textFor('zh')), '用户、规划');
  });
});
