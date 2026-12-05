import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type PropsWithChildren } from 'react';

import { AuthProvider } from '@/src/features/auth/auth-provider';
import { LanguageProvider } from '@/src/i18n/language';
import { appTheme } from '@/src/theme/app-theme';
import { PaperProvider } from 'react-native-paper';

export function AppProviders({ children }: PropsWithChildren) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 30_000,
          },
        },
      }),
  );

  // QueryClientProvider must wrap PaperProvider: Paper's <Portal> renders its children at the
  // PaperProvider level, so components inside a Portal (dialogs, modals, sheets) that use
  // TanStack Query hooks crash with "No QueryClient set" if the order is reversed.
  return (
    <QueryClientProvider client={queryClient}>
      <PaperProvider theme={appTheme}>
        {/* LNG-001: the language kept on this phone is read before the first screen shows. */}
        <LanguageProvider>
          <AuthProvider>{children}</AuthProvider>
        </LanguageProvider>
      </PaperProvider>
    </QueryClientProvider>
  );
}
