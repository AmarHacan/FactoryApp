import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

import { supabase } from '@/src/lib/supabase';
import { appTheme } from '@/src/theme/app-theme';

type CallbackState = 'processing' | 'success' | 'error';

function getParam(url: URL, key: string) {
  return url.searchParams.get(key) ?? new URLSearchParams(url.hash.replace(/^#/, '')).get(key);
}

export default function AuthCallbackScreen() {
  const router = useRouter();
  const [state, setState] = useState<CallbackState>('processing');
  const [message, setMessage] = useState('Verifying your invitation…');
  const handledUrls = useRef(new Set<string>());

  useEffect(() => {
    let isMounted = true;

    async function handleUrl(rawUrl: string | null) {
      if (!rawUrl || handledUrls.current.has(rawUrl)) return;
      handledUrls.current.add(rawUrl);

      try {
        const url = new URL(rawUrl);
        const errorDescription = getParam(url, 'error_description') ?? getParam(url, 'error');
        if (errorDescription) {
          throw new Error(errorDescription);
        }

        const code = getParam(url, 'code');
        const tokenHash = getParam(url, 'token_hash');
        const accessToken = getParam(url, 'access_token');
        const refreshToken = getParam(url, 'refresh_token');
        const type = getParam(url, 'type');

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else if (tokenHash && (type === 'invite' || type === 'signup' || type === 'recovery' || type === 'email')) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type,
          });
          if (error) throw error;
        } else if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
        } else {
          throw new Error('The invitation link is incomplete or has expired. Request a new invitation.');
        }

        if (!isMounted) return;
        setState('success');
        setMessage('Your invitation has been accepted. You are signed in.');
        router.replace('/dashboard');
      } catch (error) {
        if (!isMounted) return;
        setState('error');
        setMessage(error instanceof Error ? error.message : 'Unable to verify this invitation. Request a new link.');
      }
    }

    const subscription = Linking.addEventListener('url', ({ url }) => {
      void handleUrl(url);
    });
    void Linking.getInitialURL().then(handleUrl).catch(() => {
      if (isMounted) {
        setState('error');
        setMessage('Unable to open the invitation link. Check your connection and try again.');
      }
    });

    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, [router]);

  return (
    <View style={styles.page}>
      {state === 'processing' ? <ActivityIndicator size="large" color={appTheme.colors.primary} /> : null}
      <Text style={styles.title}>
        {state === 'success' ? 'Invitation accepted' : state === 'error' ? 'Invitation could not be verified' : 'Verifying invitation'}
      </Text>
      <Text style={styles.message}>{message}</Text>
      {state === 'error' ? (
        <Pressable accessibilityRole="button" onPress={() => router.replace('/sign-in')} style={styles.button}>
          <Text style={styles.buttonText}>Back to sign in</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'center', backgroundColor: '#F4F6F8', flex: 1, gap: 16, justifyContent: 'center', padding: 24 },
  title: { color: '#17252D', fontSize: 22, fontWeight: '700', textAlign: 'center' },
  message: { color: '#52616B', fontSize: 16, lineHeight: 24, textAlign: 'center' },
  button: { backgroundColor: appTheme.colors.primary, borderRadius: 8, marginTop: 8, paddingHorizontal: 22, paddingVertical: 13 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
});
