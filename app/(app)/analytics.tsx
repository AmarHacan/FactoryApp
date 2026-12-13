import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Banner, IconButton, Text } from 'react-native-paper';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { PerDayChart } from '@/src/features/analytics/charts';
import { useCoilYield, useMachines, useRangeTotals, useStock } from '@/src/features/analytics/hooks';
import { isoDay } from '@/src/features/analytics/production-logic';
import { previousRange, rangeColumns, rangeText, rangeWindow } from '@/src/features/analytics/range-logic';
import { RangeButton, RangeSheet } from '@/src/features/analytics/range-sheet';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import {
  countGroup, kgText, stockStages, stockTotal, totalCounts, unitText, yardStock,
} from '@/src/features/analytics/stock-logic';
import { dayEntries, rolledOf, wasteOf } from '@/src/features/analytics/range-totals';
import { WASTE_PROCESSES, wasteTotal } from '@/src/features/analytics/yield-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { countText } from '@/src/i18n/text';
import { useText } from '@/src/i18n/language';

const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/**
 * Analytics tab (docs/42 FR-ANL-001, 002, 008, 016, 018; AN-DASH; ANL-001, ANL-002, ANL-004): six tiles (stock now and the
 * picked range's production), then the Reports list. Stock tiles use the Stock report's own figures, so they always match it
 * and don't follow the range ("now"). The range button opens AN-RANGE (This month by default). Pull down to refresh.
 */
export default function AnalyticsRoute() {
  return <RequireAccess process="analytics"><AnalyticsScreen /></RequireAccess>;
}

function AnalyticsScreen() {
  const router = useRouter();
  const { t, dayMonth, language } = useText();
  const now = new Date();
  const picked = useAnalyticsRange(now);
  const [rangeOpen, setRangeOpen] = useState(false);
  const stock = useStock();
  const window = rangeWindow(picked);
  const current = useRangeTotals(window);
  const before = useRangeTotals(rangeWindow(previousRange(picked)));
  const machines = useMachines();
  // Coil yield (FR-ANL-040): the count of HR coils received in the range; the list reads the same cached answer.
  const coilYield = useCoilYield(isoDay(picked.from), isoDay(picked.to));
  const [refreshing, setRefreshing] = useState(false);
  const { refetch } = stock;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));
  const onRefresh = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  const known = !stock.loading && !stock.failed;
  const stages = stockStages(stock.input);
  const total = stockTotal(stages);
  const hr = stages.find((stage) => stage.id === 'hr');
  const yard = yardStock(stock.input.bundles);
  // The range figures are summed on the server (ANL-006): the API cut long lists at 1000 rows (L-41).
  const made = current.totals.pipes;
  const rolled = rolledOf(current.totals);
  const rangeKnown = !current.query.isLoading && !current.query.isError;
  const chartKnown = rangeKnown && !before.query.isLoading && !before.query.isError;
  const days = dayEntries([...before.totals.pipesByDay, ...current.totals.pipesByDay]);
  const range = rangeText(picked, language);
  const nowLabel = t('analytics.now');
  const dash = '–';
  const wasteKnown = rangeKnown;
  const waste = wasteOf(current.totals);
  const wasteKg = wasteTotal(waste);
  const wasteLine = WASTE_PROCESSES.map((process) => `${t(`analytics.yield.process.${process}`)} ${kgText(waste[process])}`).join(' · ');

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
      <Banner visible={stock.failed} icon="wifi-off" actions={[{ label: t('common.retry'), onPress: () => void refetch() }]}>
        {t('analytics.loadFailed')}
      </Banner>
      <View style={s.dayLine}>
        <Text style={s.dayText}>{dayMonth(now)}</Text>
        <View style={s.dayRight}>
          <Text style={s.updated}>{stock.updatedMs > 0 ? t('home.updated', { time: hhmm(stock.updatedMs) }) : t('home.updatedNone')}</Text>
          <Operation op="analytics.export">
            <IconButton icon="download" size={20} style={s.download} accessibilityLabel={t('analytics.export.title')}
              onPress={() => router.push('/analytics-export')} />
          </Operation>
        </View>
      </View>
      <RangeButton range={picked} onPress={() => setRangeOpen(true)} />
      <View style={s.grid}>
        <Tile wide title={t('analytics.tile.material')} range={nowLabel} value={known ? t('analytics.kg', { kg: kgText(total.kgMilli) }) : dash}
          sub={known ? totalCounts(total, t) : ''} tonal onPress={() => router.push('/stock-report')} />
        <Tile title={t('analytics.tile.hr')} range={nowLabel} value={known && hr ? t('analytics.kg', { kg: kgText(hr.kgMilli) }) : dash}
          sub={known && hr ? unitText('coil', hr.count, t) : ''} onPress={() => router.push({ pathname: '/stock-sizes', params: { stage: 'hr', from: 'dashboard' } } as Href)} />
        <Tile title={t('analytics.tile.pipes')} range={nowLabel} value={known ? countGroup(yard.pipes) : dash}
          sub={known ? t('analytics.tile.pipesSub', { bundles: unitText('bundle', yard.bundles, t), kg: kgText(yard.kgMilli) }) : ''}
          onPress={() => router.push({ pathname: '/stock-pipes', params: { from: 'dashboard' } } as Href)} />
        <Tile title={t('analytics.tile.pipeMonth')} range={range} value={rangeKnown ? countGroup(made.count) : dash}
          sub={rangeKnown ? t('analytics.tile.pipeMonthSub', { kg: kgText(made.kgMilli) }) : ''} />
        <Tile title={t('analytics.tile.crMonth')} range={range} value={rangeKnown ? t('analytics.kg', { kg: kgText(rolled.kgMilli) }) : dash}
          sub={rangeKnown ? countText(t, 'analytics.rolledCoils', rolled.count) : ''} />
        <Tile wide title={t('analytics.tile.waste')} range={range} value={wasteKnown ? t('analytics.kg', { kg: kgText(wasteKg) }) : dash}
          sub={wasteKnown ? wasteLine : ''} onPress={() => router.push('/yield-report')} />
      </View>
      <PerDayChart columns={rangeColumns(days, picked, now)} range={picked} known={chartKnown} />
      <Text style={s.label}>{t('analytics.reports')}</Text>
      <View style={s.list}>
        <ReportRow icon="calendar-text" title={t('analytics.report.production')} onPress={() => router.push('/production-report')}
          sub={t('analytics.report.productionSub', { range })} />
        <ReportRow line icon="chart-bar" title={t('analytics.report.stock')} onPress={() => router.push('/stock-report')}
          sub={known ? t('analytics.report.stockSub', { kg: kgText(total.kgMilli) }) : dash} />
        <ReportRow line icon="chart-timeline-variant" title={t('analytics.report.yield')} onPress={() => router.push('/yield-report')}
          sub={wasteKnown ? t('analytics.report.yieldSub', { kg: kgText(wasteKg) }) : dash} />
        <ReportRow line icon="pipe" title={t('analytics.report.coilYield')} onPress={() => router.push('/coil-yield' as Href)}
          sub={coilYield.query.isLoading || coilYield.query.isError ? dash
            : t('analytics.report.coilYieldSub', { range, n: coilYield.coils.length })} />
        <ReportRow line icon="clock-outline" title={t('analytics.report.machines')} onPress={() => router.push('/machine-use')}
          sub={machines.isLoading || machines.isError ? dash : t('analytics.report.machinesSub', { n: (machines.data ?? []).length })} />
      </View>
      <RangeSheet visible={rangeOpen} range={picked} now={now} onClose={() => setRangeOpen(false)} />
    </ScrollView>
  );
}

/** A Reports row: icon, title, its figure line and ›. */
function ReportRow({ icon, title, sub, line = false, onPress }: {
  icon: 'calendar-text' | 'chart-bar' | 'chart-timeline-variant' | 'clock-outline' | 'pipe'; title: string; sub: string; line?: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} accessibilityLabel={`${title}, ${sub}`}
      style={({ pressed }) => [s.report, line && s.reportLine, pressed && s.pressed]}>
      <View style={s.icon}><MaterialCommunityIcons name={icon} size={20} color={c.onTonal} /></View>
      <View style={s.reportText}>
        <Text style={s.reportTitle}>{title}</Text>
        <Text style={s.reportSub}>{sub}</Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={c.outline} />
    </Pressable>
  );
}

/** A dashboard tile: title (and the range, or "now"), the figure, its line; a tile that opens a list shows ›. */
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
  dayRight: { alignItems: 'center', flexDirection: 'row' },
  download: { margin: 0 },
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
  reportLine: { borderTopColor: c.soft, borderTopWidth: 1 },
  icon: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 10, height: 36, justifyContent: 'center', width: 36 },
  reportText: { flex: 1, gap: 2 },
  reportTitle: { color: c.fg, fontSize: 15, fontWeight: '600' },
  reportSub: { color: c.muted, fontSize: 12.5, fontVariant: ['tabular-nums'] },
});
