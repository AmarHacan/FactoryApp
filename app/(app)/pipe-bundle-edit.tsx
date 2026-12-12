import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { isLocked, pmChanges, pmFormFrom, savedToast, toPayload } from '@/src/features/process-edit/edit-logic';
import { useEditPipeBundle } from '@/src/features/process-edit/hooks';
import { useBundle, usePipePeople } from '@/src/features/pipe-making/hooks';
import { DiscardDialog, PerPipeBox } from '@/src/features/pipe-making/parts';
import {
  bundleHeadLine, correctionEffect, correctionProblem, NOTE_MAX, perPipeCheck, typedKg, type BundleDetail,
} from '@/src/features/pipe-making/pipe-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { formatMilli, storedToMilli } from '@/src/features/slitting/slitting-math';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';
import { uuid } from '@/src/lib/uuid';

/**
 * Edit a bundle (PE-PM-EDIT; docs/45 FR-EDT-003, 004, 008, replacing Correct bundle of docs/35 FR-PIP-016a): pipes and/or
 * weight with the old values shown, the weight per pipe re-checked, a required reason, and the effect: Left in process
 * while running, the waste after completion (refused below 0). A bundle with pipes on a dispatch or locked to an order is
 * locked (G3). The bundle ID never changes; the original values stay in its history. edit_pipe_bundle checks it all again.
 */
export default function PipeBundleEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <RequireAccess op="pipe_making.edit"><PipeBundleEditScreen key={id ?? ''} /></RequireAccess>;
}

function PipeBundleEditScreen() {
  const router = useRouter();
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; size?: string; only?: string }>();
  const bundle = useBundle(params.id ?? '');
  const people = usePipePeople();
  const back = useCallback((notice?: string) =>
    router.navigate({ pathname: '/pipe-bundle', params: { id: params.id ?? '', ...(params.size ? { size: params.size } : {}), ...(params.only ? { only: params.only } : {}), ...(notice ? { notice } : {}) } }),
  [params.id, params.size, params.only, router]);

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.Action icon="close" onPress={() => back()} accessibilityLabel={t('common.closeAction')} />
      <Appbar.Content title={t('pedit.pm.title')} titleStyle={f.title} />
    </Appbar.Header>
  );
  if (!bundle.data) {
    return (
      <View style={f.screen}>
        {header}
        <View style={f.message}>
          {bundle.isError ? <>
            <Text style={f.messageText}>{t('pipe.bundle.failed')}</Text>
            <Button mode="outlined" onPress={() => void bundle.refetch()}>{t('common.retry')}</Button>
          </> : bundle.isLoading ? <ActivityIndicator color={c.primary} /> : <Text style={f.messageText}>{t('pipe.bundle.missing')}</Text>}
        </View>
      </View>
    );
  }
  return <CorrectForm bundle={bundle.data} headLine={bundleHeadLine(bundle.data, people, t)} back={back} />;
}

function CorrectForm({ bundle, headLine, back }: { bundle: BundleDetail; headLine: string; back: (notice?: string) => void }) {
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const correct = useEditPipeBundle();
  const [pipes, setPipes] = useState(String(bundle.pipes));
  const [weight, setWeight] = useState(formatMilli(storedToMilli(bundle.weightKg)).replace(/,/g, ''));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  // One key per attempt: a retry after a lost answer can't edit twice.
  const key = useRef(uuid());
  // G3: pipes already dispatched lock the bundle (the database also checks the orders locked to its size).
  const locked = bundle.pipesLeft < bundle.pipes;

  const milli = typedKg(weight);
  const problem = locked ? t('recEdit.inUse') : correctionProblem(bundle, pipes, weight, reason, t);
  const check = milli && Number(pipes) > 0 ? perPipeCheck(milli, Number(pipes), bundle.standard, t) : null;
  const effect = milli !== null ? correctionEffect(bundle, milli, t) : null;
  const touched = pipes !== String(bundle.pipes) || milli !== storedToMilli(bundle.weightKg) || reason.trim() !== '';
  const requestClose = useCallback(() => (touched ? setDiscard(true) : back()), [back, touched]);
  useBackTo(requestClose);

  const save = async () => {
    if (problem || correct.isPending || milli === null) return;
    setError(null);
    try {
      const changes = pmChanges(pmFormFrom(bundle), { pipes_qty: pipes.trim(), weight_kg: weight.trim() }, bundle.code);
      await correct.mutateAsync({ bundleId: bundle.id, changes: toPayload(changes), reason: reason.trim(), editId: key.current });
      back(savedToast(bundle.code, changes, t));
    } catch (e) {
      key.current = uuid();
      setError(isLocked(e) ? t('pedit.pm.lockedNow') : errorText(e) || SAVE_CONNECTION_ERROR);
    }
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel={t('common.closeAction')} />
        <Appbar.Content title={t('pedit.pm.title')} titleStyle={f.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={f.flex} behavior="padding">
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <View style={[f.card, s.headCard]}>
            <Text style={f.id}>{t('pipe.correct.bundleCode', { code: bundle.code })}</Text>
            <Text style={f.small}>{headLine}</Text>
          </View>
          {locked ? (
            <View style={s.note}>
              <MaterialCommunityIcons name="lock-outline" size={18} color={c.warnFg} />
              <Text style={s.noteText}>{t('pedit.pm.locked', { code: bundle.code, sent: bundle.pipes - bundle.pipesLeft })}</Text>
            </View>
          ) : null}
          <View style={s.row}>
            <TextInput mode="outlined" disabled={locked} label={t('pipe.correct.pipesWas', { n: bundle.pipes })} value={pipes} onChangeText={setPipes} keyboardType="number-pad"
              style={s.field} right={<TextInput.Affix text={t('pipe.ui.pcs')} />} />
            <TextInput mode="outlined" label={t('pipe.correct.weightWas', { kg: formatMilli(storedToMilli(bundle.weightKg)) })} value={weight} onChangeText={setWeight} disabled={locked}
              keyboardType="decimal-pad" style={s.field} right={<TextInput.Affix text="kg" />} />
          </View>
          {check ? <PerPipeBox check={check} /> : null}
          <TextInput mode="outlined" label={t('pipe.correct.reasonRequired')} value={reason} onChangeText={setReason} maxLength={NOTE_MAX} multiline style={s.input} />
          {effect ? (
            <View style={f.card}>
              <View style={[f.dl, f.dlLast]}>
                <Text style={f.dt}>{effect.label}{'\n'}<Text style={f.small}>{effect.text}</Text></Text>
                <Text style={f.dd}>{effect.value}</Text>
              </View>
            </View>
          ) : null}
          <Text style={f.info}>{t('pipe.correct.info')}</Text>
          {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
        </ScrollView>
        <View style={[f.foot, { paddingBottom: 14 + insets.bottom }]}>
          <Button mode="contained" disabled={problem !== null || correct.isPending} loading={correct.isPending} onPress={() => void save()}
            contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>{problem ?? t('recEdit.save')}</Button>
        </View>
      </KeyboardAvoidingView>
      <DiscardDialog visible={discard} body={t('pipe.correct.stays')} onKeep={() => setDiscard(false)}
        onDiscard={() => { setDiscard(false); back(); }} />
    </View>
  );
}

const s = StyleSheet.create({
  body: { gap: 10, padding: 14, paddingBottom: 24 },
  headCard: { gap: 2, padding: 12 },
  row: { flexDirection: 'row', gap: 8 },
  field: { backgroundColor: c.surface, flex: 1 },
  input: { backgroundColor: c.surface },
  error: { color: c.err, fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
  note: { backgroundColor: c.warnBg, borderRadius: 10, flexDirection: 'row', gap: 8, padding: 12 },
  noteText: { color: c.warnFg, flex: 1, fontSize: 13, lineHeight: 18 },
});
