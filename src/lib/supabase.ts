import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import { secureAuthStorage } from '@/src/lib/secure-storage';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('Missing Supabase configuration. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
}

/** Client-safe Supabase connection. Authorization remains enforced by database RLS. */
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    storage: secureAuthStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
