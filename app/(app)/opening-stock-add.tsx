import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, IconButton, Menu, Portal, Snackbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { accessColors as c, ConfirmDialog, SaveFooter } from '@/src/features/access/ui';
import { useGauges } from '@/src/features/gauges/hooks';
import { gaugeRange } from '@/src/features/gauges/gauges-logic';
import { useMolds } from '@/src/features/molds/hooks';
import { moldLabel, moldSubtitle, sortMolds } from '@/src/features/molds/molds-logic';
import { useOpeningItems, useOpeningMachines, useOpeningSave, useOpeningSummary } from '@/src/features/opening/hooks';
import {
  bundleProblems, isTyped, lineAfter, lineProblems, machineText, MAX_LINES, saveLabel, savedNotice, shippedStages, stageById, stageText, totalLine,
  type BundleSetup, type Line, type LineField, type LineProblem,
} from '@/src/features/opening/opening-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { factoryDate } from '@/src/lib/factory-time';
import { useText } from '@/src/i18n/language';
import { countText } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Opening stock → a stage → Add (docs/39 FR-OPN-004, 008, 010, 012; OS-…-FIRST, LINES, SAVED, ERRORS): lines of ID,
 * thickness, width and the stage's weight, saved together in one transaction. A strip on a machine also names its
 * machine (FR-OPN-006; OS-PIP-MACHINE-…). Pipe bundles take a mold and gauge once, then lines of an optional ID, pipes
 * and weight (FR-OPN-007; OS-PIP-BUNDLE-…). See {n} lists what is saved, to fix or delete (FR-OPN-009). Admin only.
 */
export default function OpeningStockAddRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAccess op="opening_stock.enter"><OpeningStockAddScreen key={formKey} /></RequireAccess>;
}

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
  const r = (Math.random() * 16) | 0;
  return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});

function OpeningStockAddScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const { stage: stageId } = useLocalSearchParams<{ stage?: string }>();
  const stage = stageById(stageId ?? '');
  const summary = useOpeningSummary(true);
  const onMachine = stage?.id === 'on_machine';
  const bundles = stage?.id === 'bundles';
  const machines = useOpeningMachines(onMachine);
  const molds = useMolds();
  const gauges = useGauges();
  const [setup, setSetup] = useState<BundleSetup>({ moldId: '', gaugeId: '' });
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
          <Appbar.Content title={t('settings.opening.title')} titleStyle={f.title} />
        </Appbar.Header>
        <View style={s.content}><Text style={s.info}>{t('opening.notBuilt')}</Text></View>
      </View>
    );
  }

  const problems = bundles ? bundleProblems(lines, setup, factoryDate(new Date()), t)
    : lineProblems(lines, onMachine ? machines.data ?? [] : undefined, t);
  const words = stageText(stage, t);
  const shown = [...(tried ? problems : []), ...serverErrors];
  // Mold and gauge problems show under their fields at the top (they are reported on line 1).
  const isSetup = (problem: LineProblem) => problem.field === 'mold_id' || problem.field === 'gauge_id';
  const setupError = (field: LineField) => shown.find((problem) => problem.field === field)?.message ?? null;
  const errorsFor = (n: number) => shown.filter((problem) => problem.line === n && !isSetup(problem));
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
    save.mutate({ stage: stage.id, lines, key: attemptKey.current, setup: bundles ? setup : undefined }, {
      onSuccess: (result) => {
        if (!result.ok) { setServerErrors(result.errors); return; }
        attemptKey.current = uuid();
        setLines([lineAfter(undefined, uuid())]);
        setTried(false);
        setServerErrors([]);
        setToast(savedNotice(result.count, stage, t));
      },
      onError: (error) => setFormError((error as { message?: string } | null)?.message || t('opening.saveOffline')),
    });
  };

  const label = saveLabel(lines.length, [...problems, ...serverErrors].sort((a, b) => a.line - b.line), t);

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={close} />
        <Appbar.Content title={words.title} titleStyle={f.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Text style={s.info}>
            {t('opening.joins', { joins: words.joins, n: entered })}
            {seen.data && entered > 0 ? (
              <>
                {' · '}
                <Text style={s.link} onPress={openSee} accessibilityRole="link">{t('opening.see', { n: entered })}</Text>
              </>
            ) : null}
          </Text>
          {bundles ? (
            <BundleSetupFields setup={setup} molds={molds} gauges={gauges} moldError={setupError('mold_id')} gaugeError={setupError('gauge_id')}
              onChange={(next) => {
                setSetup(next);
                setServerErrors((current) => current.filter((problem) => !isSetup(problem)));
                setFormError(null);
              }} />
          ) : null}
          {lines.map((line, index) => {
            const n = index + 1;
            return (
              <View key={line.key} style={s.line}>
                {onMachine ? (
                  <View>
                    <Picker icon="cog-outline" name={t('opening.machine')} placeholder={machines.isPending ? t('machines.loading') : t('opening.chooseMachine')} empty={t('opening.noMachine')}
                      options={(machines.data ?? []).map((machine) => ({ id: machine.id, label: machineText(machine, t), short: machine.name }))}
                      disabled={machines.isPending} failed={machines.isError}
                      value={line.machineId} error={hasError(n, 'machine_id')} onPick={(machineId) => update(index, { machineId })} />
                    <HelperText type="info" visible style={s.noPad}>{t('opening.onlyMachines')}</HelperText>
                  </View>
                ) : null}
                <View style={s.lineTop}>
                  <Text style={s.lineNo}>{n}</Text>
                  <TextInput mode="outlined" dense label={bundles ? t('opening.label.bundleId') : t('opening.label.tagId')} value={line.code} maxLength={40}
                    autoCapitalize="characters" autoCorrect={false} error={hasError(n, 'code')} style={s.flex}
                    onChangeText={(text) => update(index, { code: text })} />
                  <IconButton icon="close" size={20} accessibilityLabel={t('opening.removeLine', { n })} onPress={() => removeLine(index)} />
                </View>
                {bundles ? (
                  <View style={s.measures}>
                    <TextInput mode="outlined" dense label={t('opening.label.pipes')} value={line.pipes} keyboardType="number-pad" maxLength={9}
                      error={hasError(n, 'pipes_qty')} style={s.flex} onChangeText={(text) => update(index, { pipes: text })} />
                    <TextInput mode="outlined" dense label={`${words.weightLabel} (kg)`} value={line.weightKg} keyboardType="decimal-pad"
                      maxLength={12} error={hasError(n, 'weight_kg')} style={s.flex} onChangeText={(text) => update(index, { weightKg: text })} />
                  </View>
                ) : <View style={s.measures}>
                  <TextInput mode="outlined" dense label={t('opening.label.thick')} value={line.thicknessMm} keyboardType="decimal-pad" maxLength={10}
                    error={hasError(n, 'thickness_mm')} style={s.flex} onChangeText={(text) => update(index, { thicknessMm: text })} />
                  <TextInput mode="outlined" dense label={t('molds.label.width')} value={line.widthMm} keyboardType="decimal-pad" maxLength={10}
                    error={hasError(n, 'width_mm')} style={s.flex} onChangeText={(text) => update(index, { widthMm: text })} />
                  <TextInput mode="outlined" dense label={`${words.weightLabel} (kg)`} value={line.weightKg} keyboardType="decimal-pad"
                    maxLength={12} error={hasError(n, 'weight_kg')} style={s.flex} onChangeText={(text) => update(index, { weightKg: text })} />
                </View>}
                {errorsFor(n).map((problem) => (
                  <HelperText key={`${problem.field}-${problem.message}`} type="error" visible style={s.noPad}>{problem.message}</HelperText>
                ))}
              </View>
            );
          })}
          <Button mode="outlined" icon="plus" onPress={addLine} disabled={lines.length >= MAX_LINES} style={s.start}>{t('opening.addLine')}</Button>
          {lines.length >= MAX_LINES ? <Text style={s.info}>{t('opening.maxLines', { n: MAX_LINES })}</Text> : null}
          <Text style={s.total}>{totalLine(lines, t)}</Text>
        </ScrollView>
        <SaveFooter label={label} busy={save.isPending} onPress={onSave} error={formError} />
      </KeyboardAvoidingView>
      <ConfirmDialog visible={discardTo !== null} title={countText(t, 'opening.discard', typed)}
        body={t('opening.discardBody')} action={t('opening.discardAction')} onCancel={() => setDiscardTo(null)}
        onConfirm={() => { const to = discardTo; setDiscardTo(null); if (to === 'see') see(); else back(); }} />
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

/**
 * FR-OPN-007: the mold (with its size and strip width) and the gauge (with its range) once for all lines; only active
 * ones, and only the gauges of the chosen mold. Changing the mold clears the gauge.
 */
function BundleSetupFields({ setup, molds, gauges, moldError, gaugeError, onChange }: {
  setup: BundleSetup;
  molds: ReturnType<typeof useMolds>;
  gauges: ReturnType<typeof useGauges>;
  moldError: string | null;
  gaugeError: string | null;
  onChange: (setup: BundleSetup) => void;
}) {
  const activeMolds = sortMolds((molds.data ?? []).filter((mold) => mold.isActive));
  const mold = activeMolds.find((item) => item.id === setup.moldId);
  const moldGauges = (gauges.data ?? []).filter((gauge) => gauge.isActive && gauge.moldId === setup.moldId);
  const { t } = useText();
  return (
    <View style={s.line}>
      <Picker icon="pipe" name={t('opening.moldAll')} placeholder={molds.isPending ? t('molds.loading') : t('gauges.chooseMold')} empty={t('opening.noMold')} value={setup.moldId}
        options={activeMolds.map((item) => ({ id: item.id, label: moldLabel(item), short: item.code }))}
        disabled={molds.isPending} failed={molds.isError} error={Boolean(moldError)}
        onPick={(moldId) => onChange({ moldId, gaugeId: moldId === setup.moldId ? setup.gaugeId : '' })} />
      {mold ? <HelperText type="info" visible style={s.noPad}>{moldSubtitle(mold, t)}</HelperText> : null}
      {moldError ? <HelperText type="error" visible style={s.noPad}>{moldError}</HelperText> : null}
      <Picker icon="ruler" name={t('opening.gaugeAll')} placeholder={!mold ? t('opening.moldFirst') : gauges.isPending ? t('gauges.loading') : t('opening.chooseGauge')}
        empty={mold ? t('opening.noGauge', { mold: mold.code }) : t('opening.noGaugeThis')} value={setup.gaugeId}
        options={moldGauges.map((gauge) => ({ id: gauge.id, label: `${gauge.name} · ${gaugeRange(gauge)}`, short: gauge.name }))}
        disabled={gauges.isPending || !mold} failed={gauges.isError} error={Boolean(gaugeError)}
        onPick={(gaugeId) => onChange({ ...setup, gaugeId })} />
      {gaugeError ? <HelperText type="error" visible style={s.noPad}>{gaugeError}</HelperText> : null}
    </View>
  );
}

/** A choice from a short list as an outlined button with a menu (machine per line; mold and gauge for bundles). */
function Picker({ icon, name, placeholder, empty, options, disabled, failed, value, error, onPick }: {
  icon: string; name: string; placeholder: string; empty: string;
  options: readonly { id: string; label: string; short: string }[];
  disabled: boolean; failed: boolean; value: string; error: boolean; onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.id === value);
  const { t } = useText();
  const label = chosen ? chosen.label : failed ? t('opening.listFailed') : placeholder;
  return (
    <Menu visible={open} onDismiss={() => setOpen(false)} anchor={
      <Button mode="outlined" icon={icon} onPress={() => setOpen(true)} disabled={disabled} textColor={error ? c.err : undefined}
        style={[s.pick, error ? s.pickError : null]} contentStyle={s.pickContent} accessibilityLabel={chosen ? `${name}: ${chosen.short}` : label}>
        {label}
      </Button>
    }>
      {options.length === 0 ? <Menu.Item title={empty} disabled /> : null}
      {options.map((option) => (
        <Menu.Item key={option.id} title={option.label} onPress={() => { setOpen(false); onPick(option.id); }} />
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
