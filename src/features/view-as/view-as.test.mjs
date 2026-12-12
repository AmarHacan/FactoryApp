import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { errorText } from '../../lib/errors.ts';
import { guardedFetch } from '../../lib/supabase-guard.ts';
import { textFor } from '../../i18n/text.ts';
import { screenLabel, toActivity } from '../presence/presence-logic.ts';
import { stableWriters, writeFunctions } from './migration-functions.mjs';
import {
  isExpired, isViewAsError, isWriteRequest, msLeft, toViewSession, viewAccess, viewName, ViewAsReadOnlyError,
} from './view-as-logic.ts';
import { viewAsStore } from './view-as-store.ts';
import { VIEW_AS_ALLOWED, VIEW_AS_WRITE_RPCS } from './write-rpcs.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BASE = 'https://project.supabase.co';
const ANON = 'anon-key';
const row = {
  is_admin: false, roles: ['Machine Operator'], extra_keys: [], access_keys: ['pipe_making.my_machines', 'not.a.key'], is_active: true,
  first_name: 'Worker', last_name: 'A', username: 'worker.a', expires_at: '2026-12-13T05:42:00Z',
};
const view = toViewSession('u2', row);
const own = { mode: 'roles', isAdmin: true, isActive: true, roles: ['Admin'], keys: new Set(['users.list']), firstName: 'Admin', lastName: 'B',
  username: 'admin.b', language: 'zh' };

describe('the view session (FR-USR-030, 032; V8)', () => {
  it('reads start_view_as and keeps only known keys', () => {
    assert.equal(view?.userId, 'u2');
    assert.equal(viewName(view), 'Worker A');
    assert.deepEqual([...view.access.keys], ['pipe_making.my_machines']);
    assert.equal(toViewSession('u2', { ...row, expires_at: null }), null);
  });
  it('uses the viewed user’s access with the Admin’s own name and language', () => {
    const access = viewAccess(own, view);
    assert.equal(access.isAdmin, false);
    assert.equal(access.keys.has('users.list'), false);
    assert.equal(access.keys.has('pipe_making.my_machines'), true);
    assert.deepEqual([access.firstName, access.language], ['Admin', 'zh']);
  });
  it('ends at the expiry', () => {
    assert.equal(isExpired(view, new Date('2026-12-13T05:41:59Z')), false);
    assert.equal(isExpired(view, new Date('2026-12-13T05:42:00Z')), true);
    assert.equal(msLeft(view, new Date('2026-12-13T05:41:00Z')), 60000);
    assert.equal(msLeft(view, new Date('2026-12-13T06:00:00Z')), 0);
  });
});

describe('the read-only guard (FR-USR-031, 032)', () => {
  it('stops every write and lets reads through', () => {
    const w = (path, method = 'POST') => isWriteRequest(`${BASE}${path}`, method, BASE);
    assert.equal(w('/rest/v1/rpc/save_customer'), true);
    assert.equal(w('/rest/v1/rpc/mark_notifications_read'), true);
    assert.equal(w('/rest/v1/rpc/my_pipe_access'), false);
    assert.equal(w('/rest/v1/rpc/save_presence'), false);
    assert.equal(w('/rest/v1/rpc/end_view_as'), false);
    assert.equal(w('/rest/v1/receiving_drafts?select=id', 'GET'), false);
    assert.equal(w('/rest/v1/receiving_drafts'), true);
    assert.equal(w('/rest/v1/app_users?id=eq.1', 'PATCH'), true);
    assert.equal(w('/rest/v1/app_users?id=eq.1', 'DELETE'), true);
    assert.equal(w('/storage/v1/object/dispatch-photos/a/front-b.jpg'), true);
    assert.equal(w('/storage/v1/object/dispatch-photos/a/front-b.jpg', 'DELETE'), true);
    assert.equal(w('/storage/v1/object/sign/dispatch-photos/a/front-b.jpg'), false);
    assert.equal(w('/storage/v1/object/list/dispatch-photos'), false);
    assert.equal(w('/functions/v1/admin-users'), true);
    assert.equal(w('/auth/v1/token?grant_type=refresh_token'), false);
    assert.equal(isWriteRequest('https://other.example/rest/v1/x', 'POST', BASE), false);
    assert.equal(isWriteRequest(new Request(`${BASE}/rest/v1/rpc/save_order`, { method: 'POST' }), undefined, BASE), true);
  });
  it('the fetch refuses before sending', async () => {
    let sent = 0;
    const fetchImpl = async () => { sent += 1; return new Response('{}'); };
    const guarded = guardedFetch(ANON, BASE, fetchImpl, (input, init) =>
      (isWriteRequest(input, init?.method, BASE) ? new ViewAsReadOnlyError('Read only.') : null));
    const headers = { Authorization: 'Bearer user-token' };
    await assert.rejects(guarded(`${BASE}/rest/v1/rpc/save_order`, { method: 'POST', headers }), (error) => isViewAsError(error));
    await guarded(`${BASE}/rest/v1/rpc/my_pipe_access`, { method: 'POST', headers });
    assert.equal(sent, 1);
  });
  it('a refused save says read only, from the app or the database', () => {
    viewAsStore.set(view, 'Read only. You are viewing as Worker, so nothing is saved.');
    assert.equal(errorText({ message: 'ViewAsReadOnlyError: x', code: '' }), 'Read only. You are viewing as Worker, so nothing is saved.');
    assert.equal(errorText({ message: 'Read only while viewing as another user.', code: 'VIW01' }),
      'Read only. You are viewing as Worker, so nothing is saved.');
    viewAsStore.set(null);
    assert.equal(errorText({ message: 'Read only while viewing as another user.', code: 'VIW01' }), 'Read only while viewing as another user.');
    assert.equal(errorText({ message: 'Other', code: '22023' }), 'Other');
  });
  it('the write list matches the database (a new writing function must be added)', () => {
    assert.deepEqual(stableWriters(root), []);
    const expected = writeFunctions(root).filter((name) => !VIEW_AS_ALLOWED.has(name));
    assert.deepEqual([...VIEW_AS_WRITE_RPCS].sort(), expected);
  });
});

describe('presence and the Activity card (FR-USR-027, 031)', () => {
  it('the Admin’s heartbeat while viewing reads "Viewing as"', () => {
    assert.equal(screenLabel('view-as › worker.a › pipe-machine › M2'), 'Viewing as worker.a › Pipe making › M2');
    assert.equal(screenLabel('view-as › worker.a'), 'Viewing as worker.a');
    assert.equal(screenLabel('view-as › worker.a › dashboard', textFor('zh')), '正在以 worker.a 的身份查看 › 首页');
  });
  it('the card reads the last view', () => {
    assert.deepEqual(toActivity({ status: 'none', last_viewed: { admin: 'Admin B', at: '2026-12-13T05:12:00Z' } })?.lastViewed,
      { admin: 'Admin B', at: '2026-12-13T05:12:00Z' });
    assert.equal(toActivity({ status: 'none' })?.lastViewed, null);
  });
});
