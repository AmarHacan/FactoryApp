import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SegmentedButtons, Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useProduction } from '@/src/features/analytics/hooks';
import { bucketDate, bucketMade, bucketRange, buckets, isoDay, type Bucket } from '@/src/features/analytics/production-logic';
import { ExportAction, kgOf, madeText, ProductionState, shortText } from '@/src/features/analytics/production-ui';
import { rangeText } from '@/src/features/analytics/range-logic';
import { RangeButton, RangeSheet } from '@/src/features/analytics/range-sheet';
import { setAnalyticsRange, useAnalyticsRange } from '@/src/features/analytics/range-store';
import { analyticsStyles as a, StockHeader } from '@/src/features/analytics/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * Production report (docs/42 FR-ANL-019, 020, 022, 024; AN-PROD, AN-PROD-DAYS; ANL-007): what each process made in the
 * dashboard's range. Period: one row per process (tap for AN-PROD-PROCESS). Date wise: a block per day, newest first (a
 * month over 62 days); tapping a day makes it the range and shows Period. Summed on the server (L-41). Read only.
 */
export default function ProductionReportRoute() {
  return <RequireAccess process="analytics"><ProductionReportScreen /></RequireAccess>;
}

function ProductionReportScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const now = new Date();
  const picked = useAnalyticsRange(now);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [view, setView] = useState<'period' | 'days'>('period');
  const { production, query } = useProduction(isoDay(picked.from), isoDay(picked.to));
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  const range = rangeText(picked, language);
  const today = isoDay(now);
  const locale = language === 'zh' ? 'zh-CN' : 'en-GB';
  const bucketTitle = (bucket: Bucket) => bucketDate(bucket).toLocaleDateString(locale,
    bucket.month ? { month: 'long', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' });
  const openDay = (bucket: Bucket) => { setAnalyticsRange({ preset: 'custom', ...bucketRange(bucket) }); setView('period'); };

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.prod.title')} back={() => router.navigate('/analytics')} action={<ExportAction />} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <RangeButton range={picked} onPress={() => setRangeOpen(true)} />
        <SegmentedButtons value={view} onValueChange={(value) => setView(value as 'period' | 'days')} buttons={[
          { value: 'period', label: t('analytics.prod.period') },
          { value: 'days', label: `${t('analytics.prod.days')} · ${t('analytics.prod.byDay')}` },
        ]} />
        <ProductionState query={query}>
          {view === 'period' ? (
            <>
              <View style={f.card}>
                <View style={a.head}>
                  <Text style={[f.thText, f.colMain]}>{t('analytics.prod.headPeriod')}</Text>
                  <Text style={[f.thText, s.waste]}>{t('analytics.prod.waste')}</Text>
                  <Text style={[f.thText, s.kg]}>{t('analytics.prod.kgOut')}</Text>
                  <View style={a.chevron} />
                </View>
                {production.totals.map((made, index) => {
                  const name = t(`analytics.export.process.${made.process}`);
                  const line = madeText(made, t);
                  const waste = made.waste === null ? '—' : kgOf(made.waste);
                  return (
                    <Pressable key={made.process} accessibilityRole="button"
                      accessibilityLabel={`${name}, ${line}, ${t('analytics.prod.waste')} ${waste}, ${t('analytics.prod.kgOut')} ${kgOf(made.kgOut)}`}
                      onPress={() => router.push({ pathname: '/production-process', params: { process: made.process } } as Href)}
                      style={({ pressed }) => [a.row, index < production.totals.length - 1 && a.line, pressed && f.rowPressed]}>
                      <View style={f.colMain}>
                        <Text style={s.name} numberOfLines={1}>{name}</Text>
                        <Text style={a.muted} numberOfLines={1}>{line}</Text>
                      </View>
                      <Text style={[s.num, s.waste]}>{waste}</Text>
                      <Text style={[s.num, s.kg, s.bold]}>{kgOf(made.kgOut)}</Text>
                      <Text style={[a.muted, a.chevron]}>›</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={f.info}>{t('analytics.prod.note', { range })}</Text>
            </>
          ) : (
            <>
              <View style={f.card}>
                <View style={a.head}>
                  <Text style={[f.thText, f.colMain]}>{t('analytics.prod.headDays')}</Text>
                  <Text style={[f.thText, s.made]}>{t('analytics.prod.made')}</Text>
                  <Text style={[f.thText, s.kg]}>{t('analytics.prod.kgOut')}</Text>
                </View>
                {buckets(picked).map((bucket) => {
                  const made = bucketMade(production, bucket);
                  const soFar = bucket.from <= today && bucket.to >= today;
                  const title = bucketTitle(bucket);
                  const entries = made.reduce((total, row) => total + row.entries, 0);
                  return (
                    <View key={bucket.from} style={a.line}>
                      <Pressable accessibilityRole="button" accessibilityLabel={t('analytics.prod.openDay', { day: title })}
                        onPress={() => openDay(bucket)} style={({ pressed }) => [a.row, s.dayHead, pressed && f.rowPressed]}>
                        <Text style={[s.name, f.colMain]}>
                          {title}{soFar ? <Text style={s.soFar}>{`  ${t('analytics.prod.soFar')}`}</Text> : null}
                        </Text>
                        {made.length ? <Text style={a.muted}>{t('analytics.prod.entries', { n: entries })}</Text> : null}
                        <Text style={[a.muted, a.chevron]}>›</Text>
                      </Pressable>
                      {made.length ? made.map((row) => (
                        <View key={row.process} style={[a.row, s.dayLine]} accessible>
                          <Text style={[s.line, f.colMain]} numberOfLines={1}>{t(`analytics.export.process.${row.process}`)}</Text>
                          <Text style={[s.num, s.made]}>{shortText(row, t)}</Text>
                          <Text style={[s.num, s.kg]}>{kgOf(row.kgOut)}</Text>
                        </View>
                      )) : <Text style={[a.muted, s.none]}>{t('analytics.prod.none')}</Text>}
                    </View>
                  );
                })}
              </View>
              <Text style={f.info}>{t(buckets(picked)[0]?.month ? 'analytics.prod.monthNote' : 'analytics.prod.dayNote')}</Text>
            </>
          )}
        </ProductionState>
      </ScrollView>
      <RangeSheet visible={rangeOpen} range={picked} now={now} onClose={() => setRangeOpen(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  name: { color: c.fg, fontSize: 14, fontWeight: '600' },
  line: { color: c.fg, fontSize: 13 },
  num: { color: c.fg, fontSize: 13, fontVariant: ['tabular-nums'], textAlign: 'right' },
  bold: { fontWeight: '700' },
  waste: { width: 64 },
  made: { width: 76 },
  kg: { width: 76 },
  dayHead: { backgroundColor: c.screen },
  dayLine: { minHeight: 34, paddingLeft: 24 },
  soFar: { color: c.warnFg, fontSize: 12, fontWeight: '600' },
  none: { paddingHorizontal: 24, paddingVertical: 8 },
});
