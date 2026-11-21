import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDateTime } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { useWashingRuns } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import { formatDiff, formatDuration, formatMilli, formatPercent, hhmm, storedToMilli } from '@/src/features/washing/washing-math';

/** FR-WSH-007/011: the wash (tank load), its coils and their before/after weights. No Finish button. */
export default function WashingRunScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; notice?: string }>();
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);
  // Keep "In the tank" current while the screen is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const run = (runs.data ?? []).find((item) => item.id === params.id);
  const back = () => router.navigate('/washing');

  if (runs.isLoading || runs.isError || !run) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.BackAction onPress={back} />
          <Appbar.Content title="Wash" titleStyle={f.title} />
        </Appbar.Header>
        <View style={[f.message, s.center]}>
          {runs.isLoading ? <ActivityIndicator /> : <>
            <Text style={f.messageText}>Couldn&apos;t load this wash. Check your connection.</Text>
            <Button mode="outlined" onPress={() => void runs.refetch()}>Retry</Button>
          </>}
        </View>
      </View>
    );
  }

  const inWashing = run.status === 'in_washing';
  const started = new Date(run.startedAt);
  const weighed = run.coils.filter((coil) => coil.weightAfterKg !== null);
  const remaining = run.coils.filter((coil) => coil.weightAfterKg === null);
  const before = run.coils.reduce((sum, coil) => sum + storedToMilli(coil.weightBeforeKg), 0);
  const after = weighed.reduce((sum, coil) => sum + storedToMilli(coil.weightAfterKg ?? '0'), 0);
  const pill = inWashing ? (weighed.length ? `${weighed.length} of ${run.coils.length} washed` : 'In washing') : 'Finished';

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={run.reference ? `Wash ${run.reference}` : 'Wash'} titleStyle={f.title} />
        <View style={s.pill}><StatusLine dot={inWashing ? c.primary : c.outline} text={pill} /></View>
      </Appbar.Header>
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 24 + (inWashing ? 0 : insets.bottom) }]}>
        <View style={s.time}>
          <View><Text style={f.small}>Started</Text><Text style={s.timeValue}>{formatDateTime(run.startedAt)}</Text></View>
          <View style={s.timeRight}>
            <Text style={f.small}>{inWashing ? 'In the tank' : 'Last coil out'}</Text>
            <Text style={s.timeValue}>{inWashing ? formatDuration(now - started.getTime()) : hhmm(new Date(run.finishedAt ?? run.startedAt))}</Text>
          </View>
        </View>

        <View>
          <View style={[f.grid, f.th]}>
            <Text style={[f.thText, f.colMain]}>Coil · status</Text>
            <Text style={[f.thText, f.right, s.colKg]}>Before</Text>
            <Text style={[f.thText, f.right, s.colKg]}>After</Text>
            <Text style={[f.thText, f.right, s.colDiff]}>Diff</Text>
          </View>
          {run.coils.map((coil, index) => {
            const done = coil.weightAfterKg !== null;
            const diff = done ? storedToMilli(coil.weightAfterKg ?? '0') - storedToMilli(coil.weightBeforeKg) : null;
            const outAt = coil.outAt ? new Date(coil.outAt) : null;
            return (
              <View key={coil.id} style={[f.grid, f.row, index === run.coils.length - 1 ? f.rowLast : null]} accessible
                accessibilityLabel={`${coil.childCode}, ${done ? `washed at ${outAt ? hhmm(outAt) : ''}` : 'in washing'}, before ${formatMilli(storedToMilli(coil.weightBeforeKg))} kilograms${done ? `, after ${formatMilli(storedToMilli(coil.weightAfterKg ?? '0'))}` : ''}`}>
                <View style={f.colMain}>
                  <Text style={f.id} numberOfLines={1}>{coil.childCode}</Text>
                  <StatusLine dot={done ? c.ok : c.primary} text={done && outAt ? `Washed · ${hhmm(outAt)} · ${formatDuration(outAt.getTime() - started.getTime())}` : 'In washing'} />
                </View>
                <Text style={[f.nv, f.right, s.colKg]}>{formatMilli(storedToMilli(coil.weightBeforeKg))}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{done ? formatMilli(storedToMilli(coil.weightAfterKg ?? '0')) : '–'}</Text>
                <Text style={[s.diff, f.right, s.colDiff, diff !== null && diff > 0 ? s.heavier : null]}>{diff === null ? '–' : formatDiff(diff)}</Text>
              </View>
            );
          })}
        </View>

        {inWashing ? (
          <>
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>Coils</Text><Text style={f.dd}>{weighed.length} of {run.coils.length} washed · {formatMilli(before)} kg before</Text></View>
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Still in the tank</Text><Text style={f.dd}>{remaining.map((coil) => coil.childCode).join(', ')}</Text></View>
            </View>
            <Text style={f.info}>Weigh each coil as it comes out. Coils can be saved one at a time or all together; the wash finishes when the last one is saved.</Text>
          </>
        ) : (
          <View style={f.card}>
            <View style={f.dl}><Text style={f.dt}>Before washing</Text><Text style={f.dd}>{formatMilli(before)} kg</Text></View>
            <View style={f.dl}><Text style={f.dt}>After washing</Text><Text style={f.dd}>{formatMilli(after)} kg</Text></View>
            <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Difference</Text><Text style={f.dd}>{formatDiff(after - before)} kg ({formatPercent(after - before, before)})</Text></View>
          </View>
        )}
        {run.remarks ? <Text style={f.info}>Remarks: {run.remarks}</Text> : null}
      </ScrollView>

      {inWashing ? (
        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          <Button mode="contained" icon="scale" contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}
            onPress={() => router.push({ pathname: '/washing-weigh', params: { id: run.id } })}>Weigh coils</Button>
        </View>
      ) : null}

      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4500} style={f.toastOk}
          wrapperStyle={{ bottom: (inWashing ? 84 : 8) + insets.bottom }}>
          {toast ?? ''}
        </Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14 },
  pill: { backgroundColor: c.tonal, borderRadius: 12, marginRight: 10, paddingHorizontal: 10, paddingVertical: 2 },
  time: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  timeRight: { alignItems: 'flex-end' },
  timeValue: { color: c.fg, fontSize: 15, fontVariant: ['tabular-nums'], fontWeight: '700' },
  colKg: { width: 56 },
  colDiff: { width: 44 },
  diff: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  heavier: { color: c.warnFg, fontWeight: '700' },
});
