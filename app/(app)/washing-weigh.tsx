import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f, slittingColors as c } from '@/src/features/slitting/ui';
import { useSaveWashingWeights, useWashingRuns } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import {
  checkWeigh, formatDiff, formatDuration, formatMilli, formatPercent, hhmm, storedToMilli, toMilli,
} from '@/src/features/washing/washing-math';
import { RequireAccess } from '@/src/features/access/guards';
import { coilFrom } from '@/src/features/opening/opening-logic';

registerTranslation('en', en);

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 3) | 8).toString(16);
});
const messageOf = (e: unknown) => (e instanceof Error ? e.message
  : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '');

/**
 * FR-WSH-006, 007, 009, 015, 017: weigh one coil out of the tank, check, and save. Saving finishes its wash
 * in the same transaction (no Finish button). A heavier reading shows an amber warning and never blocks.
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function WeighCoilRoute() {
  return <RequireAccess op="washing.weigh_out"><WeighCoilScreen /></RequireAccess>;
}

function WeighCoilScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; childId?: string }>();
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const save = useSaveWashingWeights(repository);
  const submitting = useRef(false);

  const [weight, setWeight] = useState('');
  const [outAt, setOutAt] = useState<Date>(() => new Date());
  const [step, setStep] = useState<'weigh' | 'review'>('weigh');
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<string | null>(null);

  // Tabs keep screens mounted; start fresh on every visit. The out time fills with now (FR-WSH-006).
  useFocusEffect(useCallback(() => {
    setWeight(''); setOutAt(new Date()); setStep('weigh'); setConfirmDiscard(false); setError(null); setAttemptKey(null);
  }, []));

  const run = (runs.data ?? []).find((item) => item.id === params.id);
  const coil = run?.coils.find((item) => item.childId === params.childId);
  const started = run ? new Date(run.startedAt) : new Date();
  const check = coil ? checkWeigh(coil.weightBeforeKg, weight, outAt, started, new Date()) : { diffMilli: null };
  const beforeMilli = coil ? storedToMilli(coil.weightBeforeKg) : 0;
  const afterMilli = toMilli(weight);
  const inTank = formatDuration(outAt.getTime() - started.getTime());
  const startedText = `${formatShortDate(toIsoDate(started))}, ${hhmm(started)}`;

  const backToInWashing = useCallback((notice?: string, tone?: 'error') => {
    router.navigate({ pathname: '/washing', params: { tab: 'in_washing', ...(notice ? { notice } : {}), ...(tone ? { tone } : {}) } });
  }, [router]);
  const requestClose = useCallback(() => {
    if (step === 'review') { setStep('weigh'); setError(null); setAttemptKey(null); return; }
    if (weight.trim()) setConfirmDiscard(true); else backToInWashing();
  }, [backToInWashing, step, weight]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { requestClose(); return true; });
    return () => subscription.remove();
  }, [requestClose]));

  function setOutPart(part: { date?: Date; hours?: number; minutes?: number }) {
    const next = new Date(outAt);
    if (part.date) next.setFullYear(part.date.getFullYear(), part.date.getMonth(), part.date.getDate());
    if (part.hours !== undefined) next.setHours(part.hours, part.minutes ?? 0, 0, 0);
    setOutAt(next);
  }

  async function saveWeight() {
    if (!run || !coil || !attemptKey || submitting.current) return;
    submitting.current = true;
    setError(null);
    try {
      await save.mutateAsync({
        runId: run.id, idempotencyKey: attemptKey,
        coils: [{ childId: coil.childId, outAt: outAt.toISOString(), weightAfterKg: weight }],
      });
      backToInWashing(`${coil.childCode} washed. Ready for Cold rolling.`);
    } catch (e) {
      const message = messageOf(e);
      if (/already been weighed|already finished|not part of this wash/i.test(message)) {
        backToInWashing(`${coil.childCode} was already weighed by someone else.`, 'error');
      } else if (/Out time|Weight for/i.test(message)) {
        setError(message); setStep('weigh'); setAttemptKey(null);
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

  if (runs.isLoading || runs.isError || !run || !coil || coil.outAt !== null) {
    return (
      <View style={f.screen}>
        {header('Weigh coil', 'close')}
        <View style={[f.message, s.center]}>
          {runs.isLoading ? <ActivityIndicator /> : runs.isError ? <>
            <Text style={f.messageText}>Couldn&apos;t load this coil. Check your connection.</Text>
            <Button mode="outlined" onPress={() => void runs.refetch()}>Retry</Button>
          </> : <>
            <Text style={f.messageText}>This coil isn&apos;t in washing any more. It may have just been weighed.</Text>
            <Button mode="outlined" onPress={() => backToInWashing()}>Back to In washing</Button>
          </>}
        </View>
      </View>
    );
  }

  const strip = (
    <View style={f.strip}>
      <View style={f.flex}>
        <Text style={f.small}>{coilFrom(coil.parentCode, coil.isOpening)}</Text>
        <Text style={[f.id, s.stripId]}>{coil.childCode}</Text>
      </View>
      <Text style={f.stripMeta}>{formatDecimal(coil.thicknessMm)} × {formatDecimal(coil.widthMm, false)} mm{'\n'}Before <Text style={s.strong}>{formatDecimal(coil.weightBeforeKg)} kg</Text></Text>
    </View>
  );
  const diffText = check.diffMilli === null ? '–' : `${formatDiff(check.diffMilli)} kg (${formatPercent(check.diffMilli, beforeMilli)})`;

  return (
    <View style={f.screen}>
      {step === 'weigh' ? header(`Weigh ${coil.childCode}`, 'close') : header('Check before saving', 'back')}

      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'weigh' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            {strip}
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>Started</Text><Text style={f.dd}>{startedText}</Text></View>
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>In the tank</Text><Text style={f.dd}>{inTank}</Text></View>
            </View>
            <View style={s.twoCol}>
              <Pressable style={f.flex} onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={`Out date ${formatLongDate(toIsoDate(outAt))}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="Out date" value={formatLongDate(toIsoDate(outAt))} editable={false} style={s.input}
                  right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} /></View>
              </Pressable>
              <Pressable style={s.timeField} onPress={() => setTimeOpen(true)} accessibilityRole="button" accessibilityLabel={`Out time ${hhmm(outAt)}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="Out time" value={hhmm(outAt)} editable={false} style={s.input}
                  error={/Out time|later than now/.test(check.error ?? '')}
                  right={<TextInput.Icon icon="clock-outline" color={c.primary} />} /></View>
              </Pressable>
            </View>
            <TextInput mode="outlined" label="Weight after washing (kg)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad"
              style={s.input} right={<TextInput.Affix text="kg" />}
              error={weight.trim() !== '' && check.error === 'Use a number above 0, e.g. 3931'} />
            <View style={f.card}>
              <View style={f.dl}><Text style={f.dt}>Before</Text><Text style={f.dd}>{formatMilli(beforeMilli)} kg</Text></View>
              <View style={f.dl}><Text style={f.dt}>After</Text><Text style={f.dd}>{afterMilli === null ? '–' : `${formatMilli(afterMilli)} kg`}</Text></View>
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>Difference</Text><Text style={[f.dd, check.warning ? s.heavier : null]}>{diffText}</Text></View>
            </View>
            {check.warning ? <Text style={s.warning} accessibilityRole="alert">{check.warning}</Text> : null}
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={f.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={f.noteText}>Saved weights and times can&apos;t be edited. Compare the weight with the scale.</Text>
            </View>
            {strip}
            <View>
              <View style={[f.grid, f.th]}>
                <Text style={[f.thText, f.colMain]}>Coil · out</Text>
                <Text style={[f.thText, f.right, s.colKg]}>Before</Text>
                <Text style={[f.thText, f.right, s.colKg]}>After</Text>
                <Text style={[f.thText, f.right, s.colDiff]}>Diff</Text>
              </View>
              <View style={[f.grid, f.row, f.rowLast, check.warning ? s.rowWarn : null]}>
                <View style={f.colMain}>
                  <Text style={f.id}>{coil.childCode}</Text>
                  <Text style={f.small}>{hhmm(outAt)} · {inTank}</Text>
                </View>
                <Text style={[f.nv, f.right, s.colKg]}>{formatMilli(beforeMilli)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatMilli(afterMilli ?? 0)}</Text>
                <Text style={[f.nv, f.right, s.colDiff, check.warning ? s.heavier : null]}>{check.diffMilli === null ? '–' : formatDiff(check.diffMilli)}</Text>
              </View>
            </View>
            {check.warning ? <Text style={s.warning}>{check.warning}</Text> : null}
            <View style={f.card}>
              {run.reference ? <View style={f.dl}><Text style={f.dt}>Reference</Text><Text style={f.dd}>{run.reference}</Text></View> : null}
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>After saving</Text><Text style={f.dd}>Washed · ready for Cold rolling</Text></View>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'weigh' ? (
            <Button mode="contained" disabled={check.error !== undefined} icon={check.error ? undefined : 'chevron-right'}
              onPress={() => { setAttemptKey(uuid()); setError(null); setStep('review'); }}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {check.error ?? `Review ${coil.childCode}`}
            </Button>
          ) : <>
            <Button mode="contained" icon="check" loading={save.isPending} disabled={save.isPending} onPress={() => void saveWeight()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {save.isPending ? 'Saving…' : `Save ${coil.childCode}`}
            </Button>
            <Button mode="outlined" disabled={save.isPending} onPress={() => { setStep('weigh'); setError(null); setAttemptKey(null); }}
              contentStyle={f.btnSecondary} style={f.btnShape}>Back to edit</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale="en" mode="single" visible={dateOpen} date={outAt} label="Out date" saveLabel="Select"
        validRange={{ startDate: new Date(started.getFullYear(), started.getMonth(), started.getDate()), endDate: new Date() }}
        onDismiss={() => setDateOpen(false)} onConfirm={({ date }) => { setDateOpen(false); if (date) setOutPart({ date }); }} />
      <TimePickerModal locale="en" visible={timeOpen} hours={outAt.getHours()} minutes={outAt.getMinutes()} use24HourClock label="Out time"
        onDismiss={() => setTimeOpen(false)} onConfirm={({ hours, minutes }) => { setTimeOpen(false); setOutPart({ hours, minutes }); }} />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>Discard this weight?</Dialog.Title>
          <Dialog.Content><Text>The weight you entered will be lost.</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>Keep editing</Button>
            <Button textColor={c.err} onPress={() => { setConfirmDiscard(false); backToInWashing(); }}>Discard</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  stripId: { fontSize: 15 },
  strong: { color: c.fg, fontWeight: '700' },
  twoCol: { flexDirection: 'row', gap: 8 },
  timeField: { width: 130 },
  input: { backgroundColor: c.surface },
  colKg: { width: 64 },
  colDiff: { width: 48 },
  heavier: { color: c.warnFg, fontWeight: '700' },
  warning: { color: c.warnFg, fontSize: 12.5, fontWeight: '600', lineHeight: 18, paddingHorizontal: 2 },
  rowWarn: { backgroundColor: c.warnBg },
  error: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
});
