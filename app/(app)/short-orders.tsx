import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, ProgressBar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { accessColors as c } from '@/src/features/access/ui';
import { useShortOrders } from '@/src/features/sales/hooks';
import { groupInt, kgText, lineGrams, sizeTitle } from '@/src/features/sales/order-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Short orders (docs/41 FR-SAL-021, 022; SAL-SHORT; its own Home card): every approved size not yet covered, oldest
 * order first, with pipes needed, locked and left. Read only, no money and no bundle numbers: Pipe making fills them by
 * itself as pipes of the size are added.
 */
export default function ShortOrdersRoute() {
  return <RequireAccess process="short_orders"><ShortOrdersScreen /></RequireAccess>;
}

function ShortOrdersScreen() {
  const router = useRouter();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const shorts = useShortOrders();
  const [refreshing, setRefreshing] = useState(false);
  const rows = shorts.data ?? [];
  const onRefresh = async () => { setRefreshing(true); try { await shorts.refetch(); } finally { setRefreshing(false); } };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('short.title')} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <Text style={s.info}>{t('short.intro')}</Text>
        {shorts.isLoading ? <Text style={s.info}>{t('short.loading')}</Text> : null}
        {shorts.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t('short.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void shorts.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {shorts.data && rows.length === 0 ? <Text style={s.info}>{t('short.empty')}</Text> : null}
        {rows.length > 0 ? (
          <View style={s.card}>
            {rows.map((row, index) => {
              const grams = lineGrams(row.needed, row.avgKgPerPipe);
              const filled = row.status === 'filled';
              return (
                <View key={row.id} style={[s.row, index < rows.length - 1 ? s.rowLine : null]}>
                  <View style={s.top}>
                    <Text style={s.title}>{sizeTitle(row)}</Text>
                    <Text style={[s.tag, filled ? s.tagOk : s.tagWait]}>{t(filled ? 'short.filled' : 'short.waiting')}</Text>
                  </View>
                  <Text style={s.sub}>{row.orderCode} · {row.customerName}</Text>
                  <Text style={s.sub}>
                    {t('short.line', { needed: groupInt(row.needed), kg: grams === null ? t('orders.kgUnknown') : kgText(grams),
                      locked: groupInt(row.locked), left: groupInt(row.left) })}
                  </Text>
                  <ProgressBar progress={row.needed > 0 ? row.locked / row.needed : 0} color={filled ? c.ok : c.primary} style={s.bar} />
                </View>
              );
            })}
          </View>
        ) : null}
        <Text style={s.info}>{t('short.note')}</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  message: { alignItems: 'flex-start', gap: 10 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  row: { gap: 3, paddingHorizontal: 14, paddingVertical: 12 },
  rowLine: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  top: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  title: { color: c.fg, flexShrink: 1, fontSize: 15, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 13 },
  tag: { borderRadius: 6, fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 },
  tagOk: { backgroundColor: c.okBg, color: c.ok },
  tagWait: { backgroundColor: c.warnBg, color: c.warnFg },
  bar: { borderRadius: 3, height: 6, marginTop: 4 },
});
