import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useBundle, usePipePeople } from '@/src/features/pipe-making/hooks';
import { RecordFooter } from '@/src/features/process-edit/ui';
import { bundleHistory, bundleSetup, bundleWeightLine, whoName } from '@/src/features/pipe-making/pipe-logic';
import { formatLongDate } from '@/src/features/receiving/services/receiving-format';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { hhmm } from '@/src/features/washing/washing-math';
import { factoryDate } from '@/src/lib/factory-time';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * A bundle from Inventory (docs/35 FR-PIP-016, 016a, 016b; flow step 15): machine, mold and gauge, pipes, weight and
 * weight per pipe, who saved it and when, its history, newest first, and Edit (EDT-001, FR-EDT-008, replacing Correct
 * bundle) in the record footer. An edited bundle keeps its ID. Opened from a size (PIP-038), ← goes back to that size.
 */
export default function PipeBundleRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <RequireAccess op="pipe_making.inventory"><PipeBundleScreen key={id ?? ''} /></RequireAccess>;
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return <View style={[f.dl, last ? f.dlLast : null]}><Text style={f.dt}>{label}</Text><Text style={f.dd}>{value}</Text></View>;
}

function PipeBundleScreen() {
  const router = useRouter();
  const { t, language } = useText();
  const params = useLocalSearchParams<{ id?: string; notice?: string; size?: string; only?: string }>();
  // PIP-040: back to the size screen with the filter it carried (FR-PIP-046).
  const back = () => (params.size ? router.navigate({ pathname: '/pipe-size', params: params.only ? { size: params.size, only: params.only } : { size: params.size } })
    : router.navigate('/pipe-making'));
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const bundle = useBundle(params.id ?? '');
  const people = usePipePeople();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  const data = bundle.data;
  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={data?.code ?? t('pipe.bundle.title')} titleStyle={f.title} />
      </Appbar.Header>
      {!data ? (
        <View style={f.message}>
          {bundle.isError ? <>
            <Text style={f.messageText}>{t('pipe.bundle.failed')}</Text>
            <Button mode="outlined" onPress={() => void bundle.refetch()}>{t('common.retry')}</Button>
          </> : bundle.isLoading ? <ActivityIndicator color={c.primary} /> : <Text style={f.messageText}>{t('pipe.bundle.missing')}</Text>}
        </View>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <View style={f.card}>
            <Row label={t('pipe.bundle.setup')} value={bundleSetup(data, t)} />
            <Row label={t('pipe.ui.pipes')} value={String(data.pipes)} />
            {data.pipesLeft < data.pipes ? <Row label={t('pipe.ui.pipesLeft')} value={t('pipe.ui.pipesLeftValue', { left: data.pipesLeft, sent: data.pipes - data.pipesLeft })} /> : null}
            <Row label={t('pipe.ui.weight')} value={bundleWeightLine(data, t)} />
            <Row label={t('pipe.bundle.saved')} value={`${formatLongDate(factoryDate(data.createdAt), language)} ${hhmm(new Date(data.createdAt))} · ${whoName(people, data.createdBy)}`} last />
          </View>
          <Text style={s.head}>{t('common.history')}</Text>
          <View style={f.card}>
            {bundleHistory(data, people, t).map((item, index, all) => (
              <View key={`${item.title}-${item.sub}`} style={[s.item, index < all.length - 1 ? s.line : null]}>
                <Text style={s.title}>{item.title}</Text>
                <Text style={s.sub}>{item.sub}</Text>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
      {data ? (
        <RecordFooter editOp="pipe_making.edit" del={null}
          onEdit={() => router.push({ pathname: '/pipe-bundle-edit', params: { id: data.id, ...(params.size ? { size: params.size } : {}), ...(params.only ? { only: params.only } : {}) } })} />
      ) : null}
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}
          wrapperStyle={{ bottom: 80 + insets.bottom }}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 16, paddingBottom: 32 },
  head: { color: c.muted, fontSize: 12, fontWeight: '600', paddingHorizontal: 2 },
  item: { gap: 2, paddingHorizontal: 12, paddingVertical: 8 },
  line: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 14, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 12 },
});
