import { StyleSheet, View } from 'react-native';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import type { perPipeCheck } from './pipe-logic';

/** Weight per pipe against the standard (FR-PIP-007, 016a): green within, yellow below, red above; a warning only. */
export function PerPipeBox({ check }: { check: NonNullable<ReturnType<typeof perPipeCheck>> }) {
  return (
    <View style={[s.check, { within: s.ok, below: s.below, above: s.above }[check.state]]}>
      <View style={s.line}><Text style={s.text}>{check.formula}</Text><Text style={s.value}>{check.value}{check.state === 'within' ? ' ✓' : ''}</Text></View>
      <Text style={s.small}>{check.message ?? check.guide}</Text>
    </View>
  );
}

/** × with something typed (FR-PIP-017): "Discard this entry?" with what happens to the record. */
export function DiscardDialog({ visible, body, onKeep, onDiscard }: { visible: boolean; body: string; onKeep: () => void; onDiscard: () => void }) {
  const { t } = useText();
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onKeep}>
        <Dialog.Title>{t('pipe.ui.discard.title')}</Dialog.Title>
        <Dialog.Content><Text>{body}</Text></Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onKeep}>{t('common.keepEditing')}</Button>
          <Button textColor={c.err} onPress={onDiscard}>{t('common.discard')}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const s = StyleSheet.create({
  check: { borderRadius: 10, gap: 2, padding: 10 },
  ok: { backgroundColor: c.okBg },
  below: { backgroundColor: c.warnBg },
  above: { backgroundColor: c.errBg },
  line: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  text: { color: c.body, fontSize: 14 },
  value: { color: c.fg, fontSize: 14, fontVariant: ['tabular-nums'], fontWeight: '700' },
  small: { color: c.muted, fontSize: 12, lineHeight: 17 },
});
