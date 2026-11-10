import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/src/lib/supabase';

type AuthContextValue = { isLoading: boolean; session: Session | null };
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const currentUserId = useRef<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let authEventReceived = false;
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authEventReceived = true;
      if (!isMounted) return;
      const nextUserId = nextSession?.user.id ?? null;
      if (currentUserId.current !== null && currentUserId.current !== nextUserId) {
        queryClient.clear();
      }
      currentUserId.current = nextUserId;
      setSession(nextSession);
      setIsLoading(false);
    });
    void supabase.auth.getSession().then(({ data: { session: currentSession }, error }) => {
      if (isMounted && !authEventReceived) { currentUserId.current = error ? null : currentSession?.user.id ?? null; setSession(error ? null : currentSession); setIsLoading(false); }
    }).catch(() => {
      if (isMounted && !authEventReceived) { setSession(null); setIsLoading(false); }
    });
    return () => { isMounted = false; subscription.subscription.unsubscribe(); };
  }, [queryClient]);

  return <AuthContext.Provider value={{ isLoading, session }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
