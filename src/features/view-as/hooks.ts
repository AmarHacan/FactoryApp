import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useText } from '@/src/i18n/language';
import { endViewQuietly, viewAsRepository } from './repository';
import { isExpired, msLeft, type ViewSession } from './view-as-logic';
import { viewAsStore } from './view-as-store';

/** The current view, or null (USR-011). */
export const useViewAs = (): ViewSession | null => useSyncExternalStore(viewAsStore.subscribe, viewAsStore.get, viewAsStore.get);

/** Start and Exit (FR-USR-030, 033). Every cached list is dropped both ways, so no screen shows the other view's data. */
export function useViewAsControls() {
  const client = useQueryClient();
  const router = useRouter();
  const { t } = useText();

  const start = useCallback(async (userId: string) => {
    const view = await viewAsRepository.start(userId);
    viewAsStore.set(view, t('viewAs.readOnly', { name: view.firstName }));
    client.clear();
    router.navigate('/dashboard');
  }, [client, router, t]);

  // Exit always works: the app leaves the view at once, even offline or after the expiry; the server is told as soon
  // as it can be (its own 30 minutes end the view anyway).
  const exit = useCallback(() => {
    const view = viewAsStore.get();
    if (!view) return;
    void endViewQuietly();
    client.clear();
    router.navigate({ pathname: '/user-edit', params: { id: view.userId, notice: t('viewAs.back') } });
  }, [client, router, t]);

  return { start, exit };
}

let endedOnLaunch = false;

/**
 * Mounted once in the signed-in layout (FR-USR-033, V6): a view left open when the app was closed is ended at the next
 * start; the view ends by itself at its expiry (also when the phone comes back to the front later); an Exit that
 * couldn't reach the server is sent again.
 */
export function useViewAsLifecycle(): void {
  const view = useViewAs();
  const { exit } = useViewAsControls();

  useEffect(() => {
    if (endedOnLaunch) return;
    endedOnLaunch = true;
    void viewAsRepository.end().catch(() => { viewAsStore.markEndPending(); });
  }, []);

  useEffect(() => {
    if (!view) return undefined;
    const timer = setTimeout(exit, msLeft(view, new Date()));
    return () => clearTimeout(timer);
  }, [view, exit]);

  useEffect(() => {
    // Until the server has the end, it refuses the Admin's own saves: try again on the way back to the front and
    // every 20 seconds while the app is in use.
    const retryEnd = () => {
      if (!viewAsStore.get() && viewAsStore.takeEndPending()) void viewAsRepository.end().catch(() => { viewAsStore.markEndPending(); });
    };
    const retry = setInterval(retryEnd, RETRY_END_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const current = viewAsStore.get();
      if (current && isExpired(current, new Date())) exit();
      retryEnd();
    });
    return () => { clearInterval(retry); subscription.remove(); };
  }, [exit]);
}

const RETRY_END_MS = 20 * 1000;
