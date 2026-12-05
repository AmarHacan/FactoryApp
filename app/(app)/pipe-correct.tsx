import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useBundle, useCorrectBundle, usePipePeople } from '@/src/features/pipe-making/hooks';
import { DiscardDialog, PerPipeBox } from '@/src/features/pipe-making/parts';
import {
  bundleHeadLine, correctedNotice, correctionEffect, correctionProblem, NOTE_MAX, perPipeCheck, typedKg, type BundleDetail,
} from '@/src/features/pipe-making/pipe-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { formatMilli, storedToMilli } from '@/src/features/slitting/slitting-math';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';
import { uuid } from '@/src/lib/uuid';

/**
 * Correct bundle (docs/35 FR-PIP-016a; flow step 14): pipes and/or weight with the old values shown, the weight per
 * pipe re-checked, a required reason, and the effect: Left in process while running, the waste after completion
 * (refused below 0). The bundle ID never changes; the original values stay in its history. correct_pipe_bundle checks
 * it all again.
 */
export default function PipeCorrectRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <RequireAccess op="pipe_making.correct_bundle"><PipeCorrectScreen key={id ?? ''} /></RequireAccess>;
}

function PipeCorrectScreen() {
  const router = useRouter();
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; size?: string }>();
  const bundle = useBundle(params.id ?? '');
  const people = usePipePeople();
  const back = useCallback((notice?: string) =>
    router.navigate({ pathname: '/pipe-bundle', params: { id: params.id ?? '', ...(params.size ? { size: params.size } : {}), ...(notice ? { notice } : {}) } }),
  [params.id, params.size, router]);

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.Action icon="close" onPress={() => back()} accessibilityLabel={t('common.closeAction')} />
      <Appbar.Content title={t('pipe.bundle.correct')} titleStyle={f.title} />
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
  const correct = useCorrectBundle();
  const [pipes, setPipes] = useState(String(bundle.pipes));
  const [weight, setWeight] = useState(formatMilli(storedToMilli(bundle.weightKg)).replace(/,/g, ''));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  // One key per attempt: a retry after a lost answer can't correct twice.
  const key = useRef(uuid());

  const milli = typedKg(weight);
  const problem = correctionProblem(bundle, pipes, weight, reason, t);
  const check = milli && Number(pipes) > 0 ? perPipeCheck(milli, Number(pipes), bundle.standard, t) : null;
  const effect = milli !== null ? correctionEffect(bundle, milli, t) : null;
  const touched = pipes !== String(bundle.pipes) || milli !== storedToMilli(bundle.weightKg) || reason.trim() !== '';
  const requestClose = useCallback(() => (touched ? setDiscard(true) : back()), [back, touched]);
  useBackTo(requestClose);

  const save = async () => {
    if (problem || correct.isPending || milli === null) return;
    setError(null);
    try {
      await correct.mutateAsync({ bundleId: bundle.id, pipes: Number(pipes), weightKg: weight.trim(), reason: reason.trim(), key: key.current });
      back(correctedNotice(bundle.code, Number(pipes), milli, t));
    } catch (e) {
      key.current = uuid();
      setError(errorText(e) || SAVE_CONNECTION_ERROR);
    }
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.Action icon="close" onPress={requestClose} accessibilityLabel={t('common.closeAction')} />
        <Appbar.Content title={t('pipe.bundle.correct')} titleStyle={f.title} />
      </Appbar.Header>
      <KeyboardAvoidingView style={f.flex} behavior="padding">
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <View style={[f.card, s.headCard]}>
            <Text style={f.id}>{t('pipe.correct.bundleCode', { code: bundle.code })}</Text>
            <Text style={f.small}>{headLine}</Text>
          </View>
          <View style={s.row}>
            <TextInput mode="outlined" label={t('pipe.correct.pipesWas', { n: bundle.pipes })} value={pipes} onChangeText={setPipes} keyboardType="number-pad"
              style={s.field} right={<TextInput.Affix text={t('pipe.ui.pcs')} />} />
            <TextInput mode="outlined" label={t('pipe.correct.weightWas', { kg: formatMilli(storedToMilli(bundle.weightKg)) })} value={weight} onChangeText={setWeight}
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
            contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>{problem ?? t('pipe.correct.save')}</Button>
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
});
