import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Chip, Menu, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { RequireAccess } from '@/src/features/access/guards';
import {
  coilSize, coilSizes, coilTotals, filterCoils, lossLevel, NO_COIL_FILTER, type CoilFilter, type CoilYield,
} from '@/src/features/analytics/coil-yield-logic';
import { useCoilYield } from '@/src/features/analytics/hooks';
import { isoDay } from '@/src/features/analytics/production-logic';
import { rangeText } from '@/src/features/analytics/range-logic';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import { kgText } from '@/src/features/analytics/stock-logic';
import { analyticsStyles as a, StockHeader, StockState } from '@/src/features/analytics/ui';
import { pctText } from '@/src/features/analytics/yield-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { countText } from '@/src/i18n/text';
import { useText } from '@/src/i18n/language';

/**
 * Coil yield (docs/42 FR-ANL-041; YC-LIST; ANL-011): one row per HR coil received in the dashboard's range, where it is
 * now, kg received and % lost so far, highest loss first (red above 8%, amber above 7%). Sum bar on top; chips Finished,
 * In progress and Size. Tap a coil for its steps (YC-COIL). Read only; traced and summed on the server.
 */
export default function CoilYieldRoute() {
  return <RequireAccess process="analytics"><CoilYieldScreen /></RequireAccess>;
}

function CoilYieldScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const picked = useAnalyticsRange(new Date());
  const { coils, openingItems, query } = useCoilYield(isoDay(picked.from), isoDay(picked.to));
  const [filter, setFilter] = useState<CoilFilter>(NO_COIL_FILTER);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };

  const range = rangeText(picked, language);
  const shown = filterCoils(coils, filter);
  const total = coilTotals(coils);
  const sizes = coilSizes(coils);
  const toggle = (state: CoilFilter['state']) => setFilter({ ...filter, state: filter.state === state ? null : state });

  return (
    <View style={f.screen}>
      <StockHeader title={t('analytics.coilYield.title', { range })} back={() => router.navigate('/analytics')} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={query.isLoading} failed={query.isError} retry={() => void query.refetch()}>
          <View style={s.sum} accessible>
            <Text style={s.sumMain}>{t('analytics.coilYield.sum', { n: total.coils, kg: kgText(total.receivedMilli) })}</Text>
            <Text style={s.sumSub}>
              {t('analytics.coilYield.sumPipes', { kg: kgText(total.pipesMilli), pct: total.lostPct === null ? '–' : pctText(total.lostPct) })}
            </Text>
          </View>
          <View style={s.chips}>
            <Chip compact selected={filter.state === 'finished'} showSelectedCheck={false} style={[s.chip, filter.state === 'finished' && s.on]}
              onPress={() => toggle('finished')}>{t('analytics.coilYield.finished')}</Chip>
            <Chip compact selected={filter.state === 'in_progress'} showSelectedCheck={false} style={[s.chip, filter.state === 'in_progress' && s.on]}
              onPress={() => toggle('in_progress')}>{t('analytics.coilYield.inProgress')}</Chip>
            <Menu visible={sizeOpen} onDismiss={() => setSizeOpen(false)}
              anchor={<Chip compact icon="chevron-down" selected={filter.size !== null} showSelectedCheck={false}
                style={[s.chip, filter.size !== null && s.on]} onPress={() => setSizeOpen(true)}
                accessibilityLabel={t('analytics.coilYield.pickSize')}>{filter.size ?? t('analytics.coilYield.allSizes')}</Chip>}>
              <Menu.Item title={t('analytics.coilYield.allSizes')} onPress={() => { setFilter({ ...filter, size: null }); setSizeOpen(false); }} />
              {sizes.map((size) => (
                <Menu.Item key={size} title={size} onPress={() => { setFilter({ ...filter, size }); setSizeOpen(false); }} />
              ))}
            </Menu>
          </View>
          <View style={f.card}>
            <View style={a.head}>
              <Text style={[f.thText, f.colMain]}>{t('analytics.coilYield.headCoil')}</Text>
              <Text style={[f.thText, s.kg]}>{t('analytics.coilYield.headReceived')}</Text>
              <Text style={[f.thText, s.pct]}>{t('analytics.coilYield.headLost')}</Text>
              <View style={a.chevron} />
            </View>
            {shown.length === 0 ? (
              <Text style={[a.muted, s.empty]}>{coils.length === 0 ? t('analytics.coilYield.empty', { range }) : t('analytics.coilYield.noMatch')}</Text>
            ) : shown.map((coil, index) => (
              <CoilRow key={coil.id} coil={coil} line={index < shown.length - 1}
                onPress={() => router.push({ pathname: '/coil-yield-coil', params: { id: coil.id } } as Href)} />
            ))}
          </View>
          <Text style={[a.muted, s.note]}>{t('analytics.coilYield.note')}</Text>
          {openingItems > 0 ? <Text style={[a.muted, s.note]}>{countText(t, 'analytics.coilYield.opening', openingItems)}</Text> : null}
        </StockState>
      </ScrollView>
    </View>
  );
}

/** "2.50 × 1250 · at Pipe making", "finished" or "not started". */
function useCoilNow() {
  const { t } = useText();
  return (coil: CoilYield) => (coil.state === 'in_progress' && coil.at
    ? t('analytics.coilYield.at', { step: t(`analytics.yield.process.${coil.at}`) })
    : t(`analytics.coilYield.state.${coil.state === 'not_started' ? 'not_started' : 'finished'}`));
}

function CoilRow({ coil, line, onPress }: { coil: CoilYield; line: boolean; onPress: () => void }) {
  const now = useCoilNow();
  const level = lossLevel(coil.lostPct);
  const pct = coil.lostPct === null ? '—' : `${pctText(coil.lostPct)}%`;
  const sub = `${coilSize(coil)} · ${now(coil)}`;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} accessibilityLabel={`${coil.code}, ${sub}, ${kgText(coil.receivedMilli)} kg, ${pct}`}
      style={({ pressed }) => [a.row, line && a.line, pressed && s.pressed]}>
      <View style={f.colMain}>
        <Text style={s.code} numberOfLines={1}>{coil.code}</Text>
        <Text style={a.muted} numberOfLines={1}>{sub}</Text>
      </View>
      <Text style={[f.nv, s.kg]}>{kgText(coil.receivedMilli)}</Text>
      <Text style={[f.nv, f.nvBold, s.pct, level === 'red' && a.red, level === 'amber' && a.yellow]}>{pct}</Text>
      <MaterialCommunityIcons name="chevron-right" size={18} color={c.outline} style={a.chevron} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  sum: { backgroundColor: c.tonal, borderRadius: 12, gap: 2, padding: 14 },
  sumMain: { color: c.onTonal, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '700' },
  sumSub: { color: c.onTonal, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: c.surface },
  on: { backgroundColor: c.tonal },
  code: { color: c.fg, fontSize: 14, fontWeight: '600' },
  kg: { textAlign: 'right', width: 72 },
  pct: { textAlign: 'right', width: 52 },
  empty: { padding: 12 },
  note: { paddingHorizontal: 2 },
  pressed: { backgroundColor: c.newBg },
});
