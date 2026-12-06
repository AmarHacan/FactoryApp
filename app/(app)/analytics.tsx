import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Banner, Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useStock } from '@/src/features/analytics/hooks';
import {
  countGroup, kgText, monthPipes, monthRangeText, monthRolled, stockStages, stockTotal, totalCounts, unitText,
} from '@/src/features/analytics/stock-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { countText } from '@/src/i18n/text';
import { useText } from '@/src/i18n/language';

const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/**
 * Analytics tab (docs/42 FR-ANL-001, 002, 008; AN-DASH; ANL-001): five tiles (stock now and this month's production),
 * then the Reports list. Stock tiles use the Stock report's own figures, so they always match it. Pull down to refresh.
 */
export default function AnalyticsRoute() {
  return <RequireAccess process="analytics"><AnalyticsScreen /></RequireAccess>;
}

function AnalyticsScreen() {
  const router = useRouter();
  const { t, dayMonth, language } = useText();
  const stock = useStock();
  const [refreshing, setRefreshing] = useState(false);
  const { refetch } = stock;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));
  const onRefresh = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  const now = new Date();
  const known = !stock.loading && !stock.failed;
  const stages = stockStages(stock.input);
  const total = stockTotal(stages);
  const hr = stages.find((stage) => stage.id === 'hr');
  const pipes = stock.input.bundles;
  const pipeCount = pipes.reduce((n, bundle) => n + bundle.pipes, 0);
  const pipeKg = stages.find((stage) => stage.id === 'pipes')?.kgMilli ?? 0;
  const made = monthPipes(pipes, now);
  const rolled = monthRolled(stock.rollingRuns ?? [], now);
  const range = monthRangeText(now, language);
  const dash = '–';

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
      <Banner visible={stock.failed} icon="wifi-off" actions={[{ label: t('common.retry'), onPress: () => void refetch() }]}>
        {t('analytics.loadFailed')}
      </Banner>
      <View style={s.dayLine}>
        <Text style={s.dayText}>{dayMonth(now)}</Text>
        <Text style={s.updated}>{stock.updatedMs > 0 ? t('home.updated', { time: hhmm(stock.updatedMs) }) : t('home.updatedNone')}</Text>
      </View>
      <View style={s.grid}>
        <Tile wide title={t('analytics.tile.material')} value={known ? t('analytics.kg', { kg: kgText(total.kgMilli) }) : dash}
          sub={known ? totalCounts(total, t) : ''} tonal onPress={() => router.push('/stock-report')} />
        <Tile title={t('analytics.tile.hr')} value={known && hr ? t('analytics.kg', { kg: kgText(hr.kgMilli) }) : dash}
          sub={known && hr ? unitText('coil', hr.count, t) : ''} onPress={() => router.push({ pathname: '/stock-sizes', params: { stage: 'hr', from: 'dashboard' } } as Href)} />
        <Tile title={t('analytics.tile.pipes')} value={known ? countGroup(pipeCount) : dash}
          sub={known ? t('analytics.tile.pipesSub', { bundles: unitText('bundle', pipes.length, t), kg: kgText(pipeKg) }) : ''}
          onPress={() => router.push({ pathname: '/stock-pipes', params: { from: 'dashboard' } } as Href)} />
        <Tile title={t('analytics.tile.pipeMonth')} range={range} value={known ? countGroup(made.count) : dash}
          sub={known ? t('analytics.tile.pipeMonthSub', { kg: kgText(made.kgMilli) }) : ''} />
        <Tile title={t('analytics.tile.crMonth')} range={range} value={known ? t('analytics.kg', { kg: kgText(rolled.kgMilli) }) : dash}
          sub={known ? countText(t, 'analytics.rolledCoils', rolled.count) : ''} />
      </View>
      <Text style={s.label}>{t('analytics.reports')}</Text>
      <View style={s.list}>
        <Pressable accessibilityRole="button" onPress={() => router.push('/stock-report')}
          accessibilityLabel={`${t('analytics.report.stock')}, ${known ? t('analytics.report.stockSub', { kg: kgText(total.kgMilli) }) : dash}`}
          style={({ pressed }) => [s.report, pressed && s.pressed]}>
          <View style={s.icon}><MaterialCommunityIcons name="chart-bar" size={20} color={c.onTonal} /></View>
          <View style={s.reportText}>
            <Text style={s.reportTitle}>{t('analytics.report.stock')}</Text>
            <Text style={s.reportSub}>{known ? t('analytics.report.stockSub', { kg: kgText(total.kgMilli) }) : dash}</Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={20} color={c.outline} />
        </Pressable>
      </View>
    </ScrollView>
  );
}

/** A dashboard tile: title (and the month range), the figure, its line; a tile that opens a list shows ›. */
function Tile({ title, range, value, sub, wide = false, tonal = false, onPress }: {
  title: string; range?: string; value: string; sub: string; wide?: boolean; tonal?: boolean; onPress?: () => void;
}) {
  const { t } = useText();
  const body = (
    <>
      <View style={s.tileHead}>
        <Text style={s.tileTitle}>{title}{range ? `\n${range}` : ''}</Text>
        {onPress ? <MaterialCommunityIcons name="chevron-right" size={18} color={c.outline} /> : null}
      </View>
      <Text style={s.tileValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={[s.tileSub, tonal && s.onTonal]} numberOfLines={2}>{sub}</Text> : null}
    </>
  );
  const style = [s.tile, wide ? s.wide : s.half];
  if (!onPress) {
    return <View style={style} accessible accessibilityLabel={[title, range, value, sub].filter(Boolean).join(', ')}>{body}</View>;
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('analytics.tile.open', { title, value, sub })} onPress={onPress}
      style={({ pressed }) => [...style, pressed && s.pressed]}>
      {body}
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { backgroundColor: c.screen, flex: 1 },
  content: { gap: 10, padding: 16, paddingBottom: 32 },
  dayLine: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2 },
  dayText: { color: c.fg, fontSize: 15, fontWeight: '700' },
  updated: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 2, minHeight: 96, padding: 12 },
  wide: { flexBasis: '100%' },
  half: { flexBasis: '48%', flexGrow: 1 },
  pressed: { backgroundColor: c.newBg },
  tileHead: { alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  tileTitle: { color: c.muted, flexShrink: 1, fontSize: 12.5 },
  tileValue: { color: c.fg, fontSize: 22, fontVariant: ['tabular-nums'], fontWeight: '700', marginTop: 2 },
  tileSub: { color: c.muted, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  onTonal: { color: c.onTonal },
  label: { color: c.muted, fontSize: 12, fontWeight: '600', letterSpacing: 0.5, marginTop: 6, paddingHorizontal: 2, textTransform: 'uppercase' },
  list: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  report: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 8 },
  icon: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 10, height: 36, justifyContent: 'center', width: 36 },
  reportText: { flex: 1, gap: 2 },
  reportTitle: { color: c.fg, fontSize: 15, fontWeight: '600' },
  reportSub: { color: c.muted, fontSize: 12.5, fontVariant: ['tabular-nums'] },
});
