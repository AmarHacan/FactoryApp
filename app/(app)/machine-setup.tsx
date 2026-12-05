import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Modal, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { accessColors as c, ConfirmDialog, SaveFooter } from '@/src/features/access/ui';
import { useGauges } from '@/src/features/gauges/hooks';
import { useMachines, useOperatorCandidates, useSaveSetup } from '@/src/features/machines/hooks';
import {
  addOperatorsLabel, busyLine, candidateGroups, chooseMold, draftOf, gaugeHint, gaugeOptions, gaugePickHeader, gaugeValue, hasChanges,
  inactiveLine, leaveBody, leavesNoOperator, leaveTitle, machineLocks, machinesByOperator, moldHint, moldOptions, moldPickHeader, moldValue, nameInitials,
  nobodyLoads, noOperatorBody, noOperatorTitle, operatorLine, personInitials, personName, savedNotice, setupChanged, setupSaveLabel,
  type Draft, type Machine,
} from '@/src/features/machines/machines-logic';
import { Dropdown, MachineCard, machineStyles as m, Notice, OperatorRow, PickRow } from '@/src/features/machines/ui';
import { useMolds } from '@/src/features/molds/hooks';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { leaveVia, setLeaveGuard } from '@/src/lib/leave-guard';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Manage machines → a machine (docs/38 SET-MM-SETUP; FR-PIP-023, 025, 026, FR-SET-006–011): the machine card, Mold and
 * Gauge dropdowns, Operators, Edit machine and one Save {machine}. Each section is editable only with its operation
 * (Set mold & gauge, Assign operators, Add / edit machines); a busy machine locks mold and gauge, an inactive one locks
 * everything but Edit machine. The database checks the same rules (PROP-019). Leaving with unsaved changes asks first
 * (FR-SET-013, SET-MM-LEAVE): header Back, Android back, a tab press and Edit machine all go through src/lib/leave-guard.
 */
export default function MachineSetupRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  // Keyed by machine and by visit: changes never carry over to another machine or the next opening. The leave guard
  // (FR-SET-013) is asked before the screen loses focus; the new key applies only after, so Leave drops the changes.
  const formKey = useFreshFormKey();
  return <RequireAccess process="machines"><MachineSetupScreen key={`${id ?? ''}:${formKey}`} /></RequireAccess>;
}

function MachineSetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const params = useLocalSearchParams<{ id?: string; notice?: string }>();
  const { can } = useAccess();
  const machines = useMachines();
  const machine = machines.data?.find((item) => item.id === params.id);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  const back = () => leaveVia(() => router.navigate('/manage-machines'));
  useBackTo(back);

  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  return (
    <View style={f.screen}>
      {header(machine?.name ?? t('machines.title.machine'))}
      {machine && machines.data ? (
        <Setup machine={machine} all={machines.data} onToast={setToast}
          can={{ setup: can('machines.set_mold_gauge'), assign: can('operators.assign'), edit: can('machines.edit') }} />
      ) : (
        <View style={s.content}>
          {machines.isError ? (
            <>
              <Text style={m.muted}>{t('machines.loadOneFailed')}</Text>
              <Button mode="outlined" onPress={() => { void machines.refetch(); }} style={s.start}>{t('common.retry')}</Button>
            </>
          ) : <Text style={m.muted}>{machines.data ? t('machines.gone') : t('machines.loadingOne')}</Text>}
        </View>
      )}
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

function Setup({ machine, all, can, onToast }: {
  machine: Machine; all: readonly Machine[]; can: { setup: boolean; assign: boolean; edit: boolean }; onToast: (text: string) => void;
}) {
  const router = useRouter();
  const { t, language, dayMonth } = useText();
  const molds = useMolds();
  const gauges = useGauges();
  const candidates = useOperatorCandidates(can.assign);
  const save = useSaveSetup();
  const locks = machineLocks(machine, can);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [pick, setPick] = useState<'mold' | 'gauge' | null>(null);
  const [moldSearch, setMoldSearch] = useState('');
  const [sheet, setSheet] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // FR-SET-013: where the person was going when Leave was asked (null: no dialog).
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const dirty = useRef(false);

  // FR-SET-006: changes live on the phone only while this screen is open. FR-SET-013: while it is open, leaving with
  // changes asks first (header Back and Android back both use `back`, above).
  useFocusEffect(useCallback(() => {
    const removeGuard = setLeaveGuard((proceed) => {
      if (!dirty.current) return false;
      setLeaving(() => proceed);
      return true;
    });
    return () => {
      removeGuard();
      setDraft(null); setPick(null); setSheet(false); setFormError(null); setLeaving(null);
    };
  }, []));

  // The draft, kept consistent with what is saved now (after a reload or a partly saved change).
  const base = draftOf(machine);
  const raw = draft ?? base;
  const current = new Set(machine.operators.map((op) => op.userId));
  const eff: Draft = {
    moldId: locks.setup ? raw.moldId : base.moldId,
    gaugeId: locks.setup ? raw.gaugeId : base.gaugeId,
    added: locks.operators ? raw.added.filter((cand) => !current.has(cand.userId)) : [],
    removed: locks.operators ? raw.removed.filter((userId) => current.has(userId)) : [],
  };
  const update = (next: Draft) => { setDraft(next); setFormError(null); };
  dirty.current = hasChanges(machine, eff);

  const fullMold = eff.moldId === machine.mold?.id ? machine.mold : molds.data?.find((item) => item.id === eff.moldId) ?? null;
  const fullGauge = eff.gaugeId === machine.gauge?.id ? machine.gauge : gauges.data?.find((item) => item.id === eff.gaugeId) ?? null;
  const hintState = locks.setup ? 'edit' : locks.busy ? 'busy' : 'view';
  const byOperator = machinesByOperator(all);
  const operators = [...machine.operators].sort((a, b) => personName(a).localeCompare(personName(b)));
  // Dates in Chinese form only; English keeps the format it had.
  const day = language === 'zh' ? dayMonth : undefined;

  const onPickMold = (moldId: string) => { update(chooseMold(eff, moldId)); setPick(null); setMoldSearch(''); };
  const onPickGauge = (gaugeId: string) => { update({ ...eff, gaugeId }); setPick(null); };

  const doSave = () => {
    setConfirm(false);
    const setup = setupChanged(machine, eff) ? { moldId: eff.moldId, gaugeId: eff.gaugeId } : null;
    const notice = savedNotice(machine.name, {
      setup: setup ? { mold: fullMold?.code ?? t('machines.noMoldLower'), gauge: fullGauge?.name ?? t('machines.noGaugeShort') } : null,
      added: eff.added.map((cand) => cand.name),
      removed: operators.filter((op) => eff.removed.includes(op.userId)).map((op) => personName(op, t)),
    }, t);
    save.mutate({ machineId: machine.id, setup, add: eff.added.map((cand) => cand.userId), remove: eff.removed }, {
      // FR-SET-011: stay on the machine; the button goes back to No changes.
      onSuccess: () => { setDraft(null); setPick(null); onToast(notice); },
      onError: (error) => setFormError(errorText(error) || SAVE_CONNECTION_ERROR),
    });
  };
  const onSave = () => {
    if (!hasChanges(machine, eff) || save.isPending) return;
    if (leavesNoOperator(machine, eff)) setConfirm(true); // FR-SET-007: a warning only.
    else doSave();
  };

  const groups = candidateGroups(candidates.data ?? [], machine.id, eff.added.map((cand) => cand.userId), t);
  const openSheet = () => { setChosen([]); setSheet(true); setPick(null); };
  const addChosen = () => {
    const picked = (candidates.data ?? []).filter((cand) => chosen.includes(cand.userId));
    update({ ...eff, added: [...eff.added, ...picked] });
    setSheet(false);
  };
  const toggle = (userId: string) => setChosen((now) => (now.includes(userId) ? now.filter((x) => x !== userId) : [...now, userId]));

  const mold = fullMold;
  const showFooter = locks.setup || locks.operators;

  return (
    <>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <MachineCard machine={machine} />
        {locks.inactive ? <Notice tone="off" text={inactiveLine(machine.name, t)} /> : null}
        {locks.busy && machine.run ? <Notice tone="warn" text={busyLine(machine.run, t)} /> : null}

        <Dropdown label={t('molds.title.mold')} value={moldValue(mold, t)} hint={moldHint(mold, hintState, t)} open={pick === 'mold'}
          onToggle={locks.setup && molds.data ? () => setPick(pick === 'mold' ? null : 'mold') : undefined}
          options={moldOptions(molds.data ?? [], machine, moldSearch, t)} selectedId={eff.moldId} onPick={onPickMold}
          empty={t('gauges.pick.none')}
          top={(
            <View style={s.pickTop}>
              <Searchbar placeholder={t('machines.searchMold')} value={moldSearch} onChangeText={setMoldSearch} style={f.search} inputStyle={f.searchInput} />
              <Text style={s.pickHead}>{moldPickHeader(molds.data ?? [], t)}</Text>
            </View>
          )} />
        <Dropdown label={t('gauges.title.gauge')} value={gaugeValue(fullGauge, t)} hint={locks.setup && mold ? gaugeHint(mold.code, t) : null} open={pick === 'gauge'}
          onToggle={locks.setup && mold && gauges.data ? () => setPick(pick === 'gauge' ? null : 'gauge') : undefined}
          options={gaugeOptions(gauges.data ?? [], eff.moldId, machine, t)} selectedId={eff.gaugeId} onPick={onPickGauge}
          empty={mold ? t('machines.noGauges', { mold: mold.code }) : undefined}
          top={mold ? <Text style={[s.pickHead, s.pickTop]}>{gaugePickHeader(mold.code, t)}</Text> : undefined} />

        <Text style={m.sectionLabel}>{t('machines.operators')}</Text>
        <View style={s.ops}>
          {operators.map((op) => {
            const removed = eff.removed.includes(op.userId);
            return (
              <OperatorRow key={op.userId} initials={personInitials(op)} name={personName(op, t)} state={removed ? 'removed' : 'saved'}
                line={operatorLine(op.since, (byOperator.get(op.userId) ?? []).filter((name) => name !== machine.name), t, day)}
                onRemove={locks.operators ? () => update({ ...eff, removed: [...eff.removed, op.userId] }) : undefined}
                onUndo={locks.operators ? () => update({ ...eff, removed: eff.removed.filter((userId) => userId !== op.userId) }) : undefined} />
            );
          })}
          {eff.added.map((cand) => (
            <OperatorRow key={cand.userId} initials={nameInitials(cand.name)} name={cand.name} state="added" line=""
              onRemove={() => update({ ...eff, added: eff.added.filter((x) => x.userId !== cand.userId) })} />
          ))}
          {operators.length === 0 && eff.added.length === 0
            ? <Text style={s.opsEmpty}>{locks.operators ? t('machines.noOperatorYet') : t('machines.noOperatorDot')}</Text> : null}
        </View>
        {locks.operators ? (
          <Button mode="outlined" icon="account-plus-outline" onPress={openSheet} style={s.btn} contentStyle={s.btnContent}>{t('machines.assign')}</Button>
        ) : null}
        {locks.edit ? (
          <Button mode="outlined" icon="pencil-outline" onPress={() => leaveVia(() => router.push({ pathname: '/machine-edit', params: { id: machine.id } }))}
            style={s.btn} contentStyle={s.btnContent}>{t('machines.edit')}</Button>
        ) : null}
      </ScrollView>
      {showFooter ? (
        <SaveFooter label={setupSaveLabel(machine.name, machine, eff, t)} busy={save.isPending} disabled={!hasChanges(machine, eff)}
          onPress={onSave} error={formError} />
      ) : null}

      <ConfirmDialog visible={confirm} title={noOperatorTitle(machine.name, t)} body={noOperatorBody(machine.name, t)} action={t('machines.action.save')}
        onCancel={() => setConfirm(false)} onConfirm={doSave} />
      <ConfirmDialog visible={leaving !== null} title={leaveTitle(machine.name, t)} body={leaveBody(machine, eff, t)} action={t('machines.action.leave')} cancel={t('machines.action.stay')}
        onCancel={() => setLeaving(null)} onConfirm={() => { const go = leaving; setLeaving(null); setDraft(null); go?.(); }} />

      <Portal>
        <Modal visible={sheet} onDismiss={() => setSheet(false)} contentContainerStyle={s.sheet}>
          <Text style={s.sheetTitle}>{t('machines.sheet.title', { name: machine.name })}</Text>
          <Text style={m.muted}>{t('machines.sheet.who')}</Text>
          {candidates.isLoading ? <Text style={m.muted}>{t('settings.tolerance.loading')}</Text> : null}
          {candidates.isError ? (
            <View style={s.sheetMessage}>
              <Text style={m.muted}>{t('machines.sheet.loadFailed')}</Text>
              <Button mode="outlined" onPress={() => { void candidates.refetch(); }}>{t('common.retry')}</Button>
            </View>
          ) : null}
          {candidates.data && candidates.data.length === 0 ? <Notice tone="warn" text={nobodyLoads(t)} /> : null}
          {candidates.data && candidates.data.length > 0 ? (
            <ScrollView style={s.sheetList}>
              {groups.free.length > 0 ? <Text style={[m.sectionLabel, s.groupTitle]}>{t('machines.sheet.free')}</Text> : null}
              {groups.free.map((cand) => (
                <PickRow key={cand.userId} name={cand.name} sub={cand.sub} checked={chosen.includes(cand.userId)} onPress={() => toggle(cand.userId)} />
              ))}
              {groups.elsewhere.length > 0 ? <Text style={[m.sectionLabel, s.groupTitle]}>{t('machines.sheet.elsewhere')}</Text> : null}
              {groups.elsewhere.map((cand) => (
                <PickRow key={cand.userId} name={cand.name} sub={cand.sub} checked={chosen.includes(cand.userId)} onPress={() => toggle(cand.userId)} />
              ))}
              {groups.free.length === 0 && groups.elsewhere.length === 0
                ? <Text style={m.muted}>{t('machines.sheet.everyone', { name: machine.name })}</Text> : null}
            </ScrollView>
          ) : null}
          <Button mode="contained" onPress={addChosen} disabled={chosen.length === 0} style={s.btn} contentStyle={s.btnContent}>
            {addOperatorsLabel(chosen.length, t)}
          </Button>
        </Modal>
      </Portal>
    </>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 320 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  pickTop: { gap: 6, padding: 10 },
  pickHead: { color: c.muted, fontSize: 12 },
  ops: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  opsEmpty: { color: c.muted, fontSize: 14, padding: 14 },
  btn: { borderRadius: 13 },
  btnContent: { minHeight: 48 },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, bottom: 0, gap: 10, left: 0, maxHeight: '85%',
    padding: 16, position: 'absolute', right: 0 },
  sheetTitle: { color: c.fg, fontSize: 18, fontWeight: '700' },
  sheetMessage: { alignItems: 'flex-start', gap: 10 },
  sheetList: { maxHeight: 360 },
  groupTitle: { marginBottom: 4, marginTop: 8 },
});
