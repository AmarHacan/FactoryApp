import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import { around } from '@/src/i18n/text';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { uuid } from '@/src/lib/uuid';
import { useAddBundle, useLastBundleNo } from './hooks';
import { DiscardDialog, PerPipeBox } from './parts';
import {
  afterBundleLine, bundleSavedNotice, nextBundleCode, perPipeCheck, pipesError, processBalance, typedKg, weightError,
  type OpenRun, type PipeMachine,
} from './pipe-logic';

/**
 * Add bundle (FR-PIP-007, 014, 027, 028; flow step 5): pipes and weight, the weight per pipe against the gauge's
 * standard (green within, yellow below, red above; a warning only), the ID it gets and the process after it. Save
 * bundle saves it to pipe inventory at once. Cancel with anything typed asks first (FR-PIP-017).
 */
export function AddBundleDialog({ machine, run, visible, onClose, onSaved }: {
  machine: PipeMachine; run: OpenRun; visible: boolean; onClose: () => void; onSaved: (notice: string) => void;
}) {
  const add = useAddBundle();
  const { t } = useText();
  const last = useLastBundleNo(visible);
  const [pipes, setPipes] = useState('');
  const [weight, setWeight] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  // One key per attempt: a retry after a lost answer can't save the bundle twice.
  const key = useRef(uuid());

  const reset = () => { setPipes(''); setWeight(''); setError(null); setDiscard(false); key.current = uuid(); };
  const close = () => { reset(); onClose(); };
  const requestClose = () => (pipes.trim() || weight.trim() ? setDiscard(true) : close());

  const left = processBalance(run.strips).left;
  const problem = pipesError(pipes, t) ?? weightError(weight, left, t);
  const [codeBefore, codeAfter] = around(t('pipe.ui.nextCode'), 'code');
  const weightMilli = typedKg(weight) ?? 0;
  const check = !pipesError(pipes) && weightMilli > 0 ? perPipeCheck(weightMilli, Number(pipes), run, t) : null;

  const save = async () => {
    if (problem || add.isPending) return;
    setError(null);
    try {
      const code = await add.mutateAsync({ machineId: machine.id, pipes: Number(pipes), weightKg: weight.trim(), key: key.current });
      reset();
      onSaved(bundleSavedNotice(code, Number(pipes), weightMilli, t));
    } catch (e) {
      setError(errorText(e) || SAVE_CONNECTION_ERROR);
    }
  };

  return (
    <>
      <Portal>
        <Dialog visible={visible && !discard} onDismiss={add.isPending ? undefined : requestClose}>
          <Dialog.Title>{t('pipe.ui.addBundle')}</Dialog.Title>
          <Dialog.Content style={s.body}>
            <View style={s.row}>
              <TextInput mode="outlined" label={t('pipe.ui.pipes')} value={pipes} onChangeText={setPipes} keyboardType="number-pad" style={s.field}
                right={<TextInput.Affix text={t('pipe.ui.pcs')} />} error={pipes.trim() !== '' && pipesError(pipes) !== null} />
              <TextInput mode="outlined" label={t('pipe.ui.weight')} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" style={s.field}
                right={<TextInput.Affix text="kg" />} error={weight.trim() !== '' && weightError(weight, left) !== null} />
            </View>
            {check ? <PerPipeBox check={check} /> : null}
            <Text style={s.text}>{codeBefore}<Text style={s.value}>{last.data !== undefined ? nextBundleCode(last.data) : '…'}</Text>{codeAfter}</Text>
            <Text style={s.small}>Left in process after this bundle: {afterBundleLine(run.strips, weightMilli)} (loaded − in bundles)</Text>
            <Text style={s.small}>{t('pipe.ui.savedAtOnce')}</Text>
            {(pipes.trim() || weight.trim()) && problem ? <HelperText type="error" visible>{problem}</HelperText> : null}
            {error ? <HelperText type="error" visible>{error}</HelperText> : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={requestClose} disabled={add.isPending}>{t('common.cancel')}</Button>
            <Button mode="contained" onPress={() => void save()} loading={add.isPending} disabled={problem !== null || add.isPending}>{t('pipe.ui.saveBundle')}</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
      <DiscardDialog visible={visible && discard} body={t('pipe.ui.keepsRunning')} onKeep={() => setDiscard(false)} onDiscard={close} />
    </>
  );
}

const s = StyleSheet.create({
  body: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  field: { backgroundColor: c.surface, flex: 1 },
  text: { color: c.body, fontSize: 14 },
  value: { color: c.fg, fontSize: 14, fontVariant: ['tabular-nums'], fontWeight: '700' },
  small: { color: c.muted, fontSize: 12, lineHeight: 17 },
});
