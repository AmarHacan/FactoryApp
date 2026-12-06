import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { useStock } from '@/src/features/analytics/hooks';
import { countGroup, kgText, pipeSizes, pipeSizeText, type PipeGauge } from '@/src/features/analytics/stock-logic';
import { analyticsStyles as a, ShareBar, StockHeader, StockState } from '@/src/features/analytics/ui';
import { WithOpeningTag } from '@/src/features/opening/ui';
import { sizeBundleRow } from '@/src/features/pipe-making/pipe-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * Pipe inventory by pipe size (docs/42 FR-ANL-006, 011; AN-STOCK-PIPES): the grand total on top, then each size (largest
 * kg first) as one shaded line with its totals and a bar for its kg against the largest size, and its gauges under it.
 * Bundles outside the tolerance are counted on the gauge line ("{n} below" yellow, "{n} above" red). Tapping a gauge
 * shows its bundles in place. The figures are Pipe making › Inventory's.
 */
export default function StockPipesRoute() {
  return <RequireAccess process="analytics"><StockPipesScreen /></RequireAccess>;
}

function StockPipesScreen() {
  const router = useRouter();
  const { t } = useText();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const back = () => router.navigate(from === 'dashboard' ? '/analytics' : '/stock-report');
  const stock = useStock();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await stock.refetch(); } finally { setRefreshing(false); } };
  const bundles = stock.input.bundles;
  const sizes = pipeSizes(bundles, t);
  const pipes = sizes.reduce((n, size) => n + size.pipes, 0);
  const kg = sizes.reduce((n, size) => n + size.kgMilli, 0);

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.stage.pipes')} back={back} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={stock.loading} failed={stock.failed} retry={() => void stock.refetch()}>
          {bundles.length === 0 ? <View style={f.message}><Text style={f.messageText}>{t('analytics.empty')}</Text></View> : <>
            <View style={s.sum} accessible>
              <Sum value={countGroup(bundles.length)} label={t('analytics.sum.bundles')} />
              <Sum value={countGroup(pipes)} label={t('analytics.sum.pipes')} />
              <Sum value={kgText(kg)} label={t('analytics.sum.kg')} on />
            </View>
            <View style={f.card}>
              <View style={a.head}>
                <Text style={[f.thText, f.colMain]}>{t('analytics.col.sizeGauge')}</Text>
                <Text style={[f.thText, a.count]}>{t('pipe.ui.pipes')}</Text>
                <Text style={[f.thText, a.kg]}>{t('common.col.kg')}</Text>
                <View style={a.chevron} />
              </View>
              {sizes.map((size, sizeIndex) => (
                <View key={size.key}>
                  <View style={[a.row, a.line, s.sizeRow]} accessible
                    accessibilityLabel={`${size.code ?? t('pipe.noMold')}, ${size.pipes}, ${kgText(size.kgMilli)} kg`}>
                    <View style={f.colMain}>
                      <Text style={f.id}>{size.code ?? t('pipe.noMold')}
                        <Text style={a.muted}> {[pipeSizeText(size), t('analytics.bdl', { n: size.bundles })].filter(Boolean).join(' · ')}</Text>
                      </Text>
                      <ShareBar pct={size.bar} />
                    </View>
                    <Text style={[f.nv, f.nvBold, a.count]}>{countGroup(size.pipes)}</Text>
                    <Text style={[f.nv, f.nvBold, a.kg]}>{kgText(size.kgMilli)}</Text>
                    <View style={a.chevron} />
                  </View>
                  {size.gauges.map((gauge, index) => (
                    <GaugeRow key={gauge.size.key} gauge={gauge} last={sizeIndex === sizes.length - 1 && index === size.gauges.length - 1} />
                  ))}
                </View>
              ))}
            </View>
          </>}
        </StockState>
      </ScrollView>
    </View>
  );
}

function Sum({ value, label, on = false }: { value: string; label: string; on?: boolean }) {
  return (
    <View style={[s.sumCell, on && s.sumOn]}>
      <Text style={s.sumValue}>{value}</Text>
      <Text style={s.sumLabel}>{label}</Text>
    </View>
  );
}

/** A gauge under its size: bundles, below / above counts, pipes and kg; tapping shows its bundles, newest first. */
function GaugeRow({ gauge, last }: { gauge: PipeGauge; last: boolean }) {
  const { t } = useText();
  const [open, setOpen] = useState(false);
  const name = gauge.size.latest.gaugeName ?? t('pipe.noGauge');
  const label = `${name}, ${t('analytics.bdl', { n: gauge.size.bundles.length })}, ${gauge.pipes}, ${kgText(gauge.kgMilli)} kg`;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        accessibilityLabel={t('analytics.toggle', { label })}
        style={({ pressed }) => [a.row, (!last || open) && a.line, s.gauge, pressed && f.rowPressed]}>
        <Text style={[s.gaugeName, f.colMain]} numberOfLines={1}>
          {name}<Text style={a.muted}> · {t('analytics.bdl', { n: gauge.size.bundles.length })}</Text>
          {gauge.below > 0 ? <Text style={a.yellow}>  {t('pipe.size.below', { n: gauge.below })}</Text> : null}
          {gauge.above > 0 ? <Text style={a.red}>  {t('pipe.size.above', { n: gauge.above })}</Text> : null}
        </Text>
        <Text style={[f.nv, a.count]}>{countGroup(gauge.pipes)}</Text>
        <Text style={[f.nv, a.kg]}>{kgText(gauge.kgMilli)}</Text>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.outline} />
      </Pressable>
      {open ? gauge.size.bundles.map((bundle) => {
        const row = sizeBundleRow(bundle, t);
        const tone = row.tone === 'above' ? a.red : row.tone === 'below' ? a.yellow : null;
        return (
          <View key={bundle.id} style={[a.row, a.line, a.child]}>
            <View style={f.colMain}>
              <Text style={[f.id, tone]}>{row.id}</Text>
              <WithOpeningTag opening={bundle.isOpening}><Text style={a.muted}>{row.sub}</Text></WithOpeningTag>
            </View>
            <Text style={[f.nv, a.count, tone]}>{row.pipes}</Text>
            <Text style={[f.nv, a.kg, tone]}>{row.kg}</Text>
            <View style={a.chevron} />
          </View>
        );
      }) : null}
    </>
  );
}

const s = StyleSheet.create({
  sum: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' },
  sumCell: { alignItems: 'center', flex: 1, justifyContent: 'center', minHeight: 48, paddingVertical: 4 },
  sumOn: { backgroundColor: c.tonal },
  sumValue: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '700' },
  sumLabel: { color: c.muted, fontSize: 11 },
  sizeRow: { backgroundColor: c.screen },
  gauge: { minHeight: 40, paddingLeft: 20 },
  gaugeName: { color: c.fg, fontSize: 13.5 },
});
