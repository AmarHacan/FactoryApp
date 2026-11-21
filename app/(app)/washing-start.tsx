import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, FlatList, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Searchbar, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, TimePickerModal } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatLongDate, formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { flowStyles as f, slittingColors as c } from '@/src/features/slitting/ui';
import { useStartWashing, useWashCandidates } from '@/src/features/washing/hooks';
import type { WashCandidate } from '@/src/features/washing/models';
import { WashingRepository } from '@/src/features/washing/repository';
import { formatMilli, hhmm, storedToMilli } from '@/src/features/washing/washing-math';

registerTranslation('en', en);

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 3) | 8).toString(16);
});
const joinNames = (names: string[]) => (names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** FR-WSH-002/003: tick the coils going into the tank, then check and start. */
export default function StartWashingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new WashingRepository(), []);
  const candidates = useWashCandidates(repository);
  const start = useStartWashing(repository);
  const submitting = useRef(false);

  const [step, setStep] = useState<'choose' | 'start'>('choose');
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [startedAt, setStartedAt] = useState<Date | null>(null);
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<string | null>(null);

  const reset = useCallback(() => {
    setStep('choose'); setSelected([]); setSearch(''); setStartedAt(null); setReference(''); setRemarks('');
    setError(null); setAttemptKey(null);
  }, []);
  // Tabs keep screens mounted; start fresh on every visit.
  useFocusEffect(useCallback(() => { reset(); }, [reset]));

  const close = useCallback(() => { reset(); router.navigate('/washing'); }, [reset, router]);
  const back = useCallback(() => { if (step === 'start') { setStep('choose'); setError(null); } else close(); }, [close, step]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  }, [back]));

  const all = useMemo(() => candidates.data ?? [], [candidates.data]);
  const chosen = all.filter((coil) => selected.includes(coil.childId));
  const chosenKg = chosen.reduce((sum, coil) => sum + storedToMilli(coil.weightBeforeKg), 0);
  const term = search.trim().toLowerCase();
  const shown = all.filter((coil) => !term || coil.childCode.toLowerCase().includes(term) || coil.parentCode.toLowerCase().includes(term));
  const effectiveStart = startedAt ?? new Date();

  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  function goToStart() {
    setStartedAt(new Date()); // FR-WSH-003: defaults to now, can be set earlier
    setAttemptKey(uuid());
    setError(null);
    setStep('start');
  }
  function setStartPart(part: { date?: Date; hours?: number; minutes?: number }) {
    const next = new Date(effectiveStart);
    if (part.date) next.setFullYear(part.date.getFullYear(), part.date.getMonth(), part.date.getDate());
    if (part.hours !== undefined) next.setHours(part.hours, part.minutes ?? 0, 0, 0);
    setStartedAt(next);
    setError(next.getTime() > Date.now() + 60_000 ? "Start time can't be in the future" : null);
  }

  async function startWashing() {
    if (!attemptKey || submitting.current || chosen.length === 0) return;
    if (effectiveStart.getTime() > Date.now() + 60_000) { setError("Start time can't be in the future"); return; }
    submitting.current = true;
    setError(null);
    try {
      const runId = await start.mutateAsync({
        childIds: chosen.map((coil) => coil.childId), startedAt: effectiveStart.toISOString(),
        reference: reference.trim() || null, remarks: remarks.trim() || null, idempotencyKey: attemptKey,
      });
      const codes = joinNames(chosen.map((coil) => coil.childCode));
      reset();
      router.navigate({ pathname: '/washing-run', params: { id: runId, notice: `Washing started for ${codes}.` } });
    } catch (e) {
      const message = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
      if (/already in washing|not available|cannot be washed|not found/i.test(message)) {
        setError(`${message}. The list has been refreshed; choose the coils again.`);
        setStep('choose'); setSelected([]); setAttemptKey(null);
        void candidates.refetch();
      } else if (/future/i.test(message)) {
        setError("Start time can't be in the future");
      } else {
        setError("Couldn't start the wash. Check your connection and try again.");
      }
    } finally {
      submitting.current = false;
    }
  }

  const renderCoil = ({ item, index }: { item: WashCandidate; index: number }) => {
    const on = selected.includes(item.childId);
    const from = item.washCount > 0
      ? `Washed ${item.washCount === 1 ? 'once' : `${item.washCount} times`} · ${formatShortDate(toIsoDate(new Date(item.lastWashedAt ?? '')))}`
      : `From ${item.parentCode} · not washed`;
    return (
      <Pressable onPress={() => toggle(item.childId)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
        accessibilityLabel={`${item.childCode}, ${from}, ${formatDecimal(item.widthMm, false)} millimetres, ${formatDecimal(item.weightBeforeKg)} kilograms`}
        style={({ pressed }) => [s.selGrid, f.row, index === shown.length - 1 ? f.rowLast : null, on ? f.rowNew : null, pressed ? f.rowPressed : null]}>
        <View style={[s.check, on ? s.checkOn : null]}>{on ? <MaterialCommunityIcons name="check" size={15} color={c.onPrimary} /> : null}</View>
        <View style={f.colMain}>
          <Text style={f.id} numberOfLines={1}>{item.childCode}</Text>
          <Text style={f.small} numberOfLines={1}>{from}</Text>
        </View>
        <Text style={[f.nv, f.right, s.colW]}>{formatDecimal(item.widthMm, false)}</Text>
        <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatDecimal(item.weightBeforeKg)}</Text>
      </Pressable>
    );
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        {step === 'choose'
          ? <Appbar.Action icon="close" onPress={close} accessibilityLabel="Close" />
          : <Appbar.BackAction onPress={back} accessibilityLabel="Back to coils" />}
        <Appbar.Content title={step === 'choose' ? 'Choose coils' : 'Start washing'} titleStyle={f.title} />
      </Appbar.Header>

      <KeyboardAvoidingView style={f.flex} behavior="padding">
        {step === 'choose' ? (
          <FlatList
            data={shown}
            keyExtractor={(coil) => coil.childId}
            renderItem={renderCoil}
            contentContainerStyle={s.content}
            keyboardShouldPersistTaps="handled"
            refreshing={candidates.isRefetching}
            onRefresh={() => void candidates.refetch()}
            ListHeaderComponent={<View style={s.header}>
              {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
              <Searchbar placeholder="Search coil ID" value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
              <View style={[s.selGrid, f.th]}>
                <View style={s.checkSpace} />
                <Text style={[f.thText, f.colMain]}>Coil · from</Text>
                <Text style={[f.thText, f.right, s.colW]}>W mm</Text>
                <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
              </View>
            </View>}
            ListEmptyComponent={candidates.isLoading ? (
              <View style={f.tableBody}>{[0, 1, 2].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
            ) : candidates.isError ? (
              <View style={[f.tableBody, f.message]}>
                <Text style={f.messageText}>Couldn&apos;t load coils. Check your connection.</Text>
                <Button mode="outlined" onPress={() => void candidates.refetch()}>Retry</Button>
              </View>
            ) : (
              <View style={[f.tableBody, f.message]}><Text style={f.messageText}>{all.length === 0 ? 'No coils are ready to wash. Child coils from Big Slitting appear here.' : 'No coils match. Clear the search.'}</Text></View>
            )}
            ListFooterComponent={<Text style={[f.info, s.footer]}>Child coils from Big Slitting and washed coils that need another wash are listed. Coils in the tank now aren&apos;t listed. A washed coil shows its weight after the last wash, which becomes its weight before the next one.</Text>}
          />
        ) : (
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <View>
              <View style={[f.grid, f.th]}>
                <Text style={[f.thText, f.colMain]}>Coil · from</Text>
                <Text style={[f.thText, f.right, s.colW]}>W mm</Text>
                <Text style={[f.thText, f.right, s.colKg]}>kg before</Text>
              </View>
              {chosen.map((coil, index) => (
                <View key={coil.childId} style={[f.grid, f.row, index === chosen.length - 1 ? f.rowLast : null]}>
                  <View style={f.colMain}><Text style={f.id}>{coil.childCode}</Text><Text style={f.small}>From {coil.parentCode}</Text></View>
                  <Text style={[f.nv, f.right, s.colW]}>{formatDecimal(coil.widthMm, false)}</Text>
                  <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatDecimal(coil.weightBeforeKg)}</Text>
                </View>
              ))}
            </View>
            <View style={s.twoCol}>
              <Pressable style={f.flex} onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={`Start date ${formatLongDate(toIsoDate(effectiveStart))}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="Start date" value={formatLongDate(toIsoDate(effectiveStart))} editable={false} style={s.input}
                  right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} /></View>
              </Pressable>
              <Pressable style={s.timeField} onPress={() => setTimeOpen(true)} accessibilityRole="button" accessibilityLabel={`Start time ${hhmm(effectiveStart)}. Change`}>
                <View pointerEvents="none"><TextInput mode="outlined" label="Start time" value={hhmm(effectiveStart)} editable={false} style={s.input}
                  right={<TextInput.Icon icon="clock-outline" color={c.primary} />} /></View>
              </Pressable>
            </View>
            <TextInput mode="outlined" label="Reference (optional)" value={reference} onChangeText={setReference} style={s.input} autoCapitalize="characters" />
            <TextInput mode="outlined" label="Remarks (optional)" value={remarks} onChangeText={setRemarks} style={s.input} multiline />
            <Text style={f.info}>{joinNames(chosen.map((coil) => coil.childCode))} will show as In washing and can&apos;t be picked for anything else until {chosen.length === 1 ? 'it is' : 'they are'} weighed out. Weights aren&apos;t asked for now; they&apos;re entered as each coil comes out.</Text>
            {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
        )}

        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'choose' ? (
            <Button mode="contained" disabled={chosen.length === 0} icon={chosen.length ? 'chevron-right' : undefined} onPress={goToStart}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {chosen.length ? `Next: ${chosen.length} coil${chosen.length === 1 ? '' : 's'} · ${formatMilli(chosenKg)} kg` : 'Tick the coils going into the tank'}
            </Button>
          ) : <>
            <Button mode="contained" icon="water-outline" loading={start.isPending} disabled={start.isPending} onPress={() => void startWashing()}
              contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>
              {start.isPending ? 'Starting…' : `Start washing ${chosen.length} coil${chosen.length === 1 ? '' : 's'}`}
            </Button>
            <Button mode="outlined" disabled={start.isPending} onPress={back} contentStyle={f.btnSecondary} style={f.btnShape}>Back to coils</Button>
          </>}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale="en" mode="single" visible={dateOpen} date={effectiveStart} label="Start date" saveLabel="Select"
        validRange={{ endDate: new Date() }}
        onDismiss={() => setDateOpen(false)} onConfirm={({ date }) => { setDateOpen(false); if (date) setStartPart({ date }); }} />
      <TimePickerModal locale="en" visible={timeOpen} hours={effectiveStart.getHours()} minutes={effectiveStart.getMinutes()} use24HourClock label="Start time"
        onDismiss={() => setTimeOpen(false)} onConfirm={({ hours, minutes }) => { setTimeOpen(false); setStartPart({ hours, minutes }); }} />
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 14, paddingBottom: 24 },
  header: { gap: 10 },
  selGrid: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 10 },
  check: { alignItems: 'center', borderColor: c.outline, borderRadius: 4, borderWidth: 2, height: 22, justifyContent: 'center', width: 22 },
  checkOn: { backgroundColor: c.primary, borderColor: c.primary },
  checkSpace: { width: 22 },
  colW: { width: 52 },
  colKg: { width: 66 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  footer: { marginTop: 12 },
  twoCol: { flexDirection: 'row', gap: 8 },
  timeField: { width: 130 },
  input: { backgroundColor: c.surface },
  error: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
});
