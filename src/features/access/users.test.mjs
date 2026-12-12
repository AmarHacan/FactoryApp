import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { catalogRows } from './catalog.ts';
import {
  addedLine, canDeleteUser, lockedFromRoles, matchesUser, nameError, passwordError, pickRoles, SIGN_IN_DOMAIN, signInEmail, signInError,
  sortUsers, userErrorPlace, usernameError, usersHeader, userSubtitle,
} from './users-logic.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const ADMIN = { id: 'a', name: 'Admin', isAdmin: true, keys: [] };
const RECEIVER = { id: 'r', name: 'Coil receiver', isAdmin: false, keys: ['receiving.available', 'receiving.receive_coil'] };
const WASHER = { id: 'w', name: 'Washer', isAdmin: false, keys: ['washing.ready', 'receiving.available'] };
const ROLES = [ADMIN, RECEIVER, WASHER];
const user = (over = {}) => ({
  id: 'u', firstName: 'Ali', lastName: 'Khan', username: 'ali', isActive: true, roleIds: [], extraKeys: [], createdAt: '', createdBy: null, ...over,
});

describe('sign in (FR-USR-010)', () => {
  it('maps a username to the internal email and keeps an email as typed', () => {
    assert.equal(signInEmail('  Ali.Hassan '), `ali.hassan@${SIGN_IN_DOMAIN}`);
    assert.equal(signInEmail(' old@example.test '), 'old@example.test');
  });

  it('uses the same domain as the admin-users function', () => {
    const fn = readFileSync(join(root, 'supabase', 'functions', 'admin-users', 'index.ts'), 'utf8');
    assert.ok(fn.includes(`const SIGN_IN_DOMAIN = '${SIGN_IN_DOMAIN}';`));
  });

  it('gives one message for a wrong username or password, and says when an account is disabled', () => {
    assert.equal(signInError({ code: 'invalid_credentials', message: 'Invalid login credentials' }), 'Wrong username or password.');
    assert.equal(signInError({ message: 'Invalid login credentials' }), 'Wrong username or password.');
    assert.equal(signInError({ code: 'user_banned', message: 'User is banned' }), 'This account is disabled. Ask your admin.');
    assert.match(signInError(null), /connection/);
  });
});

describe('user fields (FR-USR-003)', () => {
  it('checks username, names and password', () => {
    assert.equal(usernameError('ali.hassan'), null);
    assert.match(usernameError('Al'), /3–20/);
    assert.match(usernameError('ali hassan'), /3–20/);
    assert.match(usernameError('Bilal', ['x']), /3–20/);
    assert.equal(usernameError('bilal', ['Bilal']), '“bilal” is already used. Try another username.');
    assert.equal(nameError(' ', 'first'), 'Enter a first name.');
    assert.equal(nameError('', 'last'), 'Enter a last name.');
    assert.equal(nameError('x'.repeat(41), 'first'), 'Use at most 40 characters.');
    assert.equal(passwordError('1234567'), 'Use at least 8 characters.');
    assert.equal(passwordError('12345678'), null);
  });

  it('places refusals under their field', () => {
    assert.equal(userErrorPlace('“bilal” is already used. Try another username.', 'B'), 'username');
    assert.equal(userErrorPlace('Use at least 8 characters.', 'B'), 'password');
    assert.equal(userErrorPlace('Enter a last name.', 'B'), 'last');
    assert.equal(userErrorPlace('Use at most 40 characters.', 'x'.repeat(41)), 'first');
    assert.equal(userErrorPlace('Use at most 40 characters.', 'B'), 'last');
    assert.equal(userErrorPlace('Give a role or tick at least one view.', 'B'), 'access');
    assert.equal(userErrorPlace('There must be at least one admin.', 'B'), 'access');
    assert.equal(userErrorPlace("You can't remove your own Admin role.", 'B'), 'access');
    assert.equal(userErrorPlace('Only an admin can do this.', 'B'), 'form');
  });
});

describe('users list (FR-USR-002)', () => {
  it('sorts by first name with disabled users last, and searches name or username', () => {
    const list = sortUsers([user({ firstName: 'zara' }), user({ firstName: 'Bilal', isActive: false }), user({ firstName: 'ahmed' })]);
    assert.deepEqual(list.map((u) => u.firstName), ['ahmed', 'zara', 'Bilal']);
    assert.ok(matchesUser(user(), 'li kh'));
    assert.ok(matchesUser(user({ username: 'ali.k' }), 'ALI.K'));
    assert.ok(!matchesUser(user(), 'sana'));
  });

  it('writes the second line from roles and extra access', () => {
    assert.equal(userSubtitle(user({ roleIds: ['w', 'r'] }), ROLES), 'ali · Coil receiver, Washer');
    assert.equal(userSubtitle(user({ roleIds: ['r'], extraKeys: ['washing.ready'] }), ROLES), 'ali · Coil receiver + extra');
    assert.equal(userSubtitle(user({ extraKeys: ['washing.ready'] }), ROLES), 'ali · Extra access only');
    assert.equal(userSubtitle(user(), ROLES), 'ali · No access');
    assert.equal(userSubtitle(user({ isActive: false, roleIds: ['r'] }), ROLES), 'ali · Disabled');
    assert.equal(usersHeader([user(), user(), user({ isActive: false })]), '2 active · 1 disabled');
  });
});

describe('roles on the user screen (FR-USR-005)', () => {
  it('locks every key a picked role gives, named after the first role A–Z', () => {
    const locked = lockedFromRoles(['w', 'r'], ROLES);
    assert.deepEqual(locked.find((item) => item.key === 'receiving.available'), { key: 'receiving.available', roleName: 'Coil receiver' });
    assert.deepEqual(locked.find((item) => item.key === 'washing.ready'), { key: 'washing.ready', roleName: 'Washer' });
    assert.equal(locked.length, 3);
    assert.deepEqual(lockedFromRoles([], ROLES), []);
  });

  it('gives Admin every active key', () => {
    const active = catalogRows().filter((row) => row.isActive).length;
    assert.equal(lockedFromRoles(['a'], ROLES).length, active);
  });

  it('keeps Admin alone: picking it drops other roles and extra; picking another role drops Admin', () => {
    assert.deepEqual(pickRoles(['r'], ['a'], ROLES), { roleIds: ['a'], clearsExtra: true });
    assert.deepEqual(pickRoles(['a'], ['r'], ROLES), { roleIds: ['r'], clearsExtra: false });
    assert.deepEqual(pickRoles(['r'], ['w', 'r'], ROLES), { roleIds: ['r', 'w'], clearsExtra: false });
  });

  it('writes the added line', () => {
    assert.match(addedLine('2026-11-28T10:00:00+05:00', 'Ahmed Raza'), /^Added \d+ Nov by Ahmed Raza$/);
    assert.match(addedLine('2026-11-28T10:00:00+05:00', null), /^Added \d+ Nov$/);
    assert.equal(addedLine('nope', null), '');
  });
});

describe('Delete user bin (USR-009, FR-USR-020)', () => {
  const roles = [ADMIN, { id: 'w', name: 'Washing', isAdmin: false, keys: [] }];
  const me = { id: 'me', isActive: true, roleIds: ['a'] };
  const other = { id: 'o', isActive: true, roleIds: ['a'] };
  const worker = { id: 'k', isActive: true, roleIds: ['w'] };
  const off = { id: 'x', isActive: false, roleIds: ['a'] };
  it('is hidden on yourself and before you are known', () => {
    assert.equal(canDeleteUser(me, 'me', [me, other, worker], roles), false);
    assert.equal(canDeleteUser(worker, null, [me, worker], roles), false);
  });
  it('shows on a worker, a disabled admin, and an admin while another active admin remains', () => {
    assert.equal(canDeleteUser(worker, 'me', [me, worker], roles), true);
    assert.equal(canDeleteUser(off, 'me', [me, off], roles), true);
    assert.equal(canDeleteUser(other, 'me', [me, other], roles), true);
  });
  it('is hidden on the last active admin', () => {
    assert.equal(canDeleteUser(other, 'me', [{ ...me, roleIds: ['w'] }, other, off], roles), false);
  });
});
