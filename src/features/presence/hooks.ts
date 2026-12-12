import { useQuery } from '@tanstack/react-query';
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { HEARTBEAT_MS, platformSignal, routeKey, screenSignal } from './presence-logic';
import { presenceRepository } from './repository';

const keys = { list: ['presence', 'list'] as const, activity: (userId: string | null) => ['presence', 'activity', userId] as const };

/** A record name the current screen adds to its heartbeat ("pipe-machine › M2"); set by that screen while it shows. */
let screenDetail: { route: string; name: string } | null = null;

/** Called by a screen that has a record name worth showing (the machine on Pipe making); cleared when it leaves. */
export function usePresenceDetail(route: string, name: string | null | undefined): void {
  useEffect(() => {
    if (!name) return undefined;
    screenDetail = { route, name };
    return () => { if (screenDetail?.route === route) screenDetail = null; };
  }, [route, name]);
}

/**
 * The heartbeat (FR-USR-024, O2): once when the app opens or comes back to the front, then every 2 minutes while it stays
 * in front. Nothing runs in the background; the server keeps one row per user and skips a repeat within 30 seconds.
 * Mounted once in the signed-in layout.
 */
export function usePresenceHeartbeat(): void {
  const pathname = usePathname();
  const path = useRef(pathname);
  path.current = pathname;

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const send = () => {
      const route = routeKey(path.current);
      const detail = screenDetail?.route === route ? screenDetail.name : null;
      void presenceRepository.save(screenSignal(path.current, detail), platformSignal(Platform.OS));
    };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    const apply = (state: string) => {
      if (state !== 'active') { stop(); return; }
      if (timer) return;
      send();
      timer = setInterval(send, HEARTBEAT_MS);
    };
    apply(AppState.currentState);
    const subscription = AppState.addEventListener('change', apply);
    return () => { subscription.remove(); stop(); };
  }, []);
}

/** Every user's mark; refreshes when the list opens and on pull-down (FR-USR-026, O6). */
export const usePresence = (enabled = true) =>
  useQuery({ queryKey: keys.list, enabled, queryFn: () => presenceRepository.list(), staleTime: 0 });

/** One user's Activity card (FR-USR-027). */
export const useUserActivity = (userId: string | null) =>
  useQuery({ queryKey: keys.activity(userId), enabled: Boolean(userId), queryFn: () => presenceRepository.activity(userId ?? ''),
    staleTime: 0 });
