import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { useAccess } from '@/src/features/access/hooks';
import { canOpenScreen } from '@/src/features/access/screens';
import { useAuth } from '@/src/features/auth/auth-provider';
import { useText } from '@/src/i18n/language';
import { notificationKeys, useMarkRead } from './hooks';
import { noticeTarget, pushNotice, type Notice } from './notification-logic';
import { registerThisPhone } from './push';

/**
 * Opening a message (docs/43 FR-NTF-006), from the list or a phone notification: it is marked read and the screen to
 * act on opens, showing the order as it is now; without access to that screen now, Home says "You no longer have access
 * to this."
 */
export function useOpenNotice() {
  const router = useRouter();
  const { t } = useText();
  const access = useAccess();
  const markRead = useMarkRead();
  return (notice: Notice) => {
    if (notice.readAt === null) markRead.mutate([notice.id]);
    const target = noticeTarget(notice);
    if (!target || !access.ready || !canOpenScreen(target.screen, access)) {
      router.navigate({ pathname: '/dashboard', params: { notice: t('ntf.noAccess') } });
      return;
    }
    router.push({ pathname: target.pathname, params: target.params } as Href);
  };
}

/**
 * Phone notifications while signed in (FR-NTF-008, 009, 006): registers this phone for the person in the app language
 * (on each start and when the language changes), refreshes the bell when a message arrives, and opens the screen of a
 * tapped notification, also when it started the app.
 */
export function usePushSetup() {
  const { session } = useAuth();
  const { language } = useText();
  const access = useAccess();
  const client = useQueryClient();
  const open = useOpenNotice();
  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (userId) void registerThisPhone(language).catch(() => false);
  }, [userId, language]);

  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener(() => { void client.invalidateQueries({ queryKey: notificationKeys.all }); });
    return () => received.remove();
  }, [client]);

  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || !access.ready) return;
    const notice = pushNotice(response.notification.request.content.data);
    Notifications.clearLastNotificationResponse();
    if (notice) open(notice);
    // `open` changes every render; the response is handled once and then cleared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, access.ready]);
}
