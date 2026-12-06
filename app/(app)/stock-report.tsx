import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useStock } from '@/src/features/analytics/hooks';
import { kgText, share, STAGE_UNIT, stockStages, stockTotal, totalCounts, unitText, type Stage } from '@/src/features/analytics/stock-logic';
import { analyticsStyles as a, ShareBar, StockHeader, StockState } from '@/src/features/analytics/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/**
 * Stock report (docs/42 FR-ANL-003, 007; AN-STOCK): stock now, one row per stage in the order the metal moves, with its
 * count, kg and a bar for its share of the total. A stage opens its size list (decision 3). Read only; pull to refresh.
 */
export default function StockReportRoute() {
  return <RequireAccess process="analytics"><StockReportScreen /></RequireAccess>;
}

function StockReportScreen() {
  const router = useRouter();
  const { t, dayMonth } = useText();
  const stock = useStock();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await stock.refetch(); } finally { setRefreshing(false); } };
  const stages = stockStages(stock.input);
  const total = stockTotal(stages);
  const open = (stage: Stage) => router.push((stage.id === 'pipes'
    ? { pathname: '/stock-pipes', params: { from: 'report' } } : { pathname: '/stock-sizes', params: { stage: stage.id, from: 'report' } }) as Href);

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.report.stock')} back={() => router.navigate('/analytics')} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={stock.loading} failed={stock.failed} retry={() => void stock.refetch()}>
          <View style={s.kpi} accessible>
            <View style={s.kpiMain}>
              <Text style={s.kpiLabel}>{t('analytics.stock.now', { time: `${dayMonth(new Date(stock.updatedMs || Date.now()))} ${hhmm(stock.updatedMs || Date.now())}` })}</Text>
              <Text style={s.kpiValue}>{t('analytics.kg', { kg: kgText(total.kgMilli) })}</Text>
            </View>
            <Text style={s.kpiCounts}>{totalCounts(total, t)}</Text>
          </View>
          <View style={f.card}>
            <View style={a.head}>
              <View style={s.num} />
              <Text style={[f.thText, f.colMain]}>{t('analytics.col.stage')}</Text>
              <Text style={[f.thText, a.kg]}>{t('common.col.kg')}</Text>
              <View style={a.chevron} />
            </View>
            {stages.map((stage, index) => {
              const name = t(`analytics.stage.${stage.id}`);
              const count = unitText(STAGE_UNIT[stage.id], stage.count, t);
              const pct = share(stage.kgMilli, total.kgMilli);
              return (
                <Pressable key={stage.id} accessibilityRole="button" onPress={() => open(stage)}
                  accessibilityLabel={t('analytics.stage.label', { stage: name, count, kg: kgText(stage.kgMilli), pct })}
                  style={({ pressed }) => [a.row, index < stages.length - 1 && a.line, pressed && f.rowPressed]}>
                  <View style={s.num}><Text style={s.numText}>{index + 1}</Text></View>
                  <View style={f.colMain}>
                    <Text style={s.stage} numberOfLines={1}>{name}<Text style={a.muted}> · {count}</Text></Text>
                    <Text style={a.muted} numberOfLines={1}>{t(`analytics.stageSub.${stage.id}`)}</Text>
                    <ShareBar pct={pct} />
                  </View>
                  <Text style={[f.nv, f.nvBold, a.kg]}>{kgText(stage.kgMilli)}</Text>
                  <MaterialCommunityIcons name="chevron-right" size={18} color={c.outline} />
                </Pressable>
              );
            })}
          </View>
        </StockState>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  kpi: { alignItems: 'center', backgroundColor: c.tonal, borderRadius: 12, flexDirection: 'row', gap: 10, padding: 14 },
  kpiMain: { flex: 1, gap: 2 },
  kpiLabel: { color: c.onTonal, fontSize: 12.5 },
  kpiValue: { color: c.onTonal, fontSize: 24, fontVariant: ['tabular-nums'], fontWeight: '700' },
  kpiCounts: { color: c.onTonal, fontSize: 12.5, maxWidth: '45%', textAlign: 'right' },
  num: { alignItems: 'center', width: 24 },
  numText: { backgroundColor: c.tonal, borderRadius: 11, color: c.onTonal, fontSize: 12, fontWeight: '700', height: 22, lineHeight: 22, textAlign: 'center', width: 22 },
  stage: { color: c.fg, fontSize: 14, fontWeight: '600' },
});
