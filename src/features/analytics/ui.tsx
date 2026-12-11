import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/** A thin bar for a share of the total (FR-ANL-003) or of the largest pipe size (FR-ANL-011), 0–100. */
export function ShareBar({ pct }: { pct: number }) {
  return (
    <View style={s.track} importantForAccessibility="no-hide-descendants">
      <View style={[s.fill, { width: `${pct}%` }]} />
    </View>
  );
}

/** The Stock report screens' top bar; ← and the phone's back go to `back`; `action` sits on the right. */
export function StockHeader({ title, back, action }: { title: string; back: () => void; action?: ReactNode }) {
  useBackTo(back);
  const insets = useSafeAreaInsets();
  return (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
      {action}
    </Appbar.Header>
  );
}

/** Loading spinner, or the failed message with Retry; `children` once loaded. Never shows 0 for figures not loaded. */
export function StockState({ loading, failed, retry, children }: { loading: boolean; failed: boolean; retry: () => void; children: ReactNode }) {
  const { t } = useText();
  if (failed) {
    return (
      <View style={f.message}>
        <Text style={f.messageText}>{t('analytics.loadFailed')}</Text>
        <Button mode="outlined" onPress={retry}>{t('common.retry')}</Button>
      </View>
    );
  }
  if (loading) return <View style={f.message}><ActivityIndicator color={c.primary} /></View>;
  return <>{children}</>;
}

export const analyticsStyles = StyleSheet.create({
  content: { gap: 10, padding: 16, paddingBottom: 32 },
  head: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', gap: 8, minHeight: 30, paddingHorizontal: 12 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 8, minHeight: 46, paddingHorizontal: 12, paddingVertical: 6 },
  line: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  child: { backgroundColor: c.screen, paddingLeft: 24 },
  muted: { color: c.muted, fontSize: 12 },
  red: { color: c.err, fontWeight: '600' },
  yellow: { color: c.warnFg, fontWeight: '600' },
  count: { textAlign: 'right', width: 48 },
  kg: { textAlign: 'right', width: 70 },
  chevron: { width: 18 },
});

const s = StyleSheet.create({
  track: { backgroundColor: c.soft, borderRadius: 3, height: 6, marginTop: 4, overflow: 'hidden' },
  fill: { backgroundColor: c.primary, borderRadius: 3, height: '100%' },
});
