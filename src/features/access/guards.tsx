import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, type PropsWithChildren, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { signOut } from '@/src/features/auth/auth-service';
import { useText } from '@/src/i18n/language';
import { guardedProcess, processText } from './access-logic';
import type { AccessKey, ProcessId } from './catalog';
import { useAccess } from './hooks';

/**
 * Screen guards (FR-USR-013, 015, 017). They decide what the user sees; the database still refuses every save without
 * the key. Each guarded screen is listed in src/features/access/screens.ts and checked by the route-inventory test.
 */

function Message({ text, title, onRetry, action }: { text: string; title?: string; onRetry?: () => void; action?: { label: string; onPress: () => void } }) {
  const { t } = useText();
  return (
    <View style={s.center}>
      {title ? <Text style={s.title}>{title}</Text> : null}
      <Text style={s.text}>{text}</Text>
      {onRetry ? <Button mode="outlined" onPress={onRetry}>{t('common.retry')}</Button> : null}
      {action ? <Button mode="contained" onPress={action.onPress}>{action.label}</Button> : null}
    </View>
  );
}

function Gate({ allowed, process, children }: PropsWithChildren<{
  allowed: (state: ReturnType<typeof useAccess>) => boolean; process: ProcessId | null;
}>) {
  const state = useAccess();
  const { t } = useText();
  const router = useRouter();
  // FR-ACS-007 (A5): access is read again each time the screen comes into view, so a removed tick shows on the next load.
  const { refetch } = state;
  useFocusEffect(useCallback(() => { refetch(); }, [refetch]));
  const wasAllowed = useRef(false);
  if (state.failed) return <Message text={t('access.loadFailed')} onRetry={state.refetch} />;
  if (!state.ready) return <View style={s.center}><ActivityIndicator color={c.primary} /></View>;
  // FR-ACS-008: every read is refused; signing out leaves the phone on the sign-in screen.
  if (!state.access.isActive) {
    return <Message text={t('access.disabled')} action={{ label: t('settings.signOut'), onPress: () => { void signOut(); } }} />;
  }
  if (!allowed(state)) {
    if (!wasAllowed.current) return <Message text={t('access.noScreen')} />;
    // The screen was open with access and the tick is gone: the form below unmounts, nothing is saved.
    return <Message title={t('access.changed.title')}
      text={t('access.changed.body', { process: process ? processText(t, process) : '' })}
      action={{ label: t('access.changed.home'), onPress: () => router.navigate('/') }} />;
  }
  wasAllowed.current = true;
  return <>{children}</>;
}

/**
 * - `op`: an operation screen (Record outputs, Start washing …); also covers deep links.
 * - `process`: a process or detail screen that opens with any of its views (FR-USR-017 a).
 * - `anyOf`: a screen shared by several processes (Sales: Orders, Approvals, Customers), open with a view of any of them.
 */
export function RequireAccess({ op, process, anyOf, children }: PropsWithChildren<{
  op?: AccessKey; process?: ProcessId; anyOf?: readonly ProcessId[];
}>) {
  return (
    <Gate process={guardedProcess({ op, process, anyOf })} allowed={(state) => (op ? state.can(op) : true) && (process ? state.canProcess(process) : true)
      && (anyOf ? anyOf.some((id) => state.canProcess(id)) : true)}>
      {children}
    </Gate>
  );
}

/** In-screen buttons only (Receive coil, Record more): renders nothing without the key, or `fallback`. */
export function Operation({ op, children, fallback = null }: PropsWithChildren<{ op: AccessKey; fallback?: ReactNode }>) {
  const state = useAccess();
  return <>{state.ready && state.can(op) ? children : fallback}</>;
}

const s = StyleSheet.create({
  center: { alignItems: 'center', backgroundColor: c.screen, flex: 1, gap: 14, justifyContent: 'center', padding: 24 },
  text: { color: c.muted, fontSize: 15, textAlign: 'center' },
  title: { color: c.fg, fontSize: 18, fontWeight: '600', textAlign: 'center' },
});
