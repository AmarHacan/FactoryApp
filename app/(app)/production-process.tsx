import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useProduction } from '@/src/features/analytics/hooks';
import { addMade, bucketDate, bucketMade, buckets, isoDay, type Made } from '@/src/features/analytics/production-logic';
import { ExportAction, kgOf, madeText, ProductionState } from '@/src/features/analytics/production-ui';
import { rangeText } from '@/src/features/analytics/range-logic';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import { REPORT_PROCESSES, type ReportProcess } from '@/src/features/analytics/report-logic';
import { countGroup } from '@/src/features/analytics/stock-logic';
import { analyticsStyles as a, StockHeader } from '@/src/features/analytics/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * One process, date wise (docs/42 FR-ANL-021; AN-PROD-PROCESS; ANL-007): the period total at the top, then a line per
 * day, newest first ("—" for a day with nothing; a line per month over 62 days), and a bold Total line. Read only.
 */
export default function ProductionProcessRoute() {
  return <RequireAccess process="analytics"><ProductionProcessScreen /></RequireAccess>;
}

const isProcess = (value: unknown): value is ReportProcess => REPORT_PROCESSES.includes(value as ReportProcess);

function ProductionProcessScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ process?: string }>();
  const process: ReportProcess = isProcess(params.process) ? params.process : 'pipe_making';
  const { t, language } = useText();
  const now = new Date();
  const picked = useAnalyticsRange(now);
  const { production, query } = useProduction(isoDay(picked.from), isoDay(picked.to));
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  const range = rangeText(picked, language);
  const name = t(`analytics.export.process.${process}`);
  const today = isoDay(now);
  const locale = language === 'zh' ? 'zh-CN' : 'en-GB';
  const total = production.totals.find((row) => row.process === process) ?? addMade(process, []);
  const list = buckets(picked);
  const pipes = process === 'pipe_making';
  const noWaste = total.waste === null;
  const sub = (made: Made) => {
    if (pipes) return t('analytics.prod.bundles', { n: countGroup(made.bundles) });
    if (process === 'big_slitting' || process === 'small_slitting') return t('analytics.prod.coilsIn', { n: countGroup(made.inCount) });
    return '';
  };
  const waste = (made: Made) => (made.waste === null ? '—' : kgOf(made.waste));

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.prod.processTitle', { process: name, range })} back={() => router.navigate('/production-report')}
        action={<ExportAction />} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <ProductionState query={query}>
          <View style={s.kpi} accessible>
            <Text style={s.kpiValue}>{madeText(total, t)}</Text>
            <Text style={s.kpiSub}>
              {`${t('analytics.kg', { kg: kgOf(total.kgOut) })}${noWaste ? '' : ` · ${t(pipes ? 'analytics.prod.scrap' : 'analytics.prod.waste')} ${kgOf(total.waste ?? 0)}`}`}
            </Text>
          </View>
          <View style={f.card}>
            <View style={a.head}>
              <Text style={[f.thText, f.colMain]}>{t('analytics.prod.headDay')}</Text>
              <Text style={[f.thText, s.count]}>{t(`analytics.prod.count.${process}`)}</Text>
              <Text style={[f.thText, s.kg]}>{t('analytics.prod.kg')}</Text>
              <Text style={[f.thText, s.waste]}>{t(pipes ? 'analytics.prod.scrap' : 'analytics.prod.waste')}</Text>
            </View>
            {list.map((bucket) => {
              const made = bucketMade(production, bucket).find((row) => row.process === process);
              const title = bucketDate(bucket).toLocaleDateString(locale,
                bucket.month ? { month: 'long', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' });
              const soFar = bucket.from <= today && bucket.to >= today;
              const line = made ? [sub(made), soFar ? t('analytics.prod.soFar') : ''].filter(Boolean).join(' · ') : (soFar ? t('analytics.prod.soFar') : '');
              return (
                <View key={bucket.from} style={[a.row, a.line]} accessible>
                  <View style={f.colMain}>
                    <Text style={s.day}>{title}</Text>
                    {line ? <Text style={a.muted}>{line}</Text> : null}
                  </View>
                  <Text style={[s.num, s.count]}>{made ? countGroup(made.outCount) : '—'}</Text>
                  <Text style={[s.num, s.kg]}>{made ? kgOf(made.kgOut) : '—'}</Text>
                  <Text style={[s.num, s.waste]}>{made ? waste(made) : '—'}</Text>
                </View>
              );
            })}
            <View style={a.row} accessible>
              <View style={f.colMain}>
                <Text style={[s.day, s.bold]}>{t('analytics.prod.total')}</Text>
                {sub(total) ? <Text style={a.muted}>{sub(total)}</Text> : null}
              </View>
              <Text style={[s.num, s.count, s.bold]}>{countGroup(total.outCount)}</Text>
              <Text style={[s.num, s.kg, s.bold]}>{kgOf(total.kgOut)}</Text>
              <Text style={[s.num, s.waste, s.bold]}>{waste(total)}</Text>
            </View>
          </View>
          <Text style={f.info}>{t('analytics.prod.monthNote')}</Text>
        </ProductionState>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  kpi: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 2, padding: 14 },
  kpiValue: { color: c.fg, fontSize: 20, fontVariant: ['tabular-nums'], fontWeight: '700' },
  kpiSub: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  day: { color: c.fg, fontSize: 14 },
  bold: { fontWeight: '700' },
  num: { color: c.fg, fontSize: 13, fontVariant: ['tabular-nums'], textAlign: 'right' },
  count: { width: 56 },
  kg: { width: 72 },
  waste: { width: 56 },
});
