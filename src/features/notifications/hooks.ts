import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NoticeKind } from './notification-logic';
import { mutedKinds, setKindPush } from './push';
import { NotificationsRepository } from './repository';

const repository = new NotificationsRepository();

export const notificationKeys = {
  all: ['notifications'] as const,
  list: () => ['notifications', 'list'] as const,
  unread: () => ['notifications', 'unread'] as const,
};

/** The Notifications list (FR-NTF-005). */
export function useNotifications() {
  return useQuery({ queryKey: notificationKeys.list(), queryFn: () => repository.list() });
}

/** The bell's unread count (FR-NTF-004); refreshed with Home's queries on focus and pull to refresh. */
export function useUnreadCount() {
  return useQuery({ queryKey: notificationKeys.unread(), queryFn: () => repository.unreadCount() });
}

/** Marks messages read (null: all) and reloads the list and the bell. */
export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[] | null) => repository.markRead(ids),
    onSettled: () => client.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

/** Settings › Notifications: the kinds switched off (FR-NTF-010). */
export function useMutedKinds() {
  return useQuery({ queryKey: [...notificationKeys.all, 'muted'] as const, queryFn: () => mutedKinds() });
}

export function useSetKindPush() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, push }: { kind: NoticeKind; push: boolean }) => setKindPush(kind, push),
    onSettled: () => client.invalidateQueries({ queryKey: [...notificationKeys.all, 'muted'] }),
  });
}
