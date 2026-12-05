import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { useFinishRolling, useRollingRuns, useRollingWeighs } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import {
  changePercent, finishProblem, formatChange, formatMilli, reductionText, storedToMilli, toMilli, wasteOf, wasteText, weightProblem,
} from '@/src/features/rolling/rolling-math';
import { flowStyles as f, slittingColors as c } from '@/src/features/slitting/ui';
import { formatDuration } from '@/src/features/washing/washing-math';
import { RequireAccess } from '@/src/features/access/guards';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

registerTranslation('en', en);
registerTranslation('zh', zh);

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 3) | 8).toString(16);
});
const messageOf = (e: unknown) => (e instanceof Error ? e.message
  : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '');
const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/**
 * FR-ROL-005–010: finish one coil on the mill. Thickness in at the top; end time, actual thickness (thinner than
 * the thickness in), width after rolling (prefilled) and the actual weight (not more than the weight in; the waste
 * shows as it is typed, FR-ROL-006, 018). Before PROP-025 is applied the database takes no weight, so none is asked.
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function FinishRollingRoute() {
  return <RequireAccess op="cold_rolling.finish"><FinishRollingScreen /></RequireAccess>;
}

function FinishRollingScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const repository = useMemo(() => new RollingRepository(), []);
  const runs = useRollingRuns(repository);
  const finish = useFinishRolling(repository);
  const weighsQuery = useRollingWeighs(repository);
  const weighs = weighsQuery.data === true;
  const submitting = useRef(false);

  const run = (runs.data ?? []).find((item) => item.id === params.id);

  const [actual, setActual] = useState('');
  const [width, setWidth] = useState('');
  const [weight, setWeight] = useState('');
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
    setActual(''); setWidth(''); setWeight(''); setPrefilledFor(null); setEndAt(new Date()); setStep('measure');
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
    if (actual.trim() || weight.trim()) setConfirmDiscard(true); else backToInRolling();
  }, [actual, backToInRolling, step, weight]);
  useBackTo(requestClose);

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
      await finish.mutateAsync({
        runId: run.id, finishedAt: endAt.toISOString(), actualThicknessMm: actual, widthMm: width,
        weightOutKg: weighs ? weight : null, idempotencyKey: attemptKey,
      });
      const mm = formatMilli(toMilli(actual) ?? 0);
      const outMilli = toMilli(weight) ?? 0;
      backToInRolling(weighs
        ? t('rolling.finish.doneWeight', { code: run.childCode, mm, kg: formatMilli(outMilli), waste: wasteOf(storedToMilli(run.weightKg), outMilli).kg })
        : t('rolling.finish.done', { code: run.childCode, mm }));
    } catch (e) {
      const message = messageOf(e);
      if (/already finished|not found/i.test(message)) {
        backToInRolling(t('rolling.finish.taken', { code: run.childCode }), 'error');
      } else if (/thickness|Width|End time|weight/i.test(message)) {
        setError(message); setStep('measure'); setAttemptKey(null);
      } else {
        setError(t('common.saveFailedStraight'));
      }
    } finally {
      submitting.current = false;
    }
  }

  const header = (title: string, back: 'close' | 'back') => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      {back === 'close'
        ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel={t('common.closeAction')} />
        : <Appbar.BackAction onPress={requestClose} accessibilityLabel={t('common.backToEdit')} />}
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (runs.isLoading || weighsQuery.isLoading || runs.isError || weighsQuery.isError || !run || run.status !== 'rolling') {
    return (
      <View style={f.screen}>
        {header(t('rolling.finish.title'), 'close')}
        <View style={[f.message, s.center]}>
          {runs.isLoading || weighsQuery.isLoading ? <ActivityIndicator /> : runs.isError || weighsQuery.isError ? <>
            <Text style={f.messageText}>{t('common.loadCoilFailed')}</Text>
            <Button mode="outlined" onPress={() => { void runs.refetch(); void weighsQuery.refetch(); }}>{t('common.retry')}</Button>
          </> : <>
            <Text style={f.messageText}>{t('rolling.finish.gone')}</Text>
            <Button mode="outlined" onPress={() => backToInRolling()}>{t('rolling.finish.back')}</Button>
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
  const weightInMilli = storedToMilli(run.weightKg);
  const weightMilli = toMilli(weight);
  const weightOk = weightMilli !== null && weightMilli <= weightInMilli;
  const found = finishProblem({
    thicknessInMm: run.thicknessInMm, actualThickness: actual, width, weightInKg: run.weightKg, weight: weighs ? weight : undefined,
    startedAt: started, endAt, now: new Date(),
  }, t);
  const problem = found?.text ?? null;
  const onMill = formatDuration(endAt.getTime() - started.getTime(), t);
  const thinnerOk = actualMilli !== null && actualMilli < inMilli;

  return (
    <View style={f.screen}>
      {step === 'measure' ? header(t('rolling.finish.titleCode', { code: run.childCode }), 'close') : header(t('rolling.finish.check'), 'back')}

      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'measure' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={f.card}>
              <View style={s.inTop}>
                <View>
                  <Text style={f.small}>{t('rolling.finish.thicknessIn')}</Text>
                  <Text style={s.big}>{formatMilli(inMilli)} mm</Text>
                </View>
                <Text style={f.stripMeta}>{t('rolling.finish.widthLine', { width: formatDecimal(run.widthInMm, false) })}{'\n'}{formatDecimal(run.weightKg)} kg</Text>
              </View>
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>{t('common.start')}</Text><Text style={f.dd}>{hhmm(started)}</Text></View>
            </View>
            <View style={s.twoCol}>
              <Pressable style={f.flex} onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={t('common.dateLabel', { field: t('common.endDate'), value: formatLongDate(toIsoDate(endAt), language) })}>
                <View pointerEvents="none"><TextInput mode="outlined" label={t('common.endDate')} value={formatLongDate(toIsoDate(endAt), language)} editable={false} style={s.input}
                  right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} /></View>
              </Pressable>
              <Pressable style={s.timeField} onPress={() => setTimeOpen(true)} accessibilityRole="button" accessibilityLabel={t('common.dateLabel', { field: t('common.endTime'), value: hhmm(endAt) })}>
                <View pointerEvents="none"><TextInput mode="outlined" label={t('common.endTime')} value={hhmm(endAt)} editable={false} style={s.input}
                  error={found?.about === 'time'}
                  right={<TextInput.Icon icon="clock-outline" color={c.primary} />} /></View>
              </Pressable>
            </View>
            <Text style={f.small}>{t('rolling.finish.onMill', { time: onMill })}</Text>
            <View>
              <TextInput mode="outlined" label={t('rolling.finish.actual')} value={actual} onChangeText={setActual} keyboardType="decimal-pad"
                style={s.input} right={<TextInput.Affix text="mm" />}
                error={actual.trim() !== '' && !thinnerOk} />
              {thinnerOk && actualMilli !== null
                ? <HelperText type="info" style={s.reduction}>{reductionText(inMilli, actualMilli, t)}</HelperText>
                : actual.trim() && problem ? <HelperText type="error">{problem}</HelperText> : null}
            </View>
            <View>
              <TextInput mode="outlined" label={t('rolling.finish.widthAfter')} value={width} onChangeText={setWidth} keyboardType="decimal-pad"
                style={s.input} right={<TextInput.Affix text="mm" />} error={width.trim() !== '' && widthMilli === null} />
              <HelperText type="info">{t('rolling.finish.prefilled')}</HelperText>
            </View>
            {weighs ? <View>
              <TextInput mode="outlined" label={t('rolling.finish.weight')} value={weight} onChangeText={setWeight} keyboardType="decimal-pad"
                style={s.input} right={<TextInput.Affix text="kg" />} error={weight.trim() !== '' && !weightOk} />
              {weightOk && weightMilli !== null
                ? <HelperText type="info">{wasteText(weightInMilli, weightMilli, t)}</HelperText>
                : weight.trim() ? <HelperText type="error">{weightProblem(run.weightKg, weight, t)}</HelperText> : null}
            </View> : null}
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={f.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={f.noteText}>{t(weighs ? 'rolling.finish.noteWeight' : 'rolling.finish.note')}</Text>
            </View>
            <View>
              <View style={[f.grid, f.th]}>
                <Text style={[f.thText, f.colMain]}>{run.childCode}</Text>
                <Text style={[f.thText, f.right, s.col]}>{t('common.before')}</Text>
                <Text style={[f.thText, f.right, s.col]}>{t('common.after')}</Text>
                <Text style={[f.thText, f.right, s.col]}>{t('common.change')}</Text>
              </View>
              <View style={[f.grid, f.row]}>
                <View style={f.colMain}><Text style={s.rowLabel}>{t('rolling.finish.thicknessMm')}</Text><Text style={f.small}>{changePercent(inMilli, actualMilli ?? inMilli)}</Text></View>
                <Text style={[f.nv, f.right, s.col]}>{formatMilli(inMilli)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.col]}>{formatMilli(actualMilli ?? 0)}</Text>
                <Text style={[f.nv, f.right, s.col]}>{formatChange(inMilli, actualMilli ?? inMilli)}</Text>
              </View>
              <View style={[f.grid, f.row, weighs ? null : f.rowLast]}>
                <View style={f.colMain}><Text style={s.rowLabel}>{t('rolling.finish.widthMm')}</Text></View>
                <Text style={[f.nv, f.right, s.col]}>{formatMilli(widthInMilli)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.col]}>{formatMilli(widthMilli ?? 0)}</Text>
                <Text style={[f.nv, f.right, s.col]}>{formatChange(widthInMilli, widthMilli ?? widthInMilli)}</Text>
              </View>
              {weighs ? <View style={[f.grid, f.row, f.rowLast]}>
                <View style={f.colMain}><Text style={s.rowLabel}>{t('rolling.finish.weightKg')}</Text><Text style={f.small}>{changePercent(weightInMilli, weightMilli ?? weightInMilli)}</Text></View>
                <Text style={[f.nv, f.right, s.col]}>{formatMilli(weightInMilli)}</Text>
                <Text style={[f.nv, f.nvBold, f.right, s.col]}>{formatMilli(weightMilli ?? 0)}</Text>
                <Text style={[f.nv, f.right, s.col]}>{formatChange(weightInMilli, weightMilli ?? weightInMilli)}</Text>
              </View> : null}
            </View>
            <View style={f.card}>
              {weighs
                ? <View style={f.dl}><Text style={f.dt}>{t('rolling.finish.rollingWaste')}</Text><Text style={f.dd}>{wasteOf(weightInMilli, weightMilli ?? weightInMilli).kg} kg</Text></View>
                : <View style={f.dl}><Text style={f.dt}>{t('rolling.finish.weightFrom')}</Text><Text style={f.dd}>{formatDecimal(run.weightKg)} kg</Text></View>}
              <View style={f.dl}><Text style={f.dt}>{t('common.time')}</Text><Text style={f.dd}>{hhmm(started)}–{hhmm(endAt)} · {onMill}</Text></View>
              {run.reference ? <View style={f.dl}><Text style={f.dt}>{t('common.reference')}</Text><Text style={f.dd}>{run.reference}</Text></View> : null}
              <View style={[f.dl, f.dlLast]}><Text style={f.dt}>{t('rolling.finish.afterFinishing')}</Text><Text style={f.dd}>{t('rolling.finish.afterValue')}</Text></View>
            </View>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'measure' ? (
            <Button mode="contained" disabled={problem !== null} icon={problem ? undefined : 'chevron-right'}
              onPress={() => { setAttemptKey(uuid()); setError(null); setStep('review'); }}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {problem ?? t('common.reviewCode', { code: run.childCode })}
            </Button>
          ) : <>
            <Button mode="contained" icon="check" loading={finish.isPending} disabled={finish.isPending} onPress={() => void finishRolling()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {finish.isPending ? t('rolling.finish.finishing') : t('rolling.finish.titleCode', { code: run.childCode })}
            </Button>
            <Button mode="outlined" disabled={finish.isPending} onPress={() => { setStep('measure'); setError(null); setAttemptKey(null); }}
              contentStyle={f.btnSecondary} style={f.btnShape}>{t('common.backToEdit')}</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={endAt} label={t('common.endDate')} saveLabel={t('common.select')}
        validRange={{ startDate: new Date(started.getFullYear(), started.getMonth(), started.getDate()), endDate: new Date() }}
        onDismiss={() => setDateOpen(false)} onConfirm={({ date }) => { setDateOpen(false); if (date) setEndPart({ date }); }} />
      <TimePickerModal locale={language} visible={timeOpen} hours={endAt.getHours()} minutes={endAt.getMinutes()} use24HourClock label={t('common.endTime')}
        onDismiss={() => setTimeOpen(false)} onConfirm={({ hours, minutes }) => { setTimeOpen(false); setEndPart({ hours, minutes }); }} />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>{t('rolling.finish.discard.title')}</Dialog.Title>
          <Dialog.Content><Text>{t('common.discardValues.body')}</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>{t('common.keepEditing')}</Button>
            <Button textColor={c.err} onPress={() => { setConfirmDiscard(false); backToInRolling(); }}>{t('common.discard')}</Button>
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
