import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { errorText } from './errors.ts';
import { guardedFetch, isAnonDataRequest, isNoSessionError, NoSessionError } from './supabase-guard.ts';

const BASE = 'https://demo.supabase.co';
const ANON = 'anon-key';
const bearer = (token) => new Headers({ Authorization: `Bearer ${token}`, apikey: ANON });

describe('no data request without a signed-in user (BUG-001 B)', () => {
  it('refuses the database and storage with the anon key as the Bearer, or with none', () => {
    assert.equal(isAnonDataRequest(`${BASE}/rest/v1/rpc/price_grid`, bearer(ANON), ANON, BASE), true);
    assert.equal(isAnonDataRequest(new URL(`${BASE}/rest/v1/pipe_bundles?select=*`), bearer(ANON), ANON, BASE), true);
    assert.equal(isAnonDataRequest(`${BASE}/storage/v1/object/photos/a.jpg`, bearer(ANON), ANON, `${BASE}/`), true);
    assert.equal(isAnonDataRequest({ url: `${BASE}/rest/v1/x` }, { apikey: ANON }, ANON, BASE), true);
  });

  it('lets a user token through, and never touches auth or other hosts', () => {
    assert.equal(isAnonDataRequest(`${BASE}/rest/v1/rpc/price_grid`, bearer('user-jwt'), ANON, BASE), false);
    assert.equal(isAnonDataRequest(`${BASE}/auth/v1/token?grant_type=refresh_token`, bearer(ANON), ANON, BASE), false);
    assert.equal(isAnonDataRequest(`${BASE}/functions/v1/admin-users`, bearer(ANON), ANON, BASE), false);
    assert.equal(isAnonDataRequest('https://u.expo.dev/update', bearer(ANON), ANON, BASE), false);
  });

  it('a refused request never reaches fetch; an allowed one does', async () => {
    const calls = [];
    const fetchImpl = async (input) => { calls.push(String(input)); return new Response('[]'); };
    const guarded = guardedFetch(ANON, BASE, fetchImpl);
    await assert.rejects(guarded(`${BASE}/rest/v1/rpc/x`, { headers: bearer(ANON) }), (error) => error instanceof NoSessionError);
    await guarded(`${BASE}/rest/v1/rpc/x`, { headers: bearer('user-jwt') });
    await guarded(`${BASE}/auth/v1/token`, { headers: bearer(ANON) });
    assert.deepEqual(calls, [`${BASE}/rest/v1/rpc/x`, `${BASE}/auth/v1/token`]);
  });

  it('screens show their own connection text, never the raw error', () => {
    assert.equal(isNoSessionError(new NoSessionError()), true);
    // supabase-js turns a rejected fetch into { message: "NoSessionError: …" }.
    assert.equal(errorText({ message: `NoSessionError: ${new NoSessionError().message}`, code: '' }), '');
    assert.equal(errorText(new NoSessionError()), '');
    assert.equal(errorText({ message: 'Rate must be above 0' }), 'Rate must be above 0');
  });
});
