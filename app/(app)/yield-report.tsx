import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useRangeTotals } from '@/src/features/analytics/hooks';
import { previousRange, rangeText, rangeWindow } from '@/src/features/analytics/range-logic';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import { kgText, share } from '@/src/features/analytics/stock-logic';
import { analyticsStyles as a, ShareBar, StockHeader, StockState } from '@/src/features/analytics/ui';
import { lastMonth, lostMilli, overallYield, pctText, yieldOf } from '@/src/features/analytics/yield-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * Yield and waste (docs/42 FR-ANL-012, 017, 018; AN-YIELD; ANL-002, ANL-004): for each process finished in the dashboard's
 * range (this month by default), kg lost (bar), yield, % lost and the waste it recorded; the overall yield HR coil → pipe
 * with the period before beside it (for This month: all of last month, as before). Read only.
 */
export default function YieldReportRoute() {
  return <RequireAccess process="analytics"><YieldReportScreen /></RequireAccess>;
}

function YieldReportScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const now = new Date();
  const picked = useAnalyticsRange(now);
  const month = picked.preset === 'thisMonth';
  // Summed on the server (ANL-006): the range and the period before (for This month: all of last month).
  const current = useRangeTotals(rangeWindow(picked));
  const previous = useRangeTotals(month ? lastMonth(now) : rangeWindow(previousRange(picked)));
  const queries = [current.query, previous.query];
  const [refreshing, setRefreshing] = useState(false);
  const refetch = () => Promise.all(queries.map((query) => query.refetch()));
  const onRefresh = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  const range = rangeText(picked, language);
  const rows = current.totals.yields;
  const overall = overallYield(rows);
  const before = overallYield(previous.totals.yields);
  const maxLost = Math.max(0, ...rows.map(lostMilli));
  const monthName = (date: Date) => date.toLocaleDateString(language === 'zh' ? 'zh-CN' : 'en-GB', { month: 'short' });
  const beforeName = month ? monthName(new Date(lastMonth(now).startMs)) : rangeText(previousRange(picked), language);

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.yield.title', { range })} back={() => router.navigate('/analytics')} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={queries.some((query) => query.isLoading)} failed={queries.some((query) => query.isError)} retry={() => void refetch()}>
          <View style={s.kpi} accessible>
            <View style={s.kpiMain}>
              <Text style={s.kpiLabel}>{t('analytics.yield.overall')}</Text>
              <Text style={s.kpiValue}>{overall === null ? '–' : `${pctText(overall)}%`}</Text>
            </View>
            <View style={s.kpiSide}>
              <Text style={s.kpiLabel}>{t('analytics.yield.last', { month: beforeName, pct: before === null ? '–' : pctText(before) })}</Text>
              <Text style={s.kpiLabel}>{month ? t('analytics.yield.soFar', { month: monthName(now) }) : range}</Text>
            </View>
          </View>
          <View style={f.card}>
            <View style={a.head}>
              <Text style={[f.thText, f.colMain]}>{t('analytics.yield.head', { range })}</Text>
            </View>
            {rows.map((row, index) => {
              const name = t(`analytics.yield.process.${row.process}`);
              const fraction = yieldOf(row);
              const yieldText = fraction === null ? t('analytics.yield.none') : t('analytics.yield.pct', { pct: pctText(fraction) });
              const lost = lostMilli(row);
              const lostPct = row.inMilli > 0 ? pctText(lost / row.inMilli) : '–';
              const waste = row.wasteMilli === null ? t('analytics.yield.noWaste') : t('analytics.yield.waste', { kg: kgText(row.wasteMilli) });
              return (
                <View key={row.process} accessible style={[a.row, index < rows.length - 1 && a.line]}
                  accessibilityLabel={`${name}, ${yieldText}, ${t('analytics.kg', { kg: kgText(lost) })}, ${lostPct}%, ${waste}`}>
                  <View style={f.colMain}>
                    <Text style={s.name} numberOfLines={1}>{name}</Text>
                    <Text style={a.muted} numberOfLines={1}>{yieldText}</Text>
                    <ShareBar pct={share(Math.max(0, lost), maxLost)} />
                  </View>
                  <View style={s.right}>
                    <Text style={[f.nv, f.nvBold]}>{t('analytics.kg', { kg: kgText(lost) })}</Text>
                    <Text style={a.muted} numberOfLines={1}>{`${lostPct}% · ${waste}`}</Text>
                  </View>
                </View>
              );
            })}
          </View>
          <Text style={[a.muted, s.note]}>{t('analytics.yield.note')}</Text>
        </StockState>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  kpi: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 12, flexDirection: 'row', gap: 10, padding: 14 },
  kpiMain: { flex: 1, gap: 2 },
  kpiSide: { alignItems: 'flex-end', gap: 2 },
  kpiLabel: { color: c.onTonal, fontSize: 12.5 },
  kpiValue: { color: c.onTonal, fontSize: 24, fontVariant: ['tabular-nums'], fontWeight: '700' },
  name: { color: c.fg, fontSize: 14, fontWeight: '600' },
  right: { alignItems: 'flex-end', gap: 2, maxWidth: '50%' },
  note: { paddingHorizontal: 2 },
});
