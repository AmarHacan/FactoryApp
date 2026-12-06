import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { getSession, keepSessionFresh, onChange, refetchFailedQueries } from './auth-service';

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
    const unsubscribe = onChange((event, nextSession) => {
      authEventReceived = true;
      if (!isMounted) return;
      const nextUserId = nextSession?.user.id ?? null;
      if (currentUserId.current !== null && currentUserId.current !== nextUserId) {
        queryClient.clear();
      }
      currentUserId.current = nextUserId;
      setSession(nextSession);
      setIsLoading(false);
      refetchFailedQueries(event, queryClient);
    });
    void getSession().then(({ session: currentSession, error }) => {
      if (isMounted && !authEventReceived) { currentUserId.current = error ? null : currentSession?.user.id ?? null; setSession(currentSession); setIsLoading(false); }
    }).catch(() => {
      if (isMounted && !authEventReceived) { setSession(null); setIsLoading(false); }
    });
    const stopFresh = keepSessionFresh();
    return () => { isMounted = false; unsubscribe(); stopFresh(); };
  }, [queryClient]);

  return <AuthContext.Provider value={{ isLoading, session }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}

/** The spinner shown while the session loads, and in place of app screens while no one is signed in (BUG-001 D). */
export function SessionSpinner() {
  return (
    <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}>
      <ActivityIndicator size="large" />
    </View>
  );
}
