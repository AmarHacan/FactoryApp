import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import type { AccessKey, ProcessId } from './catalog';
import { useAccess } from './hooks';

/**
 * Screen guards (FR-USR-013, 015, 017). They decide what the user sees; the database still refuses every save without
 * the key. Each guarded screen is listed in src/features/access/screens.ts and checked by the route-inventory test.
 */

function Message({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { t } = useText();
  return (
    <View style={s.center}>
      <Text style={s.text}>{text}</Text>
      {onRetry ? <Button mode="outlined" onPress={onRetry}>{t('common.retry')}</Button> : null}
    </View>
  );
}

function Gate({ allowed, children }: PropsWithChildren<{ allowed: (state: ReturnType<typeof useAccess>) => boolean }>) {
  const state = useAccess();
  const { t } = useText();
  if (state.failed) return <Message text={t('access.loadFailed')} onRetry={state.refetch} />;
  if (!state.ready) return <View style={s.center}><ActivityIndicator color={c.primary} /></View>;
  if (!state.access.isActive) return <Message text={t('access.disabled')} />;
  if (!allowed(state)) return <Message text={t('access.noScreen')} />;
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
    <Gate allowed={(state) => (op ? state.can(op) : true) && (process ? state.canProcess(process) : true)
      && (anyOf ? anyOf.some((id) => state.canProcess(id)) : true)}>
      {children}
    </Gate>
  );
}

/** Admin-only screens (Roles; later Users). */
export function RequireAdmin({ children }: PropsWithChildren) {
  return <Gate allowed={(state) => state.access.isAdmin}>{children}</Gate>;
}

/** In-screen buttons only (Receive coil, Record more): renders nothing without the key, or `fallback`. */
export function Operation({ op, children, fallback = null }: PropsWithChildren<{ op: AccessKey; fallback?: ReactNode }>) {
  const state = useAccess();
  return <>{state.ready && state.can(op) ? children : fallback}</>;
}

const s = StyleSheet.create({
  center: { alignItems: 'center', backgroundColor: c.screen, flex: 1, gap: 14, justifyContent: 'center', padding: 24 },
  text: { color: c.muted, fontSize: 15, textAlign: 'center' },
});
