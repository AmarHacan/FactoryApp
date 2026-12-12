/**
 * BUG-001: a data request never goes out without a signed-in user. supabase-js sends the anon key as the Bearer when
 * auth.getSession() has no session — signed out, or a token refresh that just failed (for example the phone woke with
 * no network) — and every table refuses the anon role (42501). Such a request to the database (/rest/v1) or file
 * storage (/storage/v1) is refused here instead, before it leaves the phone. Auth requests (/auth/v1) pass untouched,
 * so signing in, the invite callback and token refresh still work. Pure: no React Native imports (unit-tested in
 * supabase-guard.test.mjs).
 */

export const NO_SESSION_ERROR = 'NoSessionError';

/** Thrown for a refused request; the screen shows its usual "couldn't load" / "couldn't save" state. */
export class NoSessionError extends Error {
  constructor() {
    super('Not signed in; the request was not sent.');
    this.name = NO_SESSION_ERROR;
  }
}

const GUARDED_PATHS = ['/rest/v1/', '/storage/v1/'];

const requestUrl = (input: unknown): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : String((input as { url?: unknown } | null)?.url ?? '');

/** True for a database or storage request of this project that carries the anon key, not a user's token. */
export function isAnonDataRequest(input: unknown, headers: HeadersInit | undefined, anonKey: string, baseUrl: string): boolean {
  const base = baseUrl.replace(/\/+$/, '');
  const url = requestUrl(input);
  if (!GUARDED_PATHS.some((path) => url.startsWith(`${base}${path}`))) return false;
  const authorization = new Headers(headers).get('Authorization');
  return authorization === null || authorization.trim() === `Bearer ${anonKey}`;
}

/**
 * The fetch for createClient's `global.fetch`: only Supabase's own requests go through it. `refuse` (USR-011, View as)
 * may stop a request before it leaves the phone by returning the error to fail it with.
 */
export function guardedFetch(anonKey: string, baseUrl: string, fetchImpl: typeof fetch = fetch,
  refuse: (input: unknown, init: { method?: string } | undefined) => Error | null = () => null): typeof fetch {
  return (input, init) => {
    if (isAnonDataRequest(input, init?.headers, anonKey, baseUrl)) return Promise.reject(new NoSessionError());
    const refused = refuse(input, init);
    return refused ? Promise.reject(refused) : fetchImpl(input, init);
  };
}

/** A refused request, as an Error or as the error object supabase-js returns ("NoSessionError: …"). */
export const isNoSessionError = (error: unknown) => {
  const value = error as { name?: unknown; message?: unknown } | null;
  return value?.name === NO_SESSION_ERROR || String(value?.message ?? '').startsWith(`${NO_SESSION_ERROR}:`);
};
