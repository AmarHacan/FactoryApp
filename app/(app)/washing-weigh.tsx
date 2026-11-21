import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput as NativeInput, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Dialog, HelperText, Portal, Text } from 'react-native-paper';
import { en, registerTranslation, TimePickerModal } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { flowStyles as f, slittingColors as c } from '@/src/features/slitting/ui';
import { useSaveWashingWeights, useWashingRuns } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import {
  checkWeighLine, firstWeighProblem, formatDiff, formatDuration, formatMilli, hhmm, storedToMilli, toMilli, type WeighLine,
} from '@/src/features/washing/washing-math';

registerTranslation('en', en);

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 3) | 8).toString(16);
});
const joinNames = (names: string[]) => (names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** FR-WSH-008–010: weigh the coils that are out; leave a coil empty while it is still in the tank. */
export default function WeighCoilsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const save = useSaveWashingWeights(repository);
  const submitting = useRef(false);

  const [weights, setWeights] = useState<Record<string, string>>({});
  const [outTimes, setOutTimes] = useState<Record<string, Date>>({});
  const [step, setStep] = useState<'weigh' | 'review'>('weigh');
  const [timeFor, setTimeFor] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<string | null>(null);

  const reset = useCallback(() => {
    setWeights({}); setOutTimes({}); setStep('weigh'); setTimeFor(null); setConfirmDiscard(false); setError(null); setAttemptKey(null);
  }, []);
  useFocusEffect(useCallback(() => { reset(); }, [reset]));

  const run = (runs.data ?? []).find((item) => item.id === params.id);
  const pending = useMemo(() => (run?.coils ?? []).filter((coil) => coil.weightAfterKg === null), [run]);
  const started = run ? new Date(run.startedAt) : new Date();
  const now = new Date();

  const lines: WeighLine[] = pending.map((coil) => ({
    childId: coil.childId, childCode: coil.childCode, weightBeforeKg: coil.weightBeforeKg,
    weightAfterKg: weights[coil.childId] ?? '', outAt: outTimes[coil.childId] ?? null,
  }));
  const checks = lines.map((line) => checkWeighLine(line, started, now));
  const problem = firstWeighProblem(lines, checks);
  const saving = lines.filter((line) => line.weightAfterKg.trim());
  const stillIn = lines.filter((line) => !line.weightAfterKg.trim());
  const savingKg = saving.reduce((sum, line) => sum + (toMilli(line.weightAfterKg) ?? 0), 0);
  const dirty = saving.length > 0;

  const leave = useCallback(() => { reset(); router.navigate({ pathname: '/washing-run', params: { id: params.id ?? '' } }); }, [params.id, reset, router]);
  const requestClose = useCallback(() => {
    if (step === 'review') { setStep('weigh'); setError(null); setAttemptKey(null); return; }
    if (dirty) setConfirmDiscard(true); else leave();
  }, [dirty, leave, step]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { requestClose(); return true; });
    return () => subscription.remove();
  }, [requestClose]));

  function setWeight(childId: string, value: string) {
    setWeights((current) => ({ ...current, [childId]: value }));
    // The out time fills in with now when a weight is first typed, and can be changed (design step 5).
    if (value.trim() && !outTimes[childId]) setOutTimes((current) => ({ ...current, [childId]: new Date() }));
  }
  function setTime(childId: string, hours: number, minutes: number) {
    const base = outTimes[childId] ?? new Date();
    const next = new Date(base);
    next.setHours(hours, minutes, 0, 0);
    setOutTimes((current) => ({ ...current, [childId]: next }));
  }

  async function saveWeights() {
    if (!run || !attemptKey || submitting.current) return;
    submitting.current = true;
    setError(null);
    const savedCodes = saving.map((line) => line.childCode);
    const finishes = stillIn.length === 0;
    try {
      await save.mutateAsync({
        runId: run.id, idempotencyKey: attemptKey,
        coils: saving.map((line) => ({ childId: line.childId, outAt: (line.outAt ?? new Date()).toISOString(), weightAfterKg: line.weightAfterKg })),
      });
      reset();
      const notice = finishes
        ? `Wash finished. ${joinNames(run.coils.map((coil) => coil.childCode))} ${run.coils.length === 1 ? 'is' : 'are'} ready for Cold rolling.`
        : `${joinNames(savedCodes)} washed. Ready for Cold rolling.`;
      router.navigate({ pathname: '/washing-run', params: { id: run.id, notice } });
    } catch (e) {
      const message = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
      if (/already been weighed|already finished|not part of this wash/i.test(message)) {
        setError('Someone else saved weights for this wash. It has been refreshed; check the coils again.');
        setStep('weigh'); setAttemptKey(null); setWeights({}); setOutTimes({});
        void runs.refetch();
      } else if (/Out time|Weight for/i.test(message)) {
        setError(message); setStep('weigh'); setAttemptKey(null);
      } else {
        setError("Couldn't save. Check your connection and try again.");
      }
    } finally {
      submitting.current = false;
    }
  }

  if (runs.isLoading || runs.isError || !run) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.Action icon="close" onPress={leave} accessibilityLabel="Close" />
          <Appbar.Content title="Weigh coils" titleStyle={f.title} />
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

  if (run.status === 'finished' || pending.length === 0) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.Action icon="close" onPress={leave} accessibilityLabel="Close" />
          <Appbar.Content title="Weigh coils" titleStyle={f.title} />
        </Appbar.Header>
        <View style={[f.message, s.center]}><Text style={f.messageText}>Every coil in this wash has been weighed.</Text></View>
      </View>
    );
  }

  const timeLine = lines.find((line) => line.childId === timeFor);

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        {step === 'weigh'
          ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel="Close" />
          : <Appbar.BackAction onPress={requestClose} accessibilityLabel="Back to edit" />}
        <Appbar.Content title={step === 'weigh' ? 'Weigh coils' : 'Check before saving'} titleStyle={f.title} />
      </Appbar.Header>

      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'weigh' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={s.time}>
              <View><Text style={f.small}>Started</Text><Text style={s.timeValue}>{hhmm(started)}</Text></View>
              <View style={s.timeRight}><Text style={f.small}>Weighed so far</Text><Text style={s.timeValue}>{run.coils.length - pending.length} of {run.coils.length}</Text></View>
            </View>
            <View style={f.card}>
              <View style={[s.lineGrid, s.lineHead]}>
                <Text style={[f.thText, f.colMain]}>Coil · before</Text>
                <Text style={[f.thText, f.right, s.colOut]}>Out</Text>
                <Text style={[f.thText, f.right, s.colKg]}>kg after</Text>
                <Text style={[f.thText, f.right, s.colDiff]}>Diff</Text>
              </View>
              {lines.map((line, index) => {
                const check = checks[index] ?? { diffMilli: null };
                const hasWeight = line.weightAfterKg.trim() !== '';
                return (
                  <View key={line.childId} style={s.lineWrap}>
                    <View style={s.lineGrid}>
                      <View style={f.colMain}>
                        <Text style={f.id} numberOfLines={1}>{line.childCode}</Text>
                        <Text style={f.small}>Before {formatMilli(storedToMilli(line.weightBeforeKg))}</Text>
                      </View>
                      <Pressable onPress={() => setTimeFor(line.childId)} disabled={!hasWeight} accessibilityRole="button"
                        accessibilityLabel={`${line.childCode} out time ${line.outAt ? hhmm(line.outAt) : 'not set'}. Change`}
                        style={[s.in, s.colOut, s.timeBtn, !hasWeight ? s.inMuted : null, check.error?.startsWith('Out time') ? s.inBad : null]}>
                        <Text style={[s.inText, !hasWeight ? s.muted : null]}>{line.outAt ? hhmm(line.outAt) : '–'}</Text>
                      </Pressable>
                      <NativeInput value={line.weightAfterKg} onChangeText={(value) => setWeight(line.childId, value)}
                        keyboardType="decimal-pad" placeholder="kg" placeholderTextColor={c.outline}
                        accessibilityLabel={`${line.childCode} weight after washing in kilograms`}
                        style={[s.in, s.inRight, s.colKg, check.error && !check.error.startsWith('Out time') ? s.inBad : null]} />
                      <Text style={[s.diff, f.right, s.colDiff, check.warning ? s.heavier : null]}>{check.diffMilli === null ? '–' : formatDiff(check.diffMilli)}</Text>
                    </View>
                    {check.error ? <HelperText type="error" style={s.lineMsg}>{check.error}</HelperText>
                      : check.warning ? <Text style={[s.lineMsg, s.warning]}>{check.warning}</Text>
                      : hasWeight && line.outAt ? <Text style={[s.lineMsg, f.small]}>{formatDuration(line.outAt.getTime() - started.getTime())} in the tank</Text> : null}
                  </View>
                );
              })}
            </View>
            <Text style={f.info}>Leave a coil empty if it&apos;s still in the tank. The out time fills in when you type a weight; tap it to change.</Text>
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>Saving now</Text><Text style={f.dd}>{saving.length} coil{saving.length === 1 ? '' : 's'} · {formatMilli(savingKg)} kg</Text></View>
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Still in the tank</Text><Text style={f.dd}>{stillIn.length ? stillIn.map((line) => line.childCode).join(', ') : 'None'}</Text></View>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={f.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={f.noteText}>Saved weights and times can&apos;t be edited. Compare each weight with the scale.</Text>
            </View>
            <View>
              <View style={[f.grid, f.th]}>
                <Text style={[f.thText, f.colMain]}>Coil · out</Text>
                <Text style={[f.thText, f.right, s.colKg]}>Before</Text>
                <Text style={[f.thText, f.right, s.colKg]}>After</Text>
                <Text style={[f.thText, f.right, s.colDiff]}>Diff</Text>
              </View>
              {saving.map((line, index) => {
                const check = checkWeighLine(line, started, now);
                return (
                  <View key={line.childId} style={[f.grid, f.row, index === saving.length - 1 ? f.rowLast : null, check.warning ? s.rowWarn : null]}>
                    <View style={f.colMain}>
                      <Text style={f.id}>{line.childCode}</Text>
                      <Text style={f.small}>{line.outAt ? `${hhmm(line.outAt)} · ${formatDuration(line.outAt.getTime() - started.getTime())}` : ''}</Text>
                    </View>
                    <Text style={[f.nv, f.right, s.colKg]}>{formatMilli(storedToMilli(line.weightBeforeKg))}</Text>
                    <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatMilli(toMilli(line.weightAfterKg) ?? 0)}</Text>
                    <Text style={[s.diff, f.right, s.colDiff, check.warning ? s.heavier : null]}>{check.diffMilli === null ? '–' : formatDiff(check.diffMilli)}</Text>
                  </View>
                );
              })}
            </View>
            {saving.some((line) => checkWeighLine(line, started, now).warning)
              ? <Text style={[f.info, s.warning]}>Highlighted coils are heavier than before washing. Check the scale reading before saving.</Text> : null}
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>After saving</Text><Text style={f.dd}>{run.coils.length - stillIn.length} of {run.coils.length} washed</Text></View>
              <View style={f.dl}><Text style={f.dt}>Still in the tank</Text><Text style={f.dd}>{stillIn.length ? stillIn.map((line) => `${line.childCode} · ${formatMilli(storedToMilli(line.weightBeforeKg))} kg`).join(', ') : 'None'}</Text></View>
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Wash status</Text><Text style={f.dd}>{stillIn.length ? 'In washing' : 'Finished'}</Text></View>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'weigh' ? (
            <Button mode="contained" disabled={problem !== null} icon={problem ? undefined : 'chevron-right'}
              onPress={() => { setAttemptKey(uuid()); setError(null); setStep('review'); }}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {problem ?? `Review ${saving.length} coil${saving.length === 1 ? '' : 's'}`}
            </Button>
          ) : <>
            <Button mode="contained" icon="check" loading={save.isPending} disabled={save.isPending} onPress={() => void saveWeights()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {save.isPending ? 'Saving…' : `Save ${saving.length} coil${saving.length === 1 ? '' : 's'}`}
            </Button>
            <Button mode="outlined" disabled={save.isPending} onPress={() => { setStep('weigh'); setError(null); setAttemptKey(null); }}
              contentStyle={f.btnSecondary} style={f.btnShape}>Back to edit</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <TimePickerModal locale="en" visible={timeFor !== null} use24HourClock label={timeLine ? `${timeLine.childCode} out time` : 'Out time'}
        hours={timeLine?.outAt?.getHours()} minutes={timeLine?.outAt?.getMinutes()}
        onDismiss={() => setTimeFor(null)}
        onConfirm={({ hours, minutes }) => { if (timeFor) setTime(timeFor, hours, minutes); setTimeFor(null); }} />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>Discard these weights?</Dialog.Title>
          <Dialog.Content><Text>The weights you entered will be lost.</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>Keep editing</Button>
            <Button textColor={c.err} onPress={leave}>Discard</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  time: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  timeRight: { alignItems: 'flex-end' },
  timeValue: { color: c.fg, fontSize: 15, fontVariant: ['tabular-nums'], fontWeight: '700' },
  lineGrid: { alignItems: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 10 },
  lineHead: { backgroundColor: c.screen, borderBottomColor: c.soft, borderBottomWidth: 1, height: 28 },
  lineWrap: { borderBottomColor: c.soft, borderBottomWidth: 1, paddingVertical: 8 },
  lineMsg: { paddingBottom: 0, paddingHorizontal: 10, paddingTop: 4 },
  colOut: { width: 62 },
  colKg: { width: 74 },
  colDiff: { width: 44 },
  in: { backgroundColor: c.surface, borderColor: c.outline, borderRadius: 7, borderWidth: 1, color: c.body, fontSize: 15, height: 40, paddingHorizontal: 8, paddingVertical: 0 },
  inRight: { textAlign: 'right' },
  inBad: { borderColor: c.err, borderWidth: 2 },
  inMuted: { backgroundColor: c.screen, borderColor: c.soft },
  inText: { color: c.body, fontSize: 15, fontVariant: ['tabular-nums'] },
  timeBtn: { alignItems: 'flex-end', justifyContent: 'center' },
  muted: { color: c.outline },
  diff: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  heavier: { color: c.warnFg, fontWeight: '700' },
  warning: { color: c.warnFg, fontSize: 12.5, fontWeight: '600' },
  rowWarn: { backgroundColor: c.warnBg },
  error: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
});
