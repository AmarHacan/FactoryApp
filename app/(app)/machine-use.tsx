import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { machineUse, runPct } from '@/src/features/analytics/chart-logic';
import { useMachines, useRangeTotals } from '@/src/features/analytics/hooks';
import { rangeHours, rangeText, rangeWindow } from '@/src/features/analytics/range-logic';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import { analyticsStyles as a, ShareBar, StockHeader, StockState } from '@/src/features/analytics/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

const hoursText = (hours: number) => String(Math.round(hours));

/**
 * Machine use (docs/42 FR-ANL-013, 018; AN-MACHINES; ANL-002, ANL-004): hours each pipe making machine ran in the
 * dashboard's range (this month by default) against all the hours of the range up to now (24 a day, decision 6), busiest
 * first, with the mold and gauge on it now. Read only.
 */
export default function MachineUseRoute() {
  return <RequireAccess process="analytics"><MachineUseScreen /></RequireAccess>;
}

function MachineUseScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const now = new Date();
  const picked = useAnalyticsRange(now);
  const machines = useMachines();
  // Hours summed on the server (ANL-006).
  const current = useRangeTotals(rangeWindow(picked));
  const queries = [machines, current.query];
  const [refreshing, setRefreshing] = useState(false);
  const refetch = () => Promise.all(queries.map((query) => query.refetch()));
  const onRefresh = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  const range = rangeText(picked, language);
  const rows = machineUse(machines.data ?? [], current.totals.machineHours);
  const since = rangeHours(picked, now);
  const total = rows.reduce((n, row) => n + row.hours, 0);
  const average = rows.length ? runPct(total / rows.length, since) : 0;

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.machines.title', { range })} back={() => router.navigate('/analytics')} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={queries.some((query) => query.isLoading)} failed={queries.some((query) => query.isError)} retry={() => void refetch()}>
          <View style={s.kpi} accessible>
            <Summary value={t('analytics.machines.hours', { h: hoursText(total) })} label={t('analytics.machines.running')} />
            <Summary value={String(rows.length)} label={t('analytics.machines.count')} />
            <Summary value={`${average}%`} label={t('analytics.machines.average')} />
          </View>
          <View style={f.card}>
            <View style={a.head}>
              <Text style={[f.thText, f.colMain]}>{t('analytics.machines.head', { h: hoursText(since), range })}</Text>
            </View>
            {rows.length === 0 ? <View style={f.message}><Text style={f.messageText}>{t('analytics.empty')}</Text></View> : null}
            {rows.map((row, index) => {
              const pct = runPct(row.hours, since);
              const setup = row.mold ? [row.mold, row.gauge].filter(Boolean).join(' · ') : t('analytics.machines.noMold');
              return (
                <View key={row.id} accessible style={[a.row, index < rows.length - 1 && a.line]}
                  accessibilityLabel={`${row.name}, ${setup}, ${t('analytics.machines.hours', { h: hoursText(row.hours) })}, ${pct}%`}>
                  <View style={f.colMain}>
                    <Text style={s.name} numberOfLines={1}>{row.name}<Text style={a.muted}>{`  ${setup}`}</Text></Text>
                    <ShareBar pct={pct} />
                  </View>
                  <View style={s.right}>
                    <Text style={[f.nv, f.nvBold]}>{t('analytics.machines.hours', { h: hoursText(row.hours) })}</Text>
                    <Text style={a.muted}>{`${pct}%`}</Text>
                  </View>
                </View>
              );
            })}
          </View>
          <Text style={[a.muted, s.note]}>{t('analytics.machines.note')}</Text>
        </StockState>
      </ScrollView>
    </View>
  );
}

function Summary({ value, label }: { value: string; label: string }) {
  return (
    <View style={s.summary}>
      <Text style={s.kpiValue}>{value}</Text>
      <Text style={s.kpiLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  kpi: { backgroundColor: c.tonal, borderRadius: 12, flexDirection: 'row', gap: 10, padding: 14 },
  summary: { flex: 1, gap: 2 },
  kpiLabel: { color: c.onTonal, fontSize: 12.5 },
  kpiValue: { color: c.onTonal, fontSize: 20, fontVariant: ['tabular-nums'], fontWeight: '700' },
  name: { color: c.fg, fontSize: 14, fontWeight: '600' },
  right: { alignItems: 'flex-end', gap: 2, width: 64 },
  note: { paddingHorizontal: 2 },
});
