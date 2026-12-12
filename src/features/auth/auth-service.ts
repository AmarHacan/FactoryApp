import type { AuthChangeEvent, AuthError, Session } from '@supabase/supabase-js';
import type { QueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { signInEmail } from '@/src/features/access/users-logic';
import { supabase } from '@/src/lib/supabase';
import { refetchesFailed } from './auth-rules';
import { endViewQuietly } from '@/src/features/view-as/repository';

/**
 * The app's one auth module (BUG-001): the only file that calls supabase.auth.* (auth-architecture.test.mjs checks
 * it). Sign in, sign out, the invite / reset link, the session and its changes, and keeping the token fresh. User
 * provisioning (save_app_user, the admin-users function) stays in src/features/access/repository.ts.
 */

/** Sign in with a username (or an email, for accounts made before users existed). */
export async function signIn(username: string, password: string): Promise<{ error: AuthError | null }> {
  const { error } = await supabase.auth.signInWithPassword({ email: signInEmail(username), password });
  return { error };
}

export async function signOut(): Promise<{ error: AuthError | null }> {
  // USR-011 (FR-USR-033): signing out ends a View as session first (a few seconds at most; the server's 30 minutes
  // end it anyway).
  await endViewQuietly();
  const { error } = await supabase.auth.signOut();
  return { error };
}

/** What an invite, sign-up, reset or magic link carries. */
export interface CallbackParams {
  code: string | null;
  tokenHash: string | null;
  type: string | null;
  accessToken: string | null;
  refreshToken: string | null;
}

const OTP_TYPES = ['invite', 'signup', 'recovery', 'email'] as const;
type OtpType = (typeof OTP_TYPES)[number];

/** Signs in from a link. Throws the server's error; returns false when the link has none of the expected parts. */
export async function completeCallback(params: CallbackParams): Promise<boolean> {
  const { code, tokenHash, type, accessToken, refreshToken } = params;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return true;
  }
  if (tokenHash && OTP_TYPES.includes(type as OtpType)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as OtpType });
    if (error) throw error;
    return true;
  }
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error) throw error;
    return true;
  }
  return false;
}

export async function getSession(): Promise<{ session: Session | null; error: AuthError | null }> {
  const { data, error } = await supabase.auth.getSession();
  return { session: error ? null : data.session, error };
}

/** Session changes; returns the unsubscribe. */
export function onChange(callback: (event: AuthChangeEvent, session: Session | null) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}

/**
 * Keeps the token fresh (BUG-001 A): React Native can't tell the library when the app is in front, so the refresh
 * ticker runs only while the app is active, as the library asks; on coming back it refreshes before queries need it.
 * Returns the cleanup.
 */
export function keepSessionFresh(): () => void {
  const apply = (state: string) => { void (state === 'active' ? supabase.auth.startAutoRefresh() : supabase.auth.stopAutoRefresh()); };
  apply(AppState.currentState);
  const subscription = AppState.addEventListener('change', apply);
  return () => { subscription.remove(); void supabase.auth.stopAutoRefresh(); };
}

/**
 * BUG-001 C: once the token works again, the queries that failed meanwhile load again by themselves. Deferred out of
 * the auth-change callback, as the library asks: the refetched queries call Supabase, which reads the session again.
 */
export function refetchFailedQueries(event: AuthChangeEvent, client: QueryClient): void {
  if (!refetchesFailed(event)) return;
  setTimeout(() => { void client.refetchQueries({ predicate: (query) => query.state.status === 'error' }); }, 0);
}
