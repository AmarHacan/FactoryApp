import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type PropsWithChildren } from 'react';

import { accessQueryKeys } from '@/src/features/access/hooks';
import { isAccessRefusal } from '@/src/features/access/access-logic';
import { AuthProvider } from '@/src/features/auth/auth-provider';
import { LanguageProvider } from '@/src/i18n/language';
import { appTheme } from '@/src/theme/app-theme';
import { PaperProvider } from 'react-native-paper';

export function AppProviders({ children }: PropsWithChildren) {
  const [queryClient] = useState(() => {
    // FR-ACS-007 (A5): a read or save refused for access reloads my_access(); the screen guard then shows
    // "Your access changed." when this screen's process is gone.
    const onError = (error: unknown) => { if (isAccessRefusal(error)) void client.invalidateQueries({ queryKey: accessQueryKeys.all }); };
    const client: QueryClient = new QueryClient({
        queryCache: new QueryCache({ onError }),
        mutationCache: new MutationCache({ onError }),
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 30_000,
          },
        },
      });
    return client;
  });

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
