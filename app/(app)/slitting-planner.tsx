import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, HelperText, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useGauges } from '@/src/features/gauges/hooks';
import { Dropdown } from '@/src/features/machines/ui';
import { useMolds } from '@/src/features/molds/hooks';
import { mm } from '@/src/features/molds/molds-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import {
  cutBlocks, emptyForm, fittingGauge, formProblem, gaugeRows, gaugeValue, leftOutLine, lineText, NO_SIZES, noGaugeLine, noPlanLine,
  notUsedLines, PIPE_LENGTH_M, planCoil, planTitle, resultsHeader, scrapLine, sizeLabel, thicknessOk, toleranceHint, usedLine,
  type PlannerForm, type PlanResult, type Size, type SizeGauge,
} from '@/src/features/slitting-planner/planner-logic';
import { formatDecimal } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useBackTo } from '@/src/lib/use-back-to';

/** FR-SPL-010: the last coil width, thickness, scrap min / max and tolerance stay on this phone. */
const STORAGE_KEY = 'slitting-planner:last';
const KEPT = ['width', 'thickness', 'scrapMin', 'scrapMax', 'tolerance'] as const;

/**
 * Slitting planner (docs/40 FR-SPL-002–011, 014; SP-PLAN-FORM, SP-PLAN-PIPE, SP-PLAN-BEST, SP-PLAN-MORE, SP-TOL-FORM,
 * SP-TOL-PLANS): an admin tool in Settings, not linked to any process. Coil width, measured thickness, the pipe needed
 * (size and gauge), scrap min / max and a weight tolerance for the other sizes; up to three plans. Reads the active
 * molds and gauges; saves nothing.
 */
export default function SlittingPlannerRoute() {
  return <RequireAccess process="slitting_planner"><SlittingPlannerScreen /></RequireAccess>;
}

function SlittingPlannerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const molds = useMolds();
  const gaugesQuery = useGauges();
  const [form, setForm] = useState<PlannerForm>(emptyForm);
  const [open, setOpen] = useState<'size' | 'gauge' | null>(null);
  const [result, setResult] = useState<PlanResult | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (!saved) return;
      const kept = JSON.parse(saved) as Partial<PlannerForm>;
      setForm((old) => ({ ...old, ...Object.fromEntries(KEPT.filter((key) => typeof kept[key] === 'string').map((key) => [key, kept[key]])) }));
    }).catch(() => undefined);
  }, []);

  const sizes: Size[] = useMemo(() => (molds.data ?? []).filter((mold) => mold.isActive)
    .map((mold) => ({ id: mold.id, code: mold.code, stripWidthMm: mold.stripWidthMm }))
    .sort((a, b) => Number(a.stripWidthMm) - Number(b.stripWidthMm)), [molds.data]);
  const gauges: SizeGauge[] = useMemo(() => (gaugesQuery.data ?? []).filter((gauge) => gauge.isActive)
    .map((gauge) => ({ id: gauge.id, moldId: gauge.moldId, name: gauge.name, fromMm: gauge.fromMm, toMm: gauge.toMm, minKg: gauge.minKg, maxKg: gauge.maxKg })),
  [gaugesQuery.data]);

  const size = sizes.find((item) => item.id === form.sizeId) ?? null;
  const ownGauges = size ? gauges.filter((gauge) => gauge.moldId === size.id) : [];
  const gauge = ownGauges.find((item) => item.id === form.gaugeId) ?? null;
  const needed = size && gauge ? { size, gauge } : null;
  const problem = formProblem(form, needed);
  const percent = Number(form.tolerance) || 0;
  const set = (patch: Partial<PlannerForm>) => setForm((old) => ({ ...old, ...patch }));
  // ← on the plans goes back to the form; on the form it goes to Settings. Phone back does the same (PIP-037).
  const back = result && needed ? () => setResult(null) : () => router.navigate('/settings');
  useBackTo(back);

  // The gauge whose limits take the thickness is picked for you (FR-SPL-004).
  const pick = (sizeId: string | null, thickness: string) => {
    const chosen = sizes.find((item) => item.id === sizeId);
    const fits = chosen ? fittingGauge(chosen, gauges.filter((g) => g.moldId === chosen.id), thickness) : null;
    return fits?.id ?? null;
  };

  const showPlans = () => {
    if (problem || !needed) return;
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, form[key]])))).catch(() => undefined);
    setResult(planCoil({ width: form.width, thickness: form.thickness, neededSize: needed.size, neededGauge: needed.gauge, sizes, gauges,
      scrapMin: Number(form.scrapMin), scrapMax: Number(form.scrapMax), percent }));
  };

  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (result && needed) {
    const scrapMin = Number(form.scrapMin);
    const scrapMax = Number(form.scrapMax);
    const leftOut = leftOutLine(result, needed.size);
    const notUsed = notUsedLines(result, form.thickness);
    return (
      <View style={f.screen}>
        {header(`Plans · ${formatDecimal(form.width)} × ${mm(form.thickness)}`)}
        <ScrollView contentContainerStyle={s.body}>
          <Text style={f.info}>{resultsHeader(needed.size, needed.gauge, scrapMin, scrapMax, percent)}</Text>
          {result.plans.length === 0 ? <Text style={s.warn}>{noPlanLine(scrapMin, scrapMax)}</Text> : null}
          {result.plans.map((plan, index) => (
            <View key={planTitle(index)} style={[f.card, s.plan]}>
              <View style={s.planHead}>
                <Text style={s.planTitle}>{planTitle(index)}</Text>
                {plan.leastScrap ? <Text style={[s.chip, s.chipOk]}>least scrap</Text> : null}
                <View style={f.flex} />
                <Text style={s.scrap}>{scrapLine(plan, form.width)}</Text>
              </View>
              <View style={s.bar} accessibilityLabel={`Cut: ${plan.lines.map((line) => `${line.count} × ${mm(line.size.stripWidthMm)} mm`).join(', ')}`}>
                {cutBlocks(plan, form.width).map((block, i) => (
                  <View key={i} style={[s.block, block.scrap ? s.blockScrap : null, { flex: block.share }]}>
                    {block.scrap ? null : <Text style={s.blockText} numberOfLines={1}>{block.label}</Text>}
                  </View>
                ))}
              </View>
              {plan.lines.map((line) => {
                const text = lineText(line, form.thickness, percent);
                return (
                  <View key={line.size.id} style={s.line}>
                    <View style={s.lineHead}>
                      <Text style={s.lineTitle}>{text.title}</Text>
                      {line.needed ? <Text style={[s.chip, s.chipNeeded]}>needed</Text> : null}
                      {line.inTolerance ? <Text style={[s.chip, s.chipWarn]}>in tolerance</Text> : null}
                    </View>
                    <Text style={s.weight}>{text.weight}</Text>
                    {text.working.map((row) => <Text key={row} style={s.working}>{row}</Text>)}
                  </View>
                );
              })}
              <Text style={f.small}>{usedLine(plan, form.width)}</Text>
            </View>
          ))}
          {leftOut ? (
            <View style={[f.card, s.plan]}>
              <Text style={s.planTitle}>Left out: scrap over {scrapMax} mm</Text>
              <Text style={f.small}>{leftOut}</Text>
            </View>
          ) : null}
          {notUsed.length > 0 ? (
            <View style={[f.card, s.plan]}>
              <Text style={s.planTitle}>Not used for {mm(form.thickness)} mm</Text>
              {notUsed.map((row) => (
                <View key={row.title}><Text style={s.lineTitle}>{row.title}</Text><Text style={f.small}>{row.sub}</Text></View>
              ))}
            </View>
          ) : null}
        </ScrollView>
        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          <Button mode="outlined" onPress={() => setResult(null)} contentStyle={f.btn} style={f.btnShape}>Change coil or pipe</Button>
        </View>
      </View>
    );
  }

  const loading = molds.isLoading || gaugesQuery.isLoading;
  const failed = molds.isError || gaugesQuery.isError;
  const noSizes = !loading && !failed && (sizes.length === 0 || gauges.length === 0);
  const rows = size ? gaugeRows(size, ownGauges, form.thickness) : [];
  const example = size ? sizes.filter((other) => other.id !== size.id).map((other) => ({ size: other, gauge: gauges.find((g) => g.moldId === other.id) }))
    .find((item): item is { size: Size; gauge: SizeGauge } => Boolean(item.gauge)) ?? null : null;

  return (
    <View style={f.screen}>
      {header('Planner')}
      {loading ? <View style={f.message}><ActivityIndicator color={c.primary} /></View> : failed ? (
        <View style={f.message}>
          <Text style={f.messageText}>Couldn&apos;t load the sizes. Check your connection.</Text>
          <Button mode="outlined" onPress={() => { void molds.refetch(); void gaugesQuery.refetch(); }}>Retry</Button>
        </View>
      ) : noSizes ? <View style={f.message}><Text style={f.messageText}>{NO_SIZES}</Text></View> : (
        <KeyboardAvoidingView style={f.flex} behavior="padding">
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <TextInput mode="outlined" label="Coil width (mm)" value={form.width} onChangeText={(width) => set({ width })} keyboardType="decimal-pad" style={s.input} />
            <TextInput mode="outlined" label="Coil thickness, measured (mm)" value={form.thickness} keyboardType="decimal-pad" style={s.input}
              onChangeText={(thickness) => set({ thickness, gaugeId: pick(form.sizeId, thickness) ?? form.gaugeId })} />
            <Dropdown label="Pipe size you need" open={open === 'size'} onToggle={() => setOpen(open === 'size' ? null : 'size')}
              value={size ? `${sizeLabel(size)} · ${mm(size.stripWidthMm)} mm strip` : 'Choose'}
              options={sizes.map((item) => ({ id: item.id, title: item.code,
                sub: `${mm(item.stripWidthMm)} mm strip · ${gauges.filter((g) => g.moldId === item.id).length} gauges` }))}
              selectedId={form.sizeId} onPick={(sizeId) => { set({ sizeId, gaugeId: pick(sizeId, form.thickness) }); setOpen(null); }} />
            {size ? (
              <Dropdown label="Gauge" open={open === 'gauge'} onToggle={() => setOpen(open === 'gauge' ? null : 'gauge')}
                value={gauge ? gaugeValue(gauge, form.thickness) : 'Choose'}
                options={rows.map((row) => ({ id: row.gauge.id, title: row.gauge.name, sub: [row.limits, row.status].filter(Boolean).join(' · '),
                  disabled: !row.pickable }))}
                selectedId={form.gaugeId} onPick={(gaugeId) => { set({ gaugeId }); setOpen(null); }} />
            ) : null}
            {size && thicknessOk(form.thickness) && !fittingGauge(size, ownGauges, form.thickness)
              ? <HelperText type="error" visible>{noGaugeLine(size, form.thickness)}</HelperText> : null}
            <View style={s.row}>
              <TextInput mode="outlined" label="Scrap min (mm)" value={form.scrapMin} onChangeText={(scrapMin) => set({ scrapMin })}
                keyboardType="number-pad" style={[s.input, f.flex]} />
              <TextInput mode="outlined" label="Scrap max (mm)" value={form.scrapMax} onChangeText={(scrapMax) => set({ scrapMax })}
                keyboardType="number-pad" style={[s.input, f.flex]} />
            </View>
            <TextInput mode="outlined" label="Gauge weight tolerance (%)" value={form.tolerance} onChangeText={(tolerance) => set({ tolerance })}
              keyboardType="decimal-pad" style={s.input} />
            {size ? <HelperText type="info" visible>{toleranceHint(percent, size, example)}</HelperText> : null}
            <Text style={f.info}>Weight checked per 20 ft pipe ({PIPE_LENGTH_M} m)</Text>
          </ScrollView>
          <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
            <Button mode="contained" disabled={problem !== null} onPress={showPlans} contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {problem ?? 'Show plans'}
            </Button>
          </View>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  input: { backgroundColor: c.surface },
  row: { flexDirection: 'row', gap: 8 },
  warn: { color: c.warnFg, fontSize: 14, fontWeight: '600' },
  plan: { gap: 8, padding: 12 },
  planHead: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  planTitle: { color: c.fg, fontSize: 15, fontWeight: '700' },
  scrap: { color: c.fg, fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '600' },
  chip: { borderRadius: 8, fontSize: 11, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 },
  chipOk: { backgroundColor: c.okBg, color: c.ok },
  chipNeeded: { backgroundColor: c.tonal, color: c.onTonal },
  chipWarn: { backgroundColor: c.warnBg, color: c.warnFg },
  bar: { borderColor: c.line, borderRadius: 6, borderWidth: 1, flexDirection: 'row', height: 26, overflow: 'hidden' },
  block: { alignItems: 'center', backgroundColor: c.newBg, borderRightColor: c.surface, borderRightWidth: 1, justifyContent: 'center' },
  blockScrap: { backgroundColor: c.warnBg },
  blockText: { color: c.onTonal, fontSize: 9, fontWeight: '600' },
  line: { borderTopColor: c.soft, borderTopWidth: 1, gap: 1, paddingTop: 6 },
  lineHead: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  lineTitle: { color: c.fg, fontSize: 14, fontWeight: '600' },
  weight: { color: c.ok, fontSize: 13, fontVariant: ['tabular-nums'] },
  working: { color: c.muted, fontFamily: 'monospace', fontSize: 11 },
});
