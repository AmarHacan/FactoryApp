import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, IconButton, Menu, Portal, Snackbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAdmin } from '@/src/features/access/guards';
import { accessColors as c, ConfirmDialog, SaveFooter } from '@/src/features/access/ui';
import { useOpeningItems, useOpeningMachines, useOpeningSave, useOpeningSummary } from '@/src/features/opening/hooks';
import {
  isTyped, lineAfter, lineProblems, machineText, MAX_LINES, saveLabel, savedNotice, shippedStages, stageById, totalLine,
  type Line, type LineField, type LineProblem, type OpeningMachine,
} from '@/src/features/opening/opening-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Opening stock → a stage → Add (docs/39 FR-OPN-004, 008, 010, 012; OS-…-FIRST, LINES, SAVED, ERRORS): lines of ID,
 * thickness, width and the stage's weight, saved together in one transaction. A strip on a machine also names its
 * machine (FR-OPN-006; OS-PIP-MACHINE-…). See {n} lists what is saved, to fix or delete (FR-OPN-009). Admin only.
 */
export default function OpeningStockAddRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAdmin><OpeningStockAddScreen key={formKey} /></RequireAdmin>;
}

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});
const CONNECTION = 'Couldn’t save. Check your connection and try again; nothing is saved twice.';

function OpeningStockAddScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { stage: stageId } = useLocalSearchParams<{ stage?: string }>();
  const stage = stageById(stageId ?? '');
  const summary = useOpeningSummary(true);
  const onMachine = stage?.id === 'on_machine';
  const machines = useOpeningMachines(onMachine);
  const save = useOpeningSave();
  // null while the database part for See isn't applied: the link is hidden then.
  const seen = useOpeningItems(stage?.id);
  const [lines, setLines] = useState<Line[]>(() => [lineAfter(undefined, uuid())]);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<LineProblem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Where to go once the typed lines are discarded: back to the stages, or to See.
  const [discardTo, setDiscardTo] = useState<'back' | 'see' | null>(null);
  // FR-OPN-012: one key per attempt; it changes only after a save went through.
  const attemptKey = useRef(uuid());

  const typed = lines.filter(isTyped).length;
  const back = useCallback(() => router.navigate('/opening-stock'), [router]);
  const busy = save.isPending;
  const see = useCallback(() => router.push({ pathname: '/opening-stock-items', params: { stage: stageId ?? '' } }), [router, stageId]);
  const close = useCallback(() => { if (typed > 0 && !busy) setDiscardTo('back'); else back(); }, [typed, busy, back]);
  const openSee = () => { if (typed > 0 && !busy) setDiscardTo('see'); else see(); };

  // Android back asks too ("Discard {n} lines?"), only while this screen is shown (tab screens stay mounted).
  useBackTo(close);

  // A stage whose database part isn't applied yet (open_stock_save refuses it too).
  if (!stage || (summary.isSuccess && !shippedStages(summary.data?.part ?? 0).includes(stage.id))) {
    return (
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.BackAction onPress={back} />
          <Appbar.Content title="Opening stock" titleStyle={f.title} />
        </Appbar.Header>
        <View style={s.content}><Text style={s.info}>This stage isn&apos;t in the app yet.</Text></View>
      </View>
    );
  }

  const problems = lineProblems(lines, onMachine ? machines.data ?? [] : undefined);
  const shown = [...(tried ? problems : []), ...serverErrors];
  const errorsFor = (n: number) => shown.filter((problem) => problem.line === n);
  const hasError = (n: number, field: LineField) => shown.some((problem) => problem.line === n && problem.field === field);
  const entered = summary.data?.items[stage.id]?.count ?? 0;

  const update = (index: number, change: Partial<Line>) => {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...change } : line)));
    setServerErrors((current) => current.filter((problem) => problem.line !== index + 1));
    setFormError(null);
  };
  const addLine = () => {
    if (lines.length >= MAX_LINES) return;
    setLines((current) => [...current, lineAfter(current[current.length - 1], uuid())]);
  };
  const removeLine = (index: number) => {
    setLines((current) => (current.length === 1 ? [lineAfter(undefined, uuid())] : current.filter((_, i) => i !== index)));
    setServerErrors([]);  // line numbers moved
  };

  const onSave = () => {
    setTried(true);
    setFormError(null);
    if (problems.length > 0 || save.isPending) return;
    save.mutate({ stage: stage.id, lines, key: attemptKey.current }, {
      onSuccess: (result) => {
        if (!result.ok) { setServerErrors(result.errors); return; }
        attemptKey.current = uuid();
        setLines([lineAfter(undefined, uuid())]);
        setTried(false);
        setServerErrors([]);
        setToast(savedNotice(result.count, stage));
      },
      onError: (error) => setFormError((error as { message?: string } | null)?.message || CONNECTION),
    });
  };

  const label = saveLabel(lines.length, [...problems, ...serverErrors].sort((a, b) => a.line - b.line));

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={close} />
        <Appbar.Content title={stage.title} titleStyle={f.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Text style={s.info}>
            Joins {stage.joins} · {entered} entered here
            {seen.data && entered > 0 ? (
              <>
                {' · '}
                <Text style={s.link} onPress={openSee} accessibilityRole="link">See {entered}</Text>
              </>
            ) : null}
          </Text>
          {lines.map((line, index) => {
            const n = index + 1;
            return (
              <View key={line.key} style={s.line}>
                {onMachine ? (
                  <View>
                    <MachinePicker machines={machines.data ?? []} loading={machines.isPending} failed={machines.isError}
                      value={line.machineId} error={hasError(n, 'machine_id')} onPick={(machineId) => update(index, { machineId })} />
                    <HelperText type="info" visible style={s.noPad}>Only machines with a mold and gauge set.</HelperText>
                  </View>
                ) : null}
                <View style={s.lineTop}>
                  <Text style={s.lineNo}>{n}</Text>
                  <TextInput mode="outlined" dense label="ID on the tag" value={line.code} maxLength={40} autoCapitalize="characters"
                    autoCorrect={false} error={hasError(n, 'code')} style={s.flex} onChangeText={(text) => update(index, { code: text })} />
                  <IconButton icon="close" size={20} accessibilityLabel={`Remove line ${n}`} onPress={() => removeLine(index)} />
                </View>
                <View style={s.measures}>
                  <TextInput mode="outlined" dense label="Thick. (mm)" value={line.thicknessMm} keyboardType="decimal-pad" maxLength={10}
                    error={hasError(n, 'thickness_mm')} style={s.flex} onChangeText={(text) => update(index, { thicknessMm: text })} />
                  <TextInput mode="outlined" dense label="Width (mm)" value={line.widthMm} keyboardType="decimal-pad" maxLength={10}
                    error={hasError(n, 'width_mm')} style={s.flex} onChangeText={(text) => update(index, { widthMm: text })} />
                  <TextInput mode="outlined" dense label={`${stage.weightLabel} (kg)`} value={line.weightKg} keyboardType="decimal-pad"
                    maxLength={12} error={hasError(n, 'weight_kg')} style={s.flex} onChangeText={(text) => update(index, { weightKg: text })} />
                </View>
                {errorsFor(n).map((problem) => (
                  <HelperText key={`${problem.field}-${problem.message}`} type="error" visible style={s.noPad}>{problem.message}</HelperText>
                ))}
              </View>
            );
          })}
          <Button mode="outlined" icon="plus" onPress={addLine} disabled={lines.length >= MAX_LINES} style={s.start}>Add line</Button>
          {lines.length >= MAX_LINES ? <Text style={s.info}>At most {MAX_LINES} lines per save.</Text> : null}
          <Text style={s.total}>{totalLine(lines)}</Text>
        </ScrollView>
        <SaveFooter label={label} busy={save.isPending} onPress={onSave} error={formError} />
      </KeyboardAvoidingView>
      <ConfirmDialog visible={discardTo !== null} title={`Discard ${typed} line${typed === 1 ? '' : 's'}?`}
        body="They aren't saved yet." action="Discard" onCancel={() => setDiscardTo(null)}
        onConfirm={() => { const to = discardTo; setDiscardTo(null); if (to === 'see') see(); else back(); }} />
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

/** FR-OPN-006: one machine per line, from the active machines with a mold and gauge set. */
function MachinePicker({ machines, loading, failed, value, error, onPick }: {
  machines: readonly OpeningMachine[]; loading: boolean; failed: boolean; value: string; error: boolean; onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = machines.find((machine) => machine.id === value);
  const label = chosen ? machineText(chosen) : loading ? 'Loading machines…' : failed ? 'Couldn’t load machines' : 'Choose a machine';
  return (
    <Menu visible={open} onDismiss={() => setOpen(false)} anchor={
      <Button mode="outlined" icon="cog-outline" onPress={() => setOpen(true)} disabled={loading} textColor={error ? c.err : undefined}
        style={[s.pick, error ? s.pickError : null]} contentStyle={s.pickContent} accessibilityLabel={chosen ? `Machine: ${chosen.name}` : label}>
        {label}
      </Button>
    }>
      {machines.length === 0 ? <Menu.Item title="No machine has a mold and gauge set" disabled /> : null}
      {machines.map((machine) => (
        <Menu.Item key={machine.id} title={machineText(machine)} onPress={() => { setOpen(false); onPick(machine.id); }} />
      ))}
    </Menu>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  link: { color: c.primary, fontWeight: '700' },
  line: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 8, padding: 10 },
  lineTop: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  lineNo: { color: c.muted, fontSize: 14, fontWeight: '700', minWidth: 18, textAlign: 'center' },
  measures: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  noPad: { paddingHorizontal: 0, paddingVertical: 0 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  pick: { borderRadius: 10 },
  pickError: { borderColor: c.err },
  pickContent: { justifyContent: 'flex-start' },
  total: { color: c.fg, fontSize: 15, fontWeight: '700', paddingHorizontal: 4 },
});
