import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { useFinishRolling, useRollingRuns } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import {
  changePercent, firstFinishProblem, formatChange, formatMilli, reductionText, storedToMilli, toMilli,
} from '@/src/features/rolling/rolling-math';
import { flowStyles as f, slittingColors as c } from '@/src/features/slitting/ui';
import { formatDuration } from '@/src/features/washing/washing-math';
import { RequireAccess } from '@/src/features/access/guards';

registerTranslation('en', en);

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 3) | 8).toString(16);
});
const messageOf = (e: unknown) => (e instanceof Error ? e.message
  : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '');
const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/**
 * FR-ROL-005–010: finish one coil on the mill. Thickness in at the top; end time, actual thickness (thinner than
 * the thickness in) and width after rolling (prefilled). No weight: the weight after washing carries forward.
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function FinishRollingRoute() {
  return <RequireAccess op="cold_rolling.finish"><FinishRollingScreen /></RequireAccess>;
}

function FinishRollingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const repository = useMemo(() => new RollingRepository(), []);
  const runs = useRollingRuns(repository);
  const finish = useFinishRolling(repository);
  const submitting = useRef(false);

  const run = (runs.data ?? []).find((item) => item.id === params.id);

  const [actual, setActual] = useState('');
  const [width, setWidth] = useState('');
  const [endAt, setEndAt] = useState<Date>(() => new Date());
  const [step, setStep] = useState<'measure' | 'review'>('measure');
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<string | null>(null);
  const [prefilledFor, setPrefilledFor] = useState<string | null>(null);

  // Tabs keep screens mounted; start fresh on every visit. The end time fills with now (FR-ROL-006).
  useFocusEffect(useCallback(() => {
    setActual(''); setWidth(''); setPrefilledFor(null); setEndAt(new Date()); setStep('measure');
    setConfirmDiscard(false); setError(null); setAttemptKey(null);
  }, []));
  // Width after rolling is prefilled with the width in, once per visit (FR-ROL-006).
  if (run && prefilledFor !== run.id) {
    setPrefilledFor(run.id);
    setWidth(formatDecimal(run.widthInMm, false).replace(/,/g, ''));
  }

  const backToInRolling = useCallback((notice?: string, tone?: 'error') => {
    router.navigate({ pathname: '/rolling', params: { tab: 'in_rolling', ...(notice ? { notice } : {}), ...(tone ? { tone } : {}) } });
  }, [router]);
  const requestClose = useCallback(() => {
    if (step === 'review') { setStep('measure'); setError(null); setAttemptKey(null); return; }
    if (actual.trim()) setConfirmDiscard(true); else backToInRolling();
  }, [actual, backToInRolling, step]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { requestClose(); return true; });
    return () => subscription.remove();
  }, [requestClose]));

  function setEndPart(part: { date?: Date; hours?: number; minutes?: number }) {
    const next = new Date(endAt);
    if (part.date) next.setFullYear(part.date.getFullYear(), part.date.getMonth(), part.date.getDate());
    if (part.hours !== undefined) next.setHours(part.hours, part.minutes ?? 0, 0, 0);
    setEndAt(next);
  }

  async function finishRolling() {
    if (!run || !attemptKey || submitting.current) return;
    submitting.current = true;
    setError(null);
    try {
      await finish.mutateAsync({ runId: run.id, finishedAt: endAt.toISOString(), actualThicknessMm: actual, widthMm: width, idempotencyKey: attemptKey });
      backToInRolling(`${run.childCode} rolled to ${formatMilli(toMilli(actual) ?? 0)} mm. Ready for Small slitting.`);
    } catch (e) {
      const message = messageOf(e);
      if (/already finished|not found/i.test(message)) {
        backToInRolling(`${run.childCode} was already finished by someone else.`, 'error');
      } else if (/thickness|Width|End time/i.test(message)) {
        setError(message); setStep('measure'); setAttemptKey(null);
      } else {
        setError("Couldn't save. Check your connection and try again.");
      }
    } finally {
      submitting.current = false;
    }
  }

  const header = (title: string, back: 'close' | 'back') => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      {back === 'close'
        ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel="Close" />
        : <Appbar.BackAction onPress={requestClose} accessibilityLabel="Back to edit" />}
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (runs.isLoading || runs.isError || !run || run.status !== 'rolling') {
    return (
      <View style={f.screen}>
        {header('Finish rolling', 'close')}
        <View style={[f.message, s.center]}>
          {runs.isLoading ? <ActivityIndicator /> : runs.isError ? <>
            <Text style={f.messageText}>Couldn&apos;t load this coil. Check your connection.</Text>
            <Button mode="outlined" onPress={() => void runs.refetch()}>Retry</Button>
          </> : <>
            <Text style={f.messageText}>This coil isn&apos;t in rolling any more. It may have just been finished.</Text>
            <Button mode="outlined" onPress={() => backToInRolling()}>Back to In rolling</Button>
          </>}
        </View>
      </View>
    );
  }

  const started = new Date(run.startedAt);
  const inMilli = storedToMilli(run.thicknessInMm);
  const widthInMilli = storedToMilli(run.widthInMm);
  const actualMilli = toMilli(actual);
  const widthMilli = toMilli(width);
  const problem = firstFinishProblem({ thicknessInMm: run.thicknessInMm, actualThickness: actual, width, startedAt: started, endAt, now: new Date() });
  const onMill = formatDuration(endAt.getTime() - started.getTime());
  const thinnerOk = actualMilli !== null && actualMilli < inMilli;

  return (
    <View style={f.screen}>
      {step === 'measure' ? header(`Finish ${run.childCode}`, 'close') : header('Check before finishing', 'back')}

      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'measure' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={f.card}>
              <View style={s.inTop}>
                <View>
                  <Text style={f.small}>Thickness in</Text>
                  <Text style={s.big}>{formatMilli(inMilli)} mm</Text>
                </View>
                <Text style={f.stripMeta}>Width {formatDecimal(run.widthInMm, false)} mm{'\n'}{formatDecimal(run.weightKg)} kg</Text>
              </View>
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Start</Text><Text style={f.dd}>{hhmm(started)}</Text></View>
            </View>
            <View style={s.twoCol}>
              <Pressable style={f.flex} onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={`End date ${formatLongDate(toIsoDate(endAt))}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="End date" value={formatLongDate(toIsoDate(endAt))} editable={false} style={s.input}
                  right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} /></View>
              </Pressable>
              <Pressable style={s.timeField} onPress={() => setTimeOpen(true)} accessibilityRole="button" accessibilityLabel={`End time ${hhmm(endAt)}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="End time" value={hhmm(endAt)} editable={false} style={s.input}
                  error={/End time|later than now/.test(problem ?? '')}
                  right={<TextInput.Icon icon="clock-outline" color={c.primary} />} /></View>
              </Pressable>
            </View>
            <Text style={f.small}>{onMill} on the mill</Text>
            <View>
              <TextInput mode="outlined" label="Actual thickness" value={actual} onChangeText={setActual} keyboardType="decimal-pad"
                style={s.input} right={<TextInput.Affix text="mm" />}
                error={actual.trim() !== '' && !thinnerOk} />
              {thinnerOk && actualMilli !== null
                ? <HelperText type="info" style={s.reduction}>{reductionText(inMilli, actualMilli)}</HelperText>
                : actual.trim() && problem ? <HelperText type="error">{problem}</HelperText> : null}
            </View>
            <View>
              <TextInput mode="outlined" label="Width after rolling" value={width} onChangeText={setWidth} keyboardType="decimal-pad"
                style={s.input} right={<TextInput.Affix text="mm" />} error={width.trim() !== '' && widthMilli === null} />
              <HelperText type="info">Prefilled from before rolling. Change it if the width changed.</HelperText>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={f.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={f.noteText}>Measurements and times can&apos;t be edited after finishing. Compare them with the gauge and the tape.</Text>
            </View>
            <View>
              <View style={[f.grid, f.th]}>
                <Text style={[f.thText, f.colMain]}>{run.childCode}</Text>
                <Text style={[f.thText, f.right, s.col]}>Before</Text>
                <Text style={[f.thText, f.right, s.col]}>After</Text>
                <Text style={[f.thText, f.right, s.col]}>Change</Text>
              </View>
              <View style={[f.grid, f.row]}>
                <View style={f.colMain}><Text style={s.rowLabel}>Thickness mm</Text><Text style={f.small}>{changePercent(inMilli, actualMilli ?? inMilli)}</Text></View>
                <Text style={[f.nv, f.right, s.col]}>{formatMilli(inMilli)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.col]}>{formatMilli(actualMilli ?? 0)}</Text>
                <Text style={[f.nv, f.right, s.col]}>{formatChange(inMilli, actualMilli ?? inMilli)}</Text>
              </View>
              <View style={[f.grid, f.row, f.rowLast]}>
                <View style={f.colMain}><Text style={s.rowLabel}>Width mm</Text></View>
                <Text style={[f.nv, f.right, s.col]}>{formatMilli(widthInMilli)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.col]}>{formatMilli(widthMilli ?? 0)}</Text>
                <Text style={[f.nv, f.right, s.col]}>{formatChange(widthInMilli, widthMilli ?? widthInMilli)}</Text>
              </View>
            </View>
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>Weight (from washing)</Text><Text style={f.dd}>{formatDecimal(run.weightKg)} kg</Text></View>
              <View style={f.dl}><Text style={f.dt}>Time</Text><Text style={f.dd}>{hhmm(started)}–{hhmm(endAt)} · {onMill}</Text></View>
              {run.reference ? <View style={f.dl}><Text style={f.dt}>Reference</Text><Text style={f.dd}>{run.reference}</Text></View> : null}
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>After finishing</Text><Text style={f.dd}>Rolled · ready for Small slitting</Text></View>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'measure' ? (
            <Button mode="contained" disabled={problem !== null} icon={problem ? undefined : 'chevron-right'}
              onPress={() => { setAttemptKey(uuid()); setError(null); setStep('review'); }}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {problem ?? `Review ${run.childCode}`}
            </Button>
          ) : <>
            <Button mode="contained" icon="check" loading={finish.isPending} disabled={finish.isPending} onPress={() => void finishRolling()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {finish.isPending ? 'Finishing…' : `Finish ${run.childCode}`}
            </Button>
            <Button mode="outlined" disabled={finish.isPending} onPress={() => { setStep('measure'); setError(null); setAttemptKey(null); }}
              contentStyle={f.btnSecondary} style={f.btnShape}>Back to edit</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale="en" mode="single" visible={dateOpen} date={endAt} label="End date" saveLabel="Select"
        validRange={{ startDate: new Date(started.getFullYear(), started.getMonth(), started.getDate()), endDate: new Date() }}
        onDismiss={() => setDateOpen(false)} onConfirm={({ date }) => { setDateOpen(false); if (date) setEndPart({ date }); }} />
      <TimePickerModal locale="en" visible={timeOpen} hours={endAt.getHours()} minutes={endAt.getMinutes()} use24HourClock label="End time"
        onDismiss={() => setTimeOpen(false)} onConfirm={({ hours, minutes }) => { setTimeOpen(false); setEndPart({ hours, minutes }); }} />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>Discard these measurements?</Dialog.Title>
          <Dialog.Content><Text>The values you entered will be lost.</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>Keep editing</Button>
            <Button textColor={c.err} onPress={() => { setConfirmDiscard(false); backToInRolling(); }}>Discard</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  inTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  big: { color: c.fg, fontSize: 26, fontVariant: ['tabular-nums'], fontWeight: '700' },
  twoCol: { flexDirection: 'row', gap: 8 },
  timeField: { width: 130 },
  input: { backgroundColor: c.surface },
  reduction: { color: c.ok, fontWeight: '600' },
  col: { width: 62 },
  rowLabel: { color: c.fg, fontSize: 14, fontWeight: '600' },
  error: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
});
