import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import { secureAuthStorage } from '@/src/lib/secure-storage';
import { guardedFetch } from '@/src/lib/supabase-guard';
import { isWriteRequest, ViewAsReadOnlyError } from '@/src/features/view-as/view-as-logic';
import { viewAsStore } from '@/src/features/view-as/view-as-store';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('Missing Supabase configuration. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
}

/**
 * Client-safe Supabase connection; the one client of the app. Authorization remains enforced by database RLS. Every
 * auth call goes through src/features/auth/auth-service.ts. Supabase's own requests use guardedFetch (BUG-001): a
 * database or storage request without a user's token is refused in the app, never sent as anon.
 */
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    storage: secureAuthStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  // USR-011 (FR-USR-032): while viewing as another user, no write leaves the phone (the server refuses it anyway).
  global: {
    fetch: guardedFetch(supabasePublishableKey, supabaseUrl, fetch, (input, init) =>
      (viewAsStore.get() && isWriteRequest(input, init?.method, supabaseUrl) ? new ViewAsReadOnlyError(viewAsStore.readOnlyLine()) : null)),
  },
});
