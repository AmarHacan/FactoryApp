import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { useRollCandidates, useStartRolling } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import { flowStyles as f, slittingColors as c } from '@/src/features/slitting/ui';
import { RequireAccess } from '@/src/features/access/guards';
import { coilFrom } from '@/src/features/opening/opening-logic';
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
 * FR-ROL-004: Start rolling one coil, opened by tapping it in Ready to roll. Only the start time (defaults to now),
 * reference and remarks. No target thickness (DEC-040).
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function StartRollingRoute() {
  return <RequireAccess op="cold_rolling.start"><StartRollingScreen /></RequireAccess>;
}

function StartRollingScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ childId?: string }>();
  const repository = useMemo(() => new RollingRepository(), []);
  const candidates = useRollCandidates(repository);
  const start = useStartRolling(repository);
  const submitting = useRef(false);

  const [startedAt, setStartedAt] = useState<Date>(() => new Date());
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<string>(() => uuid());

  // Tabs keep screens mounted; start fresh on every visit (FR-ROL-012: one key per attempt).
  useFocusEffect(useCallback(() => {
    setStartedAt(new Date()); setReference(''); setRemarks(''); setError(null); setAttemptKey(uuid());
  }, []));

  const backToReady = useCallback((notice?: string) => {
    router.navigate({ pathname: '/rolling', params: notice ? { tab: 'ready', notice, tone: 'error' } : { tab: 'ready' } });
  }, [router]);
  useBackTo(backToReady);

  const coil = (candidates.data ?? []).find((item) => item.childId === params.childId);

  function setStartPart(part: { date?: Date; hours?: number; minutes?: number }) {
    const next = new Date(startedAt);
    if (part.date) next.setFullYear(part.date.getFullYear(), part.date.getMonth(), part.date.getDate());
    if (part.hours !== undefined) next.setHours(part.hours, part.minutes ?? 0, 0, 0);
    setStartedAt(next);
    setError(next.getTime() > Date.now() + 60_000 ? t('common.timeFuture') : null);
  }

  async function startRolling() {
    if (!coil || submitting.current) return;
    if (startedAt.getTime() > Date.now() + 60_000) { setError(t('common.timeFuture')); return; }
    submitting.current = true;
    setError(null);
    try {
      await start.mutateAsync({
        childId: coil.childId, startedAt: startedAt.toISOString(),
        reference: reference.trim() || null, remarks: remarks.trim() || null, idempotencyKey: attemptKey,
      });
      router.navigate({ pathname: '/rolling', params: { tab: 'in_rolling', notice: t('rolling.start.started', { code: coil.childCode }) } });
    } catch (e) {
      const message = messageOf(e);
      if (/already in rolling/i.test(message)) backToReady(t('rolling.start.taken', { code: coil.childCode }));
      else if (/already been rolled/i.test(message)) backToReady(t('rolling.start.alreadyRolled', { code: coil.childCode }));
      else if (/still in washing|not been washed|not available|cannot be rolled|not found/i.test(message)) backToReady(`${message}.`);
      else if (/future/i.test(message)) setError(t('common.timeFuture'));
      else setError(t('common.saveFailedStraight'));
    } finally {
      submitting.current = false;
    }
  }

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => backToReady()} accessibilityLabel={t('rolling.start.back')} />
        <Appbar.Content title={t('rolling.start.title')} titleStyle={f.title} />
      </Appbar.Header>

      {!coil ? (
        <View style={[f.message, s.center]}>
          {candidates.isLoading ? <ActivityIndicator /> : candidates.isError ? <>
            <Text style={f.messageText}>{t('common.loadCoilFailed')}</Text>
            <Button mode="outlined" onPress={() => void candidates.refetch()}>{t('common.retry')}</Button>
          </> : <>
            <Text style={f.messageText}>{t('rolling.start.gone')}</Text>
            <Button mode="outlined" onPress={() => backToReady()}>{t('rolling.start.back')}</Button>
          </>}
        </View>
      ) : (
        <KeyboardAvoidingView style={f.flex} behavior="padding">
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <View style={f.strip}>
              <View style={f.flex}>
                <Text style={f.small}>{coilFrom(coil.parentCode, coil.isOpening, t('rolling.start.washed', { date: formatShortDate(toIsoDate(new Date(coil.washedAt)), language) }), t)}</Text>
                <Text style={[f.id, s.stripId]}>{coil.childCode}</Text>
              </View>
              <Text style={f.stripMeta}>{formatDecimal(coil.thicknessMm)} × {formatDecimal(coil.widthMm, false)} mm{'\n'}<Text style={s.strong}>{formatDecimal(coil.weightKg)} kg</Text></Text>
            </View>
            <View style={s.twoCol}>
              <Pressable style={f.flex} onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={t('common.dateLabel', { field: t('common.startDate'), value: formatLongDate(toIsoDate(startedAt), language) })}>
                <View pointerEvents="none"><TextInput mode="outlined" label={t('common.startDate')} value={formatLongDate(toIsoDate(startedAt), language)} editable={false} style={s.input}
                  right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} /></View>
              </Pressable>
              <Pressable style={s.timeField} onPress={() => setTimeOpen(true)} accessibilityRole="button" accessibilityLabel={t('common.dateLabel', { field: t('common.startTime'), value: hhmm(startedAt) })}>
                <View pointerEvents="none"><TextInput mode="outlined" label={t('common.startTime')} value={hhmm(startedAt)} editable={false} style={s.input}
                  right={<TextInput.Icon icon="clock-outline" color={c.primary} />} /></View>
              </Pressable>
            </View>
            <TextInput mode="outlined" label={t('common.referenceOptional')} value={reference} onChangeText={setReference} style={s.input} autoCapitalize="characters" />
            <TextInput mode="outlined" label={t('common.remarksOptional')} placeholder={t('common.addPlaceholder')} value={remarks} onChangeText={setRemarks} style={s.input} multiline />
            <Text style={f.info}>{t('rolling.start.info', { code: coil.childCode })}</Text>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>

          <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
            <Button mode="contained" icon="cog-outline" loading={start.isPending} disabled={start.isPending} onPress={() => void startRolling()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {start.isPending ? t('common.starting') : t('rolling.start.titleCode', { code: coil.childCode })}
            </Button>
            <Button mode="outlined" disabled={start.isPending} onPress={() => backToReady()} contentStyle={f.btnSecondary} style={f.btnShape}>{t('rolling.start.back')}</Button>
          </View>
        </KeyboardAvoidingView>
      )}

      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={startedAt} label={t('common.startDate')} saveLabel={t('common.select')}
        validRange={{ endDate: new Date() }}
        onDismiss={() => setDateOpen(false)} onConfirm={({ date }) => { setDateOpen(false); if (date) setStartPart({ date }); }} />
      <TimePickerModal locale={language} visible={timeOpen} hours={startedAt.getHours()} minutes={startedAt.getMinutes()} use24HourClock label={t('common.startTime')}
        onDismiss={() => setTimeOpen(false)} onConfirm={({ hours, minutes }) => { setTimeOpen(false); setStartPart({ hours, minutes }); }} />
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  content: { gap: 10, padding: 14, paddingBottom: 24 },
  stripId: { fontSize: 15 },
  strong: { color: c.fg, fontWeight: '700' },
  twoCol: { flexDirection: 'row', gap: 8 },
  timeField: { width: 130 },
  input: { backgroundColor: c.surface },
  error: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
});
