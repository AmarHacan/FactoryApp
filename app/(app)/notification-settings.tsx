import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Switch, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAccess } from '@/src/features/access/hooks';
import { useMutedKinds, useSetKindPush } from '@/src/features/notifications/hooks';
import { receivableKinds } from '@/src/features/notifications/notification-logic';
import { allowOnThisPhone, forgetThisPhone, phoneState, registerThisPhone, type PhoneState } from '@/src/features/notifications/push';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Settings › Notifications (docs/43 FR-NTF-010, NTF-SETTINGS): for everyone. Phone notifications on this phone, with
 * the phone's permission state and a button to the phone's settings when blocked; then one switch per kind the person
 * can receive from their ticks. The switches stop only the phone notification; the bell list keeps everything. Kinds
 * are saved per person, so they follow them to every phone.
 */
export default function NotificationSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const access = useAccess();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const muted = useMutedKinds();
  const setPush = useSetKindPush();
  const [phone, setPhone] = useState<PhoneState | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => { void phoneState().then(setPhone).catch(() => setPhone(null)); }, []);
  useFocusEffect(refresh);
  // Back from the phone's settings: show what was chosen there.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const kinds = access.ready ? receivableKinds((key) => access.can(key)) : [];
  const on = phone === 'allowed';
  const toggle = async (next: boolean) => {
    setBusy(true);
    try {
      if (next) {
        const state = await allowOnThisPhone(language);
        if (state === 'allowed') await registerThisPhone(language);
        setPhone(state);
      } else {
        await forgetThisPhone(true);
        setPhone(await phoneState());
      }
    } catch {
      refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('ntf.title')} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content}>
        <View style={f.card}>
          <View style={s.row}>
            <View style={s.body}>
              <Text style={s.title}>{t('ntfSet.phone')}</Text>
              <Text style={[s.sub, phone === 'blocked' && s.warn]}>{phone ? t(`ntfSet.state.${phone}`) : ''}</Text>
            </View>
            <Switch value={on} disabled={busy || phone === null || phone === 'blocked'} onValueChange={(next) => void toggle(next)}
              accessibilityLabel={t('ntfSet.phone')} />
          </View>
          {phone === 'blocked' ? (
            <View style={s.blocked}>
              <Button mode="outlined" icon="cog-outline" onPress={() => void Linking.openSettings()}>{t('ntfSet.openSettings')}</Button>
            </View>
          ) : null}
        </View>

        {kinds.length > 0 ? (
          <View style={s.group}>
            <Text style={s.groupTitle}>{t('ntfSet.yours')}</Text>
            <View style={f.card}>
              {kinds.map((kind, index) => (
                <View key={kind} style={[s.row, index < kinds.length - 1 && s.line]}>
                  <View style={s.body}>
                    <Text style={s.title}>{t(`ntfSet.kind.${kind}`)}</Text>
                    <Text style={s.sub}>{t(`ntfSet.kindSub.${kind}`)}</Text>
                  </View>
                  <Switch value={muted.data ? !muted.data.has(kind) : true} disabled={!muted.data || setPush.isPending}
                    onValueChange={(push) => setPush.mutate({ kind, push })} accessibilityLabel={t(`ntfSet.kind.${kind}`)} />
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {muted.isError ? <Text style={[s.note, s.warn]}>{t('ntfSet.loadFailed')}</Text> : null}
        <Text style={s.note}>{t(kinds.length > 0 ? 'ntfSet.note' : 'ntfSet.noneYet')}</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 16, padding: 14, paddingBottom: 32 },
  group: { gap: 6 },
  groupTitle: { color: c.muted, fontSize: 12.5, fontWeight: '700', paddingHorizontal: 4, textTransform: 'uppercase' },
  row: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10 },
  line: { borderBottomColor: c.line, borderBottomWidth: StyleSheet.hairlineWidth },
  body: { flex: 1, gap: 2 },
  title: { color: c.fg, fontSize: 14.5, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 13 },
  warn: { color: c.err },
  blocked: { alignItems: 'flex-start', paddingBottom: 12, paddingHorizontal: 14 },
  note: { color: c.muted, fontSize: 13, lineHeight: 19, paddingHorizontal: 4 },
});
