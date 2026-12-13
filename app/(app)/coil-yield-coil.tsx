import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { RequireAccess } from '@/src/features/access/guards';
import { coilSize, reachedSteps, STAGE_STEP, type CoilStep, type CoilYield } from '@/src/features/analytics/coil-yield-logic';
import { useCoilYield } from '@/src/features/analytics/hooks';
import { isoDay } from '@/src/features/analytics/production-logic';
import { useAnalyticsRange } from '@/src/features/analytics/range-store';
import { kgText, share } from '@/src/features/analytics/stock-logic';
import { analyticsStyles as a, StockHeader, StockState } from '@/src/features/analytics/ui';
import { pctText } from '@/src/features/analytics/yield-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';

/**
 * One coil (docs/42 FR-ANL-042, 043; YC-COIL; ANL-011): received date, size and kg; pipes, still in process and lost
 * (they add up to the kg received); one bar per step with kg in → out, waste (scrap for Pipe making), weight difference
 * and % lost, scaled to the largest step loss (amber); pipes by size × gauge and still in process by stage. Read only.
 * The coil comes from the list's answer for the same range (one server call, cached).
 */
export default function CoilYieldCoilRoute() {
  return <RequireAccess process="analytics"><CoilYieldCoilScreen /></RequireAccess>;
}

const pctOf = (part: number, whole: number) => (whole > 0 ? pctText(part / whole) : '–');

function CoilYieldCoilScreen() {
  const router = useRouter();
  const { t } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const picked = useAnalyticsRange(new Date());
  const { coils, query } = useCoilYield(isoDay(picked.from), isoDay(picked.to));
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  const coil = coils.find((item) => item.id === id);

  return (
    <View style={f.screen}>
      <StockHeader title={coil?.code ?? t('analytics.report.coilYield')} back={() => router.navigate('/coil-yield')} />
      <ScrollView contentContainerStyle={a.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <StockState loading={query.isLoading} failed={query.isError} retry={() => void query.refetch()}>
          {coil ? <CoilBody coil={coil} /> : <Text style={a.muted}>{t('analytics.coilYield.notFound')}</Text>}
        </StockState>
      </ScrollView>
    </View>
  );
}

function CoilBody({ coil }: { coil: CoilYield }) {
  const { t, language } = useText();
  const date = new Date(`${coil.receivedOn}T12:00:00`);
  const received = date.toLocaleDateString(language === 'zh' ? 'zh-CN' : 'en-GB', { day: 'numeric', month: 'short' });
  const { steps, maxLost } = reachedSteps(coil);
  const pipeStep = coil.steps.find((step) => step.step === 'pipe_making');
  const stripsOut = coil.steps.find((step) => step.step === 'small_slitting')?.outMilli ?? 0;
  const lostParts = steps.flatMap((step) => (step.wasteMilli && step.diffMilli !== 0 ? [step.wasteMilli, step.diffMilli]
    : step.wasteMilli ? [step.wasteMilli] : [step.lostMilli])).filter((kg) => kg !== 0);

  return (
    <>
      <View style={s.top} accessible>
        <Text style={s.topLabel}>{t('analytics.coilYield.received', { date: received, size: coilSize(coil) })}</Text>
        <Text style={s.topValue}>{t('analytics.kg', { kg: kgText(coil.receivedMilli) })}</Text>
        <Text style={s.topLabel}>{t('analytics.coilYield.counts', { slit: coil.slitCoils, strips: coil.strips })}</Text>
      </View>
      <View style={s.figures}>
        <Figure text={t('analytics.coilYield.pipesKg', { kg: kgText(coil.pipesMilli), pct: pctOf(coil.pipesMilli, coil.receivedMilli) })} />
        <Figure text={t('analytics.coilYield.holdKg', { kg: kgText(coil.holdMilli) })} />
        <Figure text={t('analytics.coilYield.lostKg', { kg: kgText(coil.lostMilli), pct: pctOf(coil.lostMilli, coil.receivedMilli) })} />
      </View>

      <View style={f.card}>
        <View style={a.head}><Text style={[f.thText, f.colMain]}>{t('analytics.coilYield.stepsHead')}</Text></View>
        {steps.length === 0 ? <Text style={[a.muted, s.pad]}>{t('analytics.coilYield.notStarted')}</Text> : steps.map((step, index) => (
          <StepRow key={step.step} step={step} amber={step.lostMilli === maxLost && maxLost > 0} maxLost={maxLost} line={index < steps.length - 1} />
        ))}
      </View>
      {lostParts.length > 0 ? (
        <Text style={[a.muted, s.note]}>
          {t('analytics.coilYield.sumLine', { steps: lostParts.map((kg) => (kg < 0 ? `(${kgText(kg)})` : kgText(kg))).join(' + '), kg: kgText(coil.lostMilli) })}
        </Text>
      ) : null}
      {pipeStep && pipeStep.inMilli > 0 ? (
        <Text style={[a.muted, s.note]}>{t('analytics.coilYield.pipeNote', { used: kgText(pipeStep.inMilli), strips: kgText(stripsOut) })}</Text>
      ) : null}

      <View style={f.card}>
        <View style={a.head}><Text style={[f.thText, f.colMain]}>{t('analytics.coilYield.pipesHead')}</Text></View>
        {coil.pipes.length === 0 ? <Text style={[a.muted, s.pad]}>{t('analytics.coilYield.noPipes')}</Text> : coil.pipes.map((pipe, index) => (
          <View key={`${pipe.moldCode}|${pipe.gaugeName}`} style={[a.row, index < coil.pipes.length - 1 && a.line]} accessible>
            <View style={f.colMain}>
              <Text style={s.name} numberOfLines={1}>
                {`${pipe.moldCode ?? t('analytics.coilYield.noSize')} · ${pipe.gaugeName ?? t('analytics.coilYield.noGauge')}`}
              </Text>
              <Text style={a.muted}>{t('analytics.coilYield.pipesLine', { pipes: pipe.pipes.toLocaleString('en-US') })}</Text>
            </View>
            <Text style={[f.nv, f.nvBold]}>{kgText(pipe.kgMilli)}</Text>
          </View>
        ))}
      </View>

      <View style={f.card}>
        <View style={a.head}><Text style={[f.thText, f.colMain]}>{t('analytics.coilYield.holdHead')}</Text></View>
        {coil.hold.length === 0 ? <Text style={[a.muted, s.pad]}>{t('analytics.coilYield.nothingHeld')}</Text> : coil.hold.map((hold, index) => (
          <View key={`${hold.stage}|${hold.machine ?? ''}`} style={[a.row, index < coil.hold.length - 1 && a.line]} accessible>
            <View style={f.colMain}>
              <Text style={s.name} numberOfLines={1}>{t(`analytics.coilYield.hold.${hold.stage}`, { n: hold.count, machine: hold.machine ?? '–' })}</Text>
              <Text style={a.muted}>{t(`analytics.yield.process.${STAGE_STEP[hold.stage]}`)}</Text>
            </View>
            <Text style={[f.nv, f.nvBold]}>{kgText(hold.kgMilli)}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

function Figure({ text }: { text: string }) {
  return <View style={s.figure}><Text style={s.figureText}>{text}</Text></View>;
}

/** One step: name and kg in → out; lost kg; % of the step's in · waste (+ difference); a bar scaled to the largest loss. */
function StepRow({ step, amber, maxLost, line }: { step: CoilStep; amber: boolean; maxLost: number; line: boolean }) {
  const { t } = useText();
  const name = t(`analytics.yield.process.${step.step}`);
  const waste = step.wasteMilli === null ? t('analytics.yield.noWaste')
    : t(step.step === 'pipe_making' ? 'analytics.coilYield.scrap' : 'analytics.yield.waste', { kg: kgText(step.wasteMilli) });
  const detail = step.wasteMilli === null || step.diffMilli === 0 ? waste
    : t(step.diffMilli > 0 ? 'analytics.coilYield.plus' : 'analytics.coilYield.minus', { waste, kg: kgText(Math.abs(step.diffMilli)) });
  const flow = `${kgText(step.inMilli)} → ${kgText(step.outMilli)}`;
  const pct = `${pctOf(step.lostMilli, step.inMilli)}%`;
  return (
    <View style={[a.row, line && a.line]} accessible accessibilityLabel={`${name}, ${flow}, ${t('analytics.kg', { kg: kgText(step.lostMilli) })}, ${pct}, ${detail}`}>
      <View style={f.colMain}>
        <Text style={s.name} numberOfLines={1}>{name}</Text>
        <Text style={a.muted} numberOfLines={1}>{flow}</Text>
        <View style={s.track}><View style={[s.fill, amber && s.amber, { width: `${share(Math.max(0, step.lostMilli), maxLost)}%` }]} /></View>
      </View>
      <View style={s.right}>
        <Text style={[f.nv, f.nvBold]}>{t('analytics.kg', { kg: kgText(step.lostMilli) })}</Text>
        <Text style={a.muted} numberOfLines={1}>{`${pct} · ${detail}`}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  top: { backgroundColor: c.tonal, borderRadius: 12, gap: 2, padding: 14 },
  topLabel: { color: c.onTonal, fontSize: 12.5 },
  topValue: { color: c.onTonal, fontSize: 24, fontVariant: ['tabular-nums'], fontWeight: '700' },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  figure: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, flexBasis: '30%', flexGrow: 1, padding: 10 },
  figureText: { color: c.fg, fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '600' },
  name: { color: c.fg, fontSize: 14, fontWeight: '600' },
  right: { alignItems: 'flex-end', gap: 2, maxWidth: '50%' },
  track: { backgroundColor: c.soft, borderRadius: 3, height: 6, marginTop: 4, overflow: 'hidden' },
  fill: { backgroundColor: c.primary, height: 6 },
  amber: { backgroundColor: c.warnFg },
  pad: { padding: 12 },
  note: { paddingHorizontal: 2 },
});
