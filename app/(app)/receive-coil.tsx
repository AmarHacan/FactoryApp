import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReceiveCoil } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { formatDecimal, formatLongDate, fromIsoDate, kgToTonnes, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { firstProblemLabel, validateReceivingFields, type ReceivingField } from '@/src/features/receiving/services/receiving-validation';
import { DuplicateCoilIdError, ReceivingPostError, ReceivingService } from '@/src/features/receiving/services/receiving.service';

registerTranslation('en', en);

type Form = {
  coilId: string; thicknessMm: string; widthMm: string; weightKg: string; entryDate: string;
  source: string; biltyNumber: string; certificationReference: string;
};
const emptyForm = (): Form => ({
  coilId: '', thicknessMm: '', widthMm: '', weightKg: '', entryDate: toIsoDate(new Date()),
  source: '', biltyNumber: '', certificationReference: '',
});
const referenceLabels: [keyof Form, string, string][] = [
  ['source', 'Source', 'Source'],
  ['biltyNumber', 'Bilty / delivery document no.', 'Bilty no.'],
  ['certificationReference', 'Coil certificate reference', 'Certificate'],
];

export default function ReceiveCoilScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const mutation = useReceiveCoil(service);
  const submitting = useRef(false);

  const [form, setForm] = useState<Form>(emptyForm);
  const [touched, setTouched] = useState<Partial<Record<ReceivingField, boolean>>>({});
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [refsOpen, setRefsOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [coilIdTaken, setCoilIdTaken] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const errors = useMemo(() => validateReceivingFields(form), [form]);
  const problem = coilIdTaken ? 'Fix coil ID to continue' : firstProblemLabel(form, errors);
  const tonnes = kgToTonnes(form.weightKg);
  const today = toIsoDate(new Date());
  const dirty = JSON.stringify({ ...form, entryDate: '' }) !== JSON.stringify({ ...emptyForm(), entryDate: '' }) || form.entryDate !== today;
  const addedRefs = referenceLabels.filter(([key]) => form[key].trim()).map(([, , short]) => short);

  const set = (key: keyof Form) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === 'coilId') setCoilIdTaken(false);
  };
  const touch = (field: ReceivingField) => () => setTouched((current) => ({ ...current, [field]: true }));
  // Errors appear once the field was left, or immediately when a typed value is invalid (FR-REC-018).
  const shownError = (field: ReceivingField) => (touched[field] || form[field].trim() ? errors[field] : undefined);

  const reset = useCallback(() => {
    setForm(emptyForm()); setTouched({}); setStep('form'); setRefsOpen(false);
    setCoilIdTaken(false); setSaveError(null); setConfirmDiscard(false);
  }, []);
  const leave = useCallback(() => { reset(); router.navigate('/receiving'); }, [reset, router]);
  const requestClose = useCallback(() => {
    if (step === 'review') { setStep('form'); setSaveError(null); return; }
    if (dirty) setConfirmDiscard(true); else leave();
  }, [dirty, leave, step]);

  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { requestClose(); return true; });
    return () => subscription.remove();
  }, [requestClose]));

  const latestCoilId = useRef(form.coilId);
  latestCoilId.current = form.coilId;
  async function checkCoilId() {
    const id = form.coilId.trim();
    if (!id) return;
    try {
      const taken = await service.isCoilIdTaken(id);
      // Ignore a slow reply if the operator has edited the ID since the check started.
      if (latestCoilId.current.trim() === id) setCoilIdTaken(taken);
    } catch { /* checked again on save */ }
  }

  async function save() {
    if (submitting.current) return;
    submitting.current = true;
    setSaveError(null);
    try {
      const result = await mutation.mutateAsync({
        coilId: form.coilId, thicknessMm: form.thicknessMm, widthMm: form.widthMm, weightKg: form.weightKg,
        entryDate: form.entryDate, source: form.source.trim() || null, biltyNumber: form.biltyNumber.trim() || null,
        certificationReference: form.certificationReference.trim() || null,
      });
      reset();
      router.navigate({ pathname: '/receiving', params: { savedId: result.draft.id, savedCoil: result.draft.coilId, notice: 'saved' } });
    } catch (error) {
      if (error instanceof DuplicateCoilIdError) { setCoilIdTaken(true); setStep('form'); }
      else if (error instanceof ReceivingPostError) {
        reset();
        router.navigate({ pathname: '/receiving', params: { savedId: error.draft.id, savedCoil: error.draft.coilId, notice: 'unposted' } });
      } else setSaveError("Couldn't save. Check your connection and try again.");
    } finally {
      submitting.current = false;
    }
  }

  const unitField = (field: Exclude<ReceivingField, 'entryDate'>, label: string, unit: string) => (
    <View style={s.field}>
      <TextInput mode="outlined" label={label} value={form[field]} onChangeText={set(field)} onBlur={touch(field)}
        keyboardType="decimal-pad" error={Boolean(shownError(field))} right={<TextInput.Affix text={unit} />}
        style={s.input} accessibilityLabel={label} />
      <HelperText type={shownError(field) ? 'error' : 'info'} visible={Boolean(shownError(field)) || field === 'weightKg'}>
        {shownError(field) ?? (field === 'weightKg' && tonnes ? `= ${tonnes} t` : '')}
      </HelperText>
    </View>
  );

  const summary: [string, string][] = [
    ['Thickness', `${formatDecimal(form.thicknessMm, false)} mm`],
    ['Width', `${formatDecimal(form.widthMm, false)} mm`],
    ['Entry date', formatLongDate(form.entryDate)],
    ...referenceLabels.filter(([key]) => form[key].trim()).map(([key, , short]) => [short, form[key].trim()] as [string, string]),
  ];

  return (
    <View style={s.screen}>
      <Appbar.Header style={s.appbar} statusBarHeight={insets.top}>
        {step === 'form'
          ? <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel="Close" />
          : <Appbar.BackAction onPress={requestClose} accessibilityLabel="Back to edit" />}
        <Appbar.Content title={step === 'form' ? 'Receive coil' : 'Check before saving'} titleStyle={s.title} />
      </Appbar.Header>

      {/* SDK 54 renders Android edge-to-edge, so the window no longer resizes for the keyboard:
          padding is needed on Android as well as iOS to keep the focused field and footer visible. */}
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        {step === 'form' ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <View style={s.field}>
              <TextInput mode="outlined" label="Coil ID" placeholder="Enter tag ID" value={form.coilId}
                onChangeText={set('coilId')} onBlur={() => void checkCoilId()} autoCapitalize="characters" autoCorrect={false}
                error={coilIdTaken} style={[s.input, s.mono]} accessibilityLabel="Coil ID" />
              <HelperText type={coilIdTaken ? 'error' : 'info'}>
                {coilIdTaken ? 'This coil ID already exists. Use a different ID.' : 'Leave empty to get an automatic COIL-… ID.'}
              </HelperText>
            </View>

            <Text style={s.section}>Measurements</Text>
            <View style={s.two}>
              <View style={s.flex}>{unitField('thicknessMm', 'Thickness *', 'mm')}</View>
              <View style={s.flex}>{unitField('widthMm', 'Width *', 'mm')}</View>
            </View>
            {unitField('weightKg', 'Coil weight *', 'kg')}

            <View style={s.field}>
              <Pressable onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel={`Entry date, ${formatLongDate(form.entryDate)}. Change`}>
                <View pointerEvents="none">
                  <TextInput mode="outlined" label="Entry date *" value={formatLongDate(form.entryDate)} editable={false}
                    right={<TextInput.Icon icon="calendar-month-outline" color={c.primary} />} style={s.input} />
                </View>
              </Pressable>
              <HelperText type="info">{form.entryDate === today ? 'Today' : 'Pick the date the coil arrived.'}</HelperText>
            </View>

            <Pressable onPress={() => setRefsOpen((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded: refsOpen }}
              style={[s.refs, refsOpen || addedRefs.length ? s.refsSolid : null]}>
              <View style={s.flex}>
                <Text style={s.refsTitle}>{refsOpen || addedRefs.length ? 'References (optional)' : 'Add references (optional)'}</Text>
                <Text style={s.refsSub}>{addedRefs.length ? `Added: ${addedRefs.join(', ')}` : 'Source · Bilty no. · Certificate'}</Text>
              </View>
              <MaterialCommunityIcons name={refsOpen ? 'chevron-up' : 'chevron-down'} size={22} color={c.primary} />
            </Pressable>
            {refsOpen ? referenceLabels.map(([key, label]) => (
              <TextInput key={key} mode="outlined" label={label} value={form[key]} onChangeText={set(key)} style={s.input} />
            )) : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <View style={s.note} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-outline" size={18} color={c.warnFg} />
              <Text style={s.noteText}>Once saved, this coil is ready for Big Slitting and can&apos;t be edited or deleted. Compare these values with the coil tag.</Text>
            </View>
            <View style={s.card}>
              <View style={s.cardHead}>
                <Text style={s.small}>Coil ID</Text>
                <Text style={form.coilId.trim() ? s.coilId : s.cardHeadText}>{form.coilId.trim() || 'Assigned automatically when saved'}</Text>
              </View>
              {summary.slice(0, 2).map(([label, value]) => <SummaryRow key={label} label={label} value={value} />)}
              <View style={s.row}>
                <Text style={s.dt}>Weight</Text>
                <View style={s.alignEnd}>
                  <Text style={s.big}>{formatDecimal(form.weightKg)} kg</Text>
                  {tonnes ? <Text style={s.small}>= {tonnes} t</Text> : null}
                </View>
              </View>
              {summary.slice(2).map(([label, value], index, list) => <SummaryRow key={label} label={label} value={value} last={index === list.length - 1} />)}
            </View>
            {saveError ? <Text style={s.error} accessibilityRole="alert">{saveError}</Text> : null}
          </ScrollView>
        )}

        <View style={[s.foot, { paddingBottom: 14 + insets.bottom }]}>
          {step === 'form' ? (
            <Button mode="contained" disabled={problem !== null} icon={problem ? undefined : 'chevron-right'}
              onPress={() => setStep('review')} contentStyle={s.btn} labelStyle={s.btnLabel} style={s.btnShape}>
              {problem ?? 'Review coil'}
            </Button>
          ) : (
            <>
              <Button mode="contained" icon="check" loading={mutation.isPending} disabled={mutation.isPending}
                onPress={() => void save()} contentStyle={s.btn} labelStyle={s.btnLabel} style={s.btnShape}>
                {mutation.isPending ? 'Saving…' : 'Save coil'}
              </Button>
              <Button mode="outlined" disabled={mutation.isPending} onPress={() => { setStep('form'); setSaveError(null); }}
                contentStyle={s.btnSecondary} style={s.btnShape}>Back to edit</Button>
            </>
          )}
        </View>
      </KeyboardAvoidingView>

      <DatePickerModal locale="en" mode="single" visible={dateOpen} date={fromIsoDate(form.entryDate)}
        onDismiss={() => setDateOpen(false)} saveLabel="Select" label="Entry date"
        onConfirm={({ date }) => { setDateOpen(false); if (date) set('entryDate')(toIsoDate(date)); }} />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>Discard this coil?</Dialog.Title>
          <Dialog.Content><Text>The values you entered will be lost.</Text></Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>Keep editing</Button>
            <Button textColor={c.err} onPress={leave}>Discard</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

function SummaryRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.row, last ? s.rowLast : null]}>
      <Text style={s.dt}>{label}</Text>
      <Text style={s.dd}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.screen },
  flex: { flex: 1 },
  appbar: { backgroundColor: c.surface, borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 20, fontWeight: '700' },
  body: { gap: 4, padding: 16, paddingBottom: 24 },
  field: { gap: 0 },
  input: { backgroundColor: c.surface },
  mono: { fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo' }) },
  section: { color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginTop: 4, marginBottom: 8, textTransform: 'uppercase' },
  two: { flexDirection: 'row', gap: 10 },
  refs: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.outline, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1, flexDirection: 'row', minHeight: 52, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 8 },
  refsSolid: { borderStyle: 'solid' },
  refsTitle: { color: c.primary, fontSize: 14, fontWeight: '500' },
  refsSub: { color: c.muted, fontSize: 12 },
  note: { backgroundColor: c.warnBg, borderRadius: 10, flexDirection: 'row', gap: 8, padding: 12, marginBottom: 10 },
  noteText: { color: c.warnFg, flex: 1, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  cardHead: { borderBottomColor: c.soft, borderBottomWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  cardHeadText: { color: c.fg, fontSize: 15, fontWeight: '600' },
  coilId: { color: c.fg, fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo' }), fontSize: 16, fontWeight: '700' },
  small: { color: c.muted, fontSize: 12 },
  row: { alignItems: 'center', borderBottomColor: c.soft, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  rowLast: { borderBottomWidth: 0 },
  dt: { color: c.muted, fontSize: 14 },
  dd: { color: c.fg, flexShrink: 1, fontSize: 14, fontWeight: '500', marginLeft: 12, textAlign: 'right' },
  alignEnd: { alignItems: 'flex-end' },
  big: { color: c.fg, fontSize: 20, fontWeight: '700' },
  error: { color: c.err, fontSize: 14, marginTop: 12 },
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  btnShape: { borderRadius: 13 },
  btn: { minHeight: 52 },
  btnSecondary: { minHeight: 44 },
  btnLabel: { fontSize: 15, fontWeight: '600' },
});
