import * as Print from 'expo-print';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { SCREEN_PROCESSES } from '@/src/features/access/screens';
import { accessColors as c } from '@/src/features/access/ui';
import { challanBalance, challanHtml, driverText, kgExact } from '@/src/features/dispatch/dispatch-logic';
import { dispatchRepository, useDispatch, usePhotoUrls } from '@/src/features/dispatch/hooks';
import { formatLongDate } from '@/src/features/receiving/services/receiving-format';
import { groupInt, sizeTitle } from '@/src/features/sales/order-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Delivery challan (docs/41 FR-DSP-013; SAL-CHALLAN): Forest Steel heading, number and date, customer, order, vehicle
 * and driver, sizes with pipes and kg, actual loaded weight, both photos, signature lines. No prices. Share makes a PDF
 * (lead: PDF only) and opens the phone's share sheet. A cancelled dispatch's challan is marked void.
 */
export default function DispatchChallanRoute() {
  return <RequireAccess anyOf={SCREEN_PROCESSES.DISPATCH_SCREEN}><DispatchChallanScreen /></RequireAccess>;
}

function DispatchChallanScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  // from: where Sales opened it (SAL-010, FR-DSP-027): the Dispatches tab or the order; back returns there, read only.
  const params = useLocalSearchParams<{ id?: string; from?: string }>();
  const id = params.id ?? '';
  const dispatch = useDispatch(id);
  const data = dispatch.data ?? null;
  const paths = [data?.frontPhoto, data?.backPhoto].filter((path): path is string => Boolean(path));
  const urls = usePhotoUrls(paths);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const back = () => {
    if (params.from === 'sales') router.navigate({ pathname: '/sales', params: { tab: 'dispatches' } });
    else if (params.from === 'order' && data) router.navigate({ pathname: '/sales-order', params: { id: data.orderId } });
    else router.navigate({ pathname: '/dispatch-detail', params: { id } });
  };
  useBackTo(back);

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={t('dispatch.challan.title')} titleStyle={f.title} />
    </Appbar.Header>
  );
  if (!data) {
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}>
          <Text style={s.info}>{dispatch.isError ? t('dispatch.loadFailed') : dispatch.isLoading ? t('dispatch.loading') : t('dispatch.gone')}</Text>
        </View>
      </View>
    );
  }

  const dateText = data.dispatchDate ? formatLongDate(data.dispatchDate, language) : '';
  const totalPipes = data.lines.reduce((n, line) => n + line.pipes, 0);
  const onShare = async () => {
    setError(null);
    setSharing(true);
    try {
      const [front, backPhoto] = await Promise.all([data.frontPhoto, data.backPhoto]
        .map((path) => (path ? dispatchRepository.photoDataUri(path) : Promise.resolve(null))));
      const { uri } = await Print.printToFileAsync({ html: challanHtml(data, { front: front ?? null, back: backPhoto ?? null }, dateText, t) });
      if (!(await Sharing.isAvailableAsync())) { setError(t('dispatch.challan.noShare')); return; }
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: data.challanCode ?? data.code });
    } catch (failure) {
      setError(errorText(failure) || t('dispatch.challan.shareFailed'));
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={f.screen}>
      {header}
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.paper}>
          <View style={s.top}>
            <View style={s.flex}>
              <Text style={s.company}>{t('dispatch.challan.company')}</Text>
              <Text style={s.heading}>{t('dispatch.challan.heading')}</Text>
            </View>
            <View style={s.right}>
              <Text style={s.number}>{data.challanCode ?? '–'}</Text>
              <Text style={s.sub}>{dateText}</Text>
            </View>
          </View>
          {data.status === 'cancelled' ? <Text style={s.void}>{t('dispatch.challan.void')}</Text> : null}
          <Meta label={t('dispatch.challan.customer')} value={[data.customerName, data.customerCity].join(', ')} />
          {data.customerAddress ? <Meta label="" value={data.customerAddress} /> : null}
          <Meta label={t('dispatch.challan.phone')} value={data.customerPhone} />
          <Meta label={t('dispatch.challan.order')} value={`${data.orderCode} · ${data.code}`} />
          <Meta label={t('dispatch.challan.vehicle')} value={`${data.vehicleNo ?? '–'} · ${t('dispatch.challan.driver')}: ${driverText(data)}`} />
          <View style={s.table}>
            <View style={[s.tr, s.th]}>
              <Text style={[s.cell, s.flex, s.bold]}>{t('dispatch.challan.size')}</Text>
              <Text style={[s.cell, s.num, s.bold]}>{t('dispatch.challan.pipes')}</Text>
              <Text style={[s.cell, s.kg, s.bold]}>{t('dispatch.challan.kg')}</Text>
            </View>
            {data.lines.map((line) => (
              <View key={line.lineId} style={s.tr}>
                <View style={s.flex}>
                  <Text style={s.cell}>{sizeTitle(line)}</Text>
                  {challanBalance(line, t) ? <Text style={[s.cell, s.balance]}>{challanBalance(line, t)}</Text> : null}
                </View>
                <Text style={[s.cell, s.num]}>{groupInt(line.pipes)}</Text>
                <Text style={[s.cell, s.kg]}>{line.weightKg === null ? '' : kgExact(line.weightKg)}</Text>
              </View>
            ))}
            <View style={[s.tr, s.th]}>
              <Text style={[s.cell, s.flex, s.bold]}>{t('dispatch.challan.total')}</Text>
              <Text style={[s.cell, s.num, s.bold]}>{groupInt(totalPipes)}</Text>
              <Text style={[s.cell, s.kg, s.bold]}>{kgExact(data.actualKg)}</Text>
            </View>
          </View>
          <View style={s.photos}>
            {(['front', 'back'] as const).map((side) => {
              const path = side === 'front' ? data.frontPhoto : data.backPhoto;
              const uri = path ? urls.data?.[path] : undefined;
              return (
                <View key={side} style={s.flex}>
                  {uri ? <Image source={{ uri }} style={s.photo} /> : <View style={s.photo} />}
                  <Text style={s.caption}>{t(`dispatch.photo.${side}`)}</Text>
                </View>
              );
            })}
          </View>
          <View style={s.signs}>
            <Text style={s.sign}>{t('dispatch.challan.dispatcher')}</Text>
            <Text style={s.sign}>{t('dispatch.challan.receivedBy')}</Text>
          </View>
        </View>
        {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        <Button mode="contained" icon="share-variant" style={s.wide} contentStyle={s.wideContent} loading={sharing} disabled={sharing}
          onPress={() => { void onShare(); }}>
          {t('dispatch.challan.share')}
        </Button>
      </ScrollView>
    </View>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.meta}>
      <Text style={s.metaLabel}>{label}</Text>
      <Text style={s.metaValue}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  paper: { backgroundColor: '#ffffff', borderColor: c.line, borderRadius: 8, borderWidth: 1, gap: 6, padding: 14 },
  top: { borderBottomColor: '#1b1b1f', borderBottomWidth: 2, flexDirection: 'row', gap: 8, paddingBottom: 8 },
  flex: { flex: 1 },
  right: { alignItems: 'flex-end' },
  company: { color: '#1b1b1f', fontSize: 18, fontWeight: '800' },
  heading: { color: '#555', fontSize: 13, fontWeight: '600' },
  number: { color: '#1b1b1f', fontSize: 15, fontWeight: '800' },
  sub: { color: '#555', fontSize: 12 },
  void: { color: '#b3261e', fontSize: 15, fontWeight: '800' },
  meta: { flexDirection: 'row', gap: 8 },
  metaLabel: { color: '#555', fontSize: 12, width: 80 },
  metaValue: { color: '#1b1b1f', flex: 1, fontSize: 12.5 },
  table: { borderColor: '#bbb', borderWidth: 1, marginTop: 6 },
  tr: { borderBottomColor: '#ddd', borderBottomWidth: 1, flexDirection: 'row' },
  th: { backgroundColor: '#f1f1f4' },
  cell: { color: '#1b1b1f', fontSize: 12, padding: 5 },
  num: { textAlign: 'right', width: 56 },
  kg: { textAlign: 'right', width: 92 },
  bold: { fontWeight: '700' },
  balance: { color: '#555', fontSize: 11, paddingTop: 0 },
  photos: { flexDirection: 'row', gap: 8, marginTop: 4 },
  photo: { backgroundColor: '#f1f1f4', borderRadius: 4, height: 90, width: '100%' },
  caption: { color: '#555', fontSize: 11 },
  signs: { flexDirection: 'row', gap: 24, marginTop: 28 },
  sign: { borderTopColor: '#1b1b1f', borderTopWidth: 1, color: '#1b1b1f', flex: 1, fontSize: 12, paddingTop: 4 },
  wide: { borderRadius: 13 },
  wideContent: { minHeight: 52 },
});
