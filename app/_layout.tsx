import { Stack, useRouter, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useAuth } from '@/src/features/auth/auth-provider';
import { AppProviders } from '@/src/providers/app-providers';

function RouteGuard() {
  const { isLoading, session } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (isLoading) {
      return;
    }

    const isAuthRoute = segments[0] === '(auth)' || segments[0] === 'auth';
    if (!session && !isAuthRoute) {
      router.replace('/sign-in');
    }
    if (session && isAuthRoute) {
      router.replace('/dashboard');
    }
  }, [isLoading, router, segments, session]);

  if (isLoading) {
    return (
      <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  return (
    <AppProviders>
      <RouteGuard />
    </AppProviders>
  );
}
