import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f, slittingColors as c } from '@/src/features/slitting/ui';
import { useStartWashing, useWashCandidates } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import { hhmm } from '@/src/features/washing/washing-math';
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
 * FR-WSH-005, 018: Start washing one coil, opened by tapping it in Ready to wash. The start time defaults to now
 * and can be set earlier; reference and remarks are optional. The weight before is the slitting weight.
 */
/** FR-USR-017: guarded by access; the database refuses the save as well (FR-USR-016). */
export default function StartWashingRoute() {
  return <RequireAccess op="washing.start"><StartWashingScreen /></RequireAccess>;
}

function StartWashingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ childId?: string }>();
  const repository = useMemo(() => new WashingRepository(), []);
  const candidates = useWashCandidates(repository);
  const start = useStartWashing(repository);
  const submitting = useRef(false);

  const [startedAt, setStartedAt] = useState<Date>(() => new Date());
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<string>(() => uuid());

  // Tabs keep screens mounted; start fresh on every visit (FR-WSH-013: one key per attempt).
  useFocusEffect(useCallback(() => {
    setStartedAt(new Date()); setReference(''); setRemarks(''); setError(null); setAttemptKey(uuid());
  }, []));

  const backToReady = useCallback((notice?: string) => {
    router.navigate({ pathname: '/washing', params: notice ? { tab: 'ready', notice, tone: 'error' } : { tab: 'ready' } });
  }, [router]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { backToReady(); return true; });
    return () => subscription.remove();
  }, [backToReady]));

  const coil = (candidates.data ?? []).find((item) => item.childId === params.childId);

  function setStartPart(part: { date?: Date; hours?: number; minutes?: number }) {
    const next = new Date(startedAt);
    if (part.date) next.setFullYear(part.date.getFullYear(), part.date.getMonth(), part.date.getDate());
    if (part.hours !== undefined) next.setHours(part.hours, part.minutes ?? 0, 0, 0);
    setStartedAt(next);
    setError(next.getTime() > Date.now() + 60_000 ? "Time can't be later than now" : null);
  }

  async function startWashing() {
    if (!coil || submitting.current) return;
    if (startedAt.getTime() > Date.now() + 60_000) { setError("Time can't be later than now"); return; }
    submitting.current = true;
    setError(null);
    try {
      await start.mutateAsync({
        childIds: [coil.childId], startedAt: startedAt.toISOString(),
        reference: reference.trim() || null, remarks: remarks.trim() || null, idempotencyKey: attemptKey,
      });
      router.navigate({ pathname: '/washing', params: { tab: 'in_washing', notice: `Washing started for ${coil.childCode}.` } });
    } catch (e) {
      const message = messageOf(e);
      if (/already in washing/i.test(message)) backToReady(`${coil.childCode} was just put in washing by someone else.`);
      else if (/already been washed/i.test(message)) backToReady(`Coil ${coil.childCode} has already been washed`);
      else if (/not available|cannot be washed|not found/i.test(message)) backToReady(`${message}.`);
      else if (/future/i.test(message)) setError("Time can't be later than now");
      else setError("Couldn't save. Check your connection and try again.");
    } finally {
      submitting.current = false;
    }
  }

  const title = coil ? `Start washing ${coil.childCode}` : 'Start washing';

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => backToReady()} accessibilityLabel="Back to Ready to wash" />
        <Appbar.Content title="Start washing" titleStyle={f.title} />
      </Appbar.Header>

      {!coil ? (
        <View style={[f.message, s.center]}>
          {candidates.isLoading ? <ActivityIndicator /> : candidates.isError ? <>
            <Text style={f.messageText}>Couldn&apos;t load this coil. Check your connection.</Text>
            <Button mode="outlined" onPress={() => void candidates.refetch()}>Retry</Button>
          </> : <>
            <Text style={f.messageText}>This coil is no longer ready to wash. It may have just been started by someone else.</Text>
            <Button mode="outlined" onPress={() => backToReady()}>Back to Ready to wash</Button>
          </>}
        </View>
      ) : (
        <KeyboardAvoidingView style={f.flex} behavior="padding">
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <View style={f.strip}>
              <View style={f.flex}>
                <Text style={f.small}>{coilFrom(coil.parentCode, coil.isOpening)}</Text>
                <Text style={[f.id, s.stripId]}>{coil.childCode}</Text>
              </View>
              <Text style={f.stripMeta}>{formatDecimal(coil.thicknessMm)} × {formatDecimal(coil.widthMm, false)} mm{'\n'}Before <Text style={s.strong}>{formatDecimal(coil.weightBeforeKg)} kg</Text></Text>
            </View>
            <View style={s.twoCol}>
              <Pressable style={f.flex} onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={`Start date ${formatLongDate(toIsoDate(startedAt))}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="Start date" value={formatLongDate(toIsoDate(startedAt))} editable={false} style={s.input}
                  right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} /></View>
              </Pressable>
              <Pressable style={s.timeField} onPress={() => setTimeOpen(true)} accessibilityRole="button" accessibilityLabel={`Start time ${hhmm(startedAt)}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="Start time" value={hhmm(startedAt)} editable={false} style={s.input}
                  right={<TextInput.Icon icon="clock-outline" color={c.primary} />} /></View>
              </Pressable>
            </View>
            <TextInput mode="outlined" label="Reference (optional)" value={reference} onChangeText={setReference} style={s.input} autoCapitalize="characters" />
            <TextInput mode="outlined" label="Remarks (optional)" placeholder="Add remarks" value={remarks} onChangeText={setRemarks} style={s.input} multiline />
            <Text style={f.info}>{coil.childCode} will move to In washing until its weight after washing is saved.</Text>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>

          <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
            <Button mode="contained" icon="water-outline" loading={start.isPending} disabled={start.isPending} onPress={() => void startWashing()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {start.isPending ? 'Starting…' : title}
            </Button>
            <Button mode="outlined" disabled={start.isPending} onPress={() => backToReady()} contentStyle={f.btnSecondary} style={f.btnShape}>Back to Ready to wash</Button>
          </View>
        </KeyboardAvoidingView>
      )}

      <DatePickerModal locale="en" mode="single" visible={dateOpen} date={startedAt} label="Start date" saveLabel="Select"
        validRange={{ endDate: new Date() }}
        onDismiss={() => setDateOpen(false)} onConfirm={({ date }) => { setDateOpen(false); if (date) setStartPart({ date }); }} />
      <TimePickerModal locale="en" visible={timeOpen} hours={startedAt.getHours()} minutes={startedAt.getMinutes()} use24HourClock label="Start time"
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
