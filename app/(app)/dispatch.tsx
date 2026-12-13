import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { readyGrams, readyPipes } from '@/src/features/dispatch/dispatch-logic';
import { ActivityAction } from '@/src/features/inventory-delete/ui';
import { useDispatches, useDispatchReady } from '@/src/features/dispatch/hooks';
import { formatLongDate } from '@/src/features/receiving/services/receiving-format';
import { groupInt, kgText, pipesText, sizeTitle, toGrams } from '@/src/features/sales/order-logic';
import { CountBar, flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { isNotApplied } from '@/src/lib/not-applied';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Dispatch (docs/41 FR-DSP-006; SAL-READY; its own Home card): tabs Ready (approved or partly sent orders with locked
 * pipes, oldest approval first; a draft shows its DSP number) and Dispatched (posted and cancelled, newest first). Pipes
 * and kg only, no money. A Ready order opens New dispatch (Create dispatch); a dispatched one opens its detail.
 */
export default function DispatchRoute() {
  return <RequireAccess process="dispatch"><DispatchScreen /></RequireAccess>;
}

type Tab = 'ready' | 'dispatched';

function DispatchScreen() {
  const router = useRouter();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { can } = useAccess();
  const params = useLocalSearchParams<{ notice?: string; tab?: string }>();
  const tabs = (['ready', 'dispatched'] as const).filter((key) => can(`dispatch.${key}`));
  const ready = useDispatchReady(tabs.includes('ready'));
  const dispatched = useDispatches(tabs.includes('dispatched'));
  const [picked, setPicked] = useState<Tab>('ready');
  const tab: Tab = tabs.includes(picked) ? picked : tabs[0] ?? 'dispatched';
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!params.notice && !params.tab) return;
    if (params.notice) setToast(params.notice);
    if (params.tab === 'ready' || params.tab === 'dispatched') setPicked(params.tab);
    router.setParams({ notice: undefined, tab: undefined });
  }, [params.notice, params.tab, router]);

  const query = tab === 'ready' ? ready : dispatched;
  const notApplied = isNotApplied(query.error as { code?: string } | null);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  const readyRows = ready.data ?? [];
  const dispatchedRows = dispatched.data ?? [];
  const counts: Record<Tab, number> = { ready: readyRows.length, dispatched: dispatchedRows.filter((row) => row.status === 'posted').length };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('dispatch.title')} titleStyle={f.title} />
        <ActivityAction card="dispatch" />
      </Appbar.Header>
      <CountBar<Tab> loading={query.isLoading} selected={tab} onSelect={setPicked}
        items={tabs.map((key) => ({ key, label: t(`dispatch.tab.${key}`), count: counts[key] }))} />
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        {query.isLoading ? <Text style={s.info}>{t('dispatch.loading')}</Text> : null}
        {query.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t(notApplied ? 'dispatch.notYet' : 'dispatch.loadFailed')}</Text>
            {notApplied ? null : <Button mode="outlined" onPress={() => { void query.refetch(); }}>{t('common.retry')}</Button>}
          </View>
        ) : null}

        {tab === 'ready' && ready.data ? (
          <>
            {readyRows.length === 0 ? <Text style={s.info}>{t('dispatch.ready.empty')}</Text> : (
              <AdminGroup>
                {readyRows.map((order, index) => {
                  const sizes = order.lines.map((line) => sizeTitle(line)).join(', ');
                  return (
                    <AdminRow key={order.orderId} title={`${order.orderCode} · ${order.customerName}`}
                      subtitle={[order.customerCity, sizes].filter(Boolean).join('\n')}
                      // SAL-009 (FR-DSP-015): a partly sent order shows "{sent} of {ordered} sent"; short pipes as waiting, in amber.
                      detail={[order.sentPipes > 0 ? t('dispatch.ready.sent', { sent: groupInt(order.sentPipes), ordered: groupInt(order.orderedPipes) }) : null,
                        t('dispatch.ready.locked', { pipes: pipesText(readyPipes(order), t), kg: kgText(readyGrams(order)) }),
                        t('dispatch.ready.required', { date: formatLongDate(order.requiredOn, language) })].filter(Boolean).join('\n')}
                      warn={order.waitingPipes > 0 ? t('dispatch.ready.waiting', { n: groupInt(order.waitingPipes) }) : undefined}
                      tag={order.draftCode ? { label: t('dispatch.ready.draft', { code: order.draftCode }), on: true, busy: true }
                        : { label: t(`orders.status.${order.status === 'partly' ? 'partly' : 'approved'}`), on: true }}
                      last={index === readyRows.length - 1}
                      onPress={can('dispatch.create') ? () => router.push({ pathname: '/dispatch-new', params: { orderId: order.orderId } }) : undefined} />
                  );
                })}
              </AdminGroup>
            )}
            <Text style={s.info}>{t(can('dispatch.create') ? 'dispatch.ready.note' : 'dispatch.ready.noteView')}</Text>
          </>
        ) : null}

        {tab === 'dispatched' && dispatched.data ? (
          dispatchedRows.length === 0 ? <Text style={s.info}>{t('dispatch.dispatched.empty')}</Text> : (
            <AdminGroup>
              {dispatchedRows.map((row, index) => {
                const actual = toGrams(row.actualKg);
                return (
                  <AdminRow key={row.id} title={`${row.challanCode ?? row.code} · ${row.customerName}`}
                    subtitle={[`${row.orderCode} · ${row.code}`, [row.dispatchDate ? formatLongDate(row.dispatchDate, language) : null, row.vehicleNo].filter(Boolean).join(' · '),
                      `${pipesText(row.pipes, t)}${actual === null ? '' : ` · ${kgText(actual)}`}`].join('\n')}
                    tag={{ label: t(`dispatch.status.${row.status}`), on: row.status === 'posted' }}
                    last={index === dispatchedRows.length - 1}
                    onPress={() => router.push({ pathname: '/dispatch-detail', params: { id: row.id } })} />
                );
              })}
            </AdminGroup>
          )
        ) : null}
      </ScrollView>
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  message: { alignItems: 'flex-start', gap: 10 },
});
