import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { parseOnly, sizeOnly } from '@/src/features/analytics/pipe-filter';
import { PipeFilterLine } from '@/src/features/analytics/pipe-inventory-ui';
import { SwipeRow } from '@/src/features/access/ui';
import { ActivityAction, useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useInventory, useSizeLocks } from '@/src/features/pipe-making/hooks';
import { SizeBundles } from '@/src/features/pipe-making/inventory';
import { inventorySizes, inYard } from '@/src/features/pipe-making/pipe-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * One pipe size and gauge from Inventory (docs/35 FR-PIP-016 revised 4 Dec; V3 step 13a; PIP-038): its bundles, newest
 * first, with the gauge's standard and tolerance on top. A bundle opens its detail (step 15), which comes back here. With
 * Pipe making's Delete tick a bundle swipes left to delete it (docs/44 D6, DEL-PIPE).
 */
export default function PipeSizeRoute() {
  const { size, only } = useLocalSearchParams<{ size?: string; only?: string }>();
  return <RequireAccess op="pipe_making.inventory"><PipeSizeScreen key={`${size ?? ''}|${only ?? ''}`} /></RequireAccess>;
}

function PipeSizeScreen() {
  const router = useRouter();
  const { t } = useText();
  const back = () => router.navigate('/pipe-making');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { size: key, only: onlyText } = useLocalSearchParams<{ size?: string; only?: string }>();
  // PIP-040 (FR-PIP-046): a filtered tab carries Off weight / Opening here; Show all drops it for this visit.
  const [carried, setCarried] = useState(() => parseOnly(onlyText));
  const inventory = useInventory();
  const locks = useSizeLocks();
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const del = useInventoryDelete('pipe_making', (message, tone) => setToast({ message, tone }), inventory.data);
  const whole = inventorySizes(inYard(inventory.data ?? []), t).find((item) => item.key === key);
  const only = whole ? sizeOnly(whole.bundles, carried, t) : null;
  const size = whole && only ? { ...whole, bundles: only.bundles } : undefined;
  const carriedParam = [carried.off ? 'off' : null, carried.opening ? 'opening' : null].filter(Boolean).join(',');
  const onRefresh = async () => { setRefreshing(true); try { await Promise.all([inventory.refetch(), locks.refetch()]); } finally { setRefreshing(false); } };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={size?.title ?? t('common.inventory')} titleStyle={f.title} />
        <ActivityAction card="pipe_making" />
      </Appbar.Header>
      {!size ? (
        <View style={f.message}>
          {inventory.isError ? <>
            <Text style={f.messageText}>{t('pipe.list.failed')}</Text>
            <Button mode="outlined" onPress={() => void inventory.refetch()}>{t('common.retry')}</Button>
          </> : inventory.isLoading ? <ActivityIndicator color={c.primary} /> : <Text style={f.messageText}>{t('pipe.size.none')}</Text>}
        </View>
      ) : (
        <ScrollView contentContainerStyle={s.content} onScrollBeginDrag={del.closeOpen}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
          <SizeBundles size={size} locked={only?.line ? undefined : locks.data ? locks.data.get(size.key) ?? 0 : undefined}
            note={only?.line ? <PipeFilterLine text={only.line} action={t('pipeInv.showAll')} onClear={() => setCarried({ off: false, opening: false })} /> : null}
            onBundle={(id) => { if (!del.closeOpen()) router.push({ pathname: '/pipe-bundle', params: carriedParam ? { id, size: size.key, only: carriedParam } : { id, size: size.key } }); }}
            wrap={(id, row) => <SwipeRow {...del.swipe(id)}>{row}</SwipeRow>} />
        </ScrollView>
      )}
      {del.dialog}
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4500}
          style={toast?.tone === 'error' ? f.toastError : f.toastOk}>
          {toast?.message ?? ''}
        </Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 16, paddingBottom: 32 },
});
