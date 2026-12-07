import { useEffect, useState } from 'react';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import { useText } from '@/src/i18n/language';
import { allowOnThisPhone, notNow, shouldAsk } from './push';

/**
 * Allow notifications (docs/43 FR-NTF-007, NTF-ALLOW): once per phone, on Home, the app's own question before Android's.
 * Allow shows Android's question (NTF-ALLOW-SYS) and registers this phone; Not now closes it and the app never asks
 * again by itself (Settings › Notifications can turn it on later). The bell works either way.
 */
export function AllowPrompt() {
  const { t, language } = useText();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void shouldAsk().then((ask) => { if (live) setOpen(ask); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const allow = async () => {
    setBusy(true);
    try { await allowOnThisPhone(language); } catch { /* Settings › Notifications shows the state */ } finally { setBusy(false); setOpen(false); }
  };
  const later = () => { void notNow(); setOpen(false); };
  return (
    <Portal>
      <Dialog visible={open} onDismiss={later}>
        <Dialog.Title>{t('ntfAllow.title')}</Dialog.Title>
        <Dialog.Content><Text variant="bodyMedium">{t('ntfAllow.body')}</Text></Dialog.Content>
        <Dialog.Actions>
          <Button onPress={later} disabled={busy}>{t('ntfAllow.notNow')}</Button>
          <Button mode="contained" onPress={() => void allow()} loading={busy} disabled={busy}>{t('ntfAllow.allow')}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
