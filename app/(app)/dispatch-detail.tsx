import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { SCREEN_PROCESSES } from '@/src/features/access/screens';
import { accessColors as c } from '@/src/features/access/ui';
import { diffText, kgExact, weightDiff } from '@/src/features/dispatch/dispatch-logic';
import { useCancelDispatch, useDispatch, usePhotoUrls } from '@/src/features/dispatch/hooks';
import { formatDateTime, formatLongDate } from '@/src/features/receiving/services/receiving-format';
import { groupInt, pipesText, sizeTitle, toGrams } from '@/src/features/sales/order-logic';
import { ReasonDialog } from '@/src/features/sales/order-ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * A posted or cancelled dispatch (docs/41 FR-DSP-012, 014; SAL-DETAIL, SAL-CANCEL): customer, order, challan, date,
 * vehicle, driver, pipes per size, expected and actual kg, both truck photos; View challan; Cancel for Admin (reason):
 * the pipes go back and lock again to the order, and the challan stays void. No money.
 */
export default function DispatchDetailRoute() {
  return <RequireAccess anyOf={SCREEN_PROCESSES.DISPATCH_SCREEN}><DispatchDetailScreen /></RequireAccess>;
}

function DispatchDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { access, canProcess } = useAccess();
  const params = useLocalSearchParams<{ id?: string; notice?: string }>();
  const id = params.id ?? '';
  const dispatch = useDispatch(id);
  const cancel = useCancelDispatch();
  const [toast, setToast] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  const data = dispatch.data ?? null;
  const back = () => {
    if (canProcess('dispatch')) router.navigate({ pathname: '/dispatch', params: { tab: 'dispatched' } });
    else if (data) router.navigate({ pathname: '/sales-order', params: { id: data.orderId } });
    else router.navigate('/dashboard');
  };
  useBackTo(back);
  const paths = [data?.frontPhoto, data?.backPhoto].filter((path): path is string => Boolean(path));
  const urls = usePhotoUrls(paths);

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={data?.challanCode ?? data?.code ?? t('dispatch.detail.title')} titleStyle={f.title} />
      {data ? <Text style={[s.tag, data.status === 'cancelled' ? s.tagOff : s.tagOn]}>{t(`dispatch.status.${data.status}`)}</Text> : null}
    </Appbar.Header>
  );
  if (!data) {
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}>
          <Text style={s.info}>{dispatch.isError ? t('dispatch.loadFailed') : dispatch.isLoading ? t('dispatch.loading') : t('dispatch.gone')}</Text>
          {dispatch.isError ? <Button mode="outlined" style={s.start} onPress={() => { void dispatch.refetch(); }}>{t('common.retry')}</Button> : null}
        </View>
      </View>
    );
  }

  const expected = toGrams(data.expectedKg) ?? 0;
  const actual = toGrams(data.actualKg);
  const diff = actual === null ? null : weightDiff(expected, actual, data.tolerancePct);
  const totalPipes = data.lines.reduce((n, line) => n + line.pipes, 0);
  const onRefresh = async () => { setRefreshing(true); try { await dispatch.refetch(); } finally { setRefreshing(false); } };
  const onCancel = (reason: string) => {
    setError(null);
    cancel.mutate({ id: data.id, reason }, {
      onSuccess: () => { setCancelling(false); setToast(t('dispatch.done.cancelled', { code: data.code, challan: data.challanCode ?? '' })); },
      onError: (failure) => setError(errorText(failure) || SAVE_CONNECTION_ERROR),
    });
  };

  return (
    <View style={f.screen}>
      {header}
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        {data.status === 'cancelled' ? (
          <View style={s.cancelBox}>
            <Text style={s.cancelTitle}>{t('dispatch.detail.cancelled', { challan: data.challanCode ?? '' })}</Text>
            <Text style={s.cancelText}>{[data.cancelReason ? `“${data.cancelReason}”` : null, data.cancelledByName,
              data.cancelledAt ? formatDateTime(data.cancelledAt, language) : null].filter(Boolean).join(' · ')}</Text>
          </View>
        ) : null}
        <View style={s.card}>
          <Text style={s.title}>{data.customerName}</Text>
          <Text style={s.sub}>{[data.customerCity, data.customerAddress, data.customerPhone].filter(Boolean).join(' · ')}</Text>
          <Row label={t('dispatch.label.order')} value={`${data.orderCode} · ${data.code}`} />
          <Row label={t('dispatch.label.date')} value={data.dispatchDate ? formatLongDate(data.dispatchDate, language) : '–'} />
          <Row label={t('dispatch.label.vehicle')} value={data.vehicleNo ?? '–'} />
          <Row label={t('dispatch.label.driver')} value={data.driver ?? '–'} />
          {data.postedAt ? <Row label={t('dispatch.label.posted')} value={[formatDateTime(data.postedAt, language), data.postedByName].filter(Boolean).join(' · ')} /> : null}
        </View>

        <View style={s.card}>
          {data.lines.map((line, index) => (
            <View key={line.lineId} style={[s.line, index < data.lines.length - 1 ? s.lineBorder : null]}>
              <Text style={s.lineTitle}>{sizeTitle(line)}</Text>
              <Text style={s.sub}>{pipesText(line.pipes, t)} · {kgExact(line.expectedKg)}</Text>
            </View>
          ))}
          <Row label={t('dispatch.label.expected', { pipes: pipesText(totalPipes, t) })} value={kgExact(data.expectedKg)} />
          <Row label={t('dispatch.label.actual')} value={kgExact(data.actualKg)} bold />
          {diff ? (
            <Text style={[s.sub, diff.over ? s.amber : null]}>
              {t('dispatch.weight.diff', { diff: diffText(diff) })}{diff.over ? ` · ${t('dispatch.weight.over', { pct: Number(data.tolerancePct ?? 0) })}` : ''}
            </Text>
          ) : null}
        </View>

        <View style={s.photos}>
          {(['front', 'back'] as const).map((side) => {
            const path = side === 'front' ? data.frontPhoto : data.backPhoto;
            const uri = path ? urls.data?.[path] : undefined;
            return (
              <View key={side} style={s.photo}>
                {uri ? <Image source={{ uri }} style={s.photoImage} accessibilityLabel={t(`dispatch.photo.${side}`)} />
                  : <View style={[s.photoImage, s.photoEmpty]}><Text style={s.sub}>{urls.isLoading ? t('dispatch.loading') : '–'}</Text></View>}
                <Text style={s.sub}>{t(`dispatch.photo.${side}`)}</Text>
              </View>
            );
          })}
        </View>

        <Button mode="contained" icon="file-document-outline" style={s.wide} contentStyle={s.wideContent}
          onPress={() => router.push({ pathname: '/dispatch-challan', params: { id: data.id } })}>
          {t('dispatch.action.challan')}
        </Button>
        {access.isAdmin && data.status === 'posted' ? (
          <Button mode="outlined" style={s.wide} textColor={c.err} onPress={() => { setError(null); setCancelling(true); }}>
            {t('dispatch.action.cancel')}
          </Button>
        ) : null}
        <Text style={s.info}>{t('dispatch.detail.note', { pipes: groupInt(totalPipes) })}</Text>
      </ScrollView>

      <ReasonDialog visible={cancelling} danger title={t('dispatch.dialog.cancel', { code: data.code })} body={t('dispatch.dialog.cancel.body')}
        action={t('dispatch.dialog.cancel.action')} busy={cancel.isPending} error={error}
        onCancel={() => setCancelling(false)} onConfirm={onCancel} />
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={s.sumRow}>
      <Text style={s.sub}>{label}</Text>
      <Text style={[s.sumValue, bold ? s.bold : null]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  tag: { borderRadius: 6, fontSize: 11, fontWeight: '700', marginRight: 12, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 },
  tagOn: { backgroundColor: c.okBg, color: c.ok },
  tagOff: { backgroundColor: c.errBg, color: c.err },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 2, padding: 12 },
  title: { color: c.fg, fontSize: 15, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 13 },
  amber: { color: c.warnFg, fontWeight: '600' },
  cancelBox: { backgroundColor: c.errBg, borderRadius: 10, gap: 2, padding: 12 },
  cancelTitle: { color: c.err, fontSize: 14, fontWeight: '700' },
  cancelText: { color: c.err, fontSize: 14 },
  line: { gap: 2, paddingVertical: 8 },
  lineBorder: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  lineTitle: { color: c.fg, fontSize: 15, fontWeight: '600' },
  sumRow: { flexDirection: 'row', gap: 8, justifyContent: 'space-between', paddingVertical: 4 },
  sumValue: { color: c.fg, flexShrink: 1, fontSize: 14, fontVariant: ['tabular-nums'], textAlign: 'right' },
  bold: { fontWeight: '700' },
  photos: { flexDirection: 'row', gap: 10 },
  photo: { flex: 1, gap: 4 },
  photoImage: { backgroundColor: c.soft, borderRadius: 10, height: 140, width: '100%' },
  photoEmpty: { alignItems: 'center', justifyContent: 'center' },
  wide: { borderRadius: 13 },
  wideContent: { minHeight: 52 },
});
