import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Menu, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import {
  invoiceCustomers, invoiceSum, money, NO_FILTER, shownInvoices, type InvoiceFilter,
} from '@/src/features/accounts/accounts-logic';
import { useInvoices, useToInvoice } from '@/src/features/accounts/hooks';
import { formatLongDate } from '@/src/features/receiving/services/receiving-format';
import { groupInt, pipesText, rupees } from '@/src/features/sales/order-logic';
import { CountBar, flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { isNotApplied } from '@/src/lib/not-applied';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Accounts (ACT-001, accounts-frd FR-ACT-003, 007; its own Home card): tabs To invoice (posted dispatches with no live
 * invoice, oldest first) and Invoices (newest first, chips This month / Customer / Voided, a sum bar). Invoices only
 * (DR-20): no payments or balances. A To invoice row opens its draft; an invoice opens its document.
 */
export default function AccountsRoute() {
  return <RequireAccess process="accounts"><AccountsScreen /></RequireAccess>;
}

type Tab = 'to_invoice' | 'invoices';

function AccountsScreen() {
  const router = useRouter();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const { can } = useAccess();
  const params = useLocalSearchParams<{ notice?: string; tab?: string }>();
  const tabs = (['to_invoice', 'invoices'] as const).filter((key) => can(`accounts.${key}`));
  const todo = useToInvoice(tabs.includes('to_invoice'));
  const invoices = useInvoices(tabs.includes('invoices'));
  const [picked, setPicked] = useState<Tab>('to_invoice');
  const tab: Tab = tabs.includes(picked) ? picked : tabs[0] ?? 'invoices';
  const [filter, setFilter] = useState<InvoiceFilter>(NO_FILTER);
  const [customerMenu, setCustomerMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!params.notice && !params.tab) return;
    if (params.notice) setToast(params.notice);
    if (params.tab === 'to_invoice' || params.tab === 'invoices') setPicked(params.tab);
    router.setParams({ notice: undefined, tab: undefined });
  }, [params.notice, params.tab, router]);

  const query = tab === 'to_invoice' ? todo : invoices;
  const notApplied = isNotApplied(query.error as { code?: string } | null);
  const onRefresh = async () => { setRefreshing(true); try { await query.refetch(); } finally { setRefreshing(false); } };
  const todoRows = todo.data ?? [];
  const allInvoices = useMemo(() => invoices.data ?? [], [invoices.data]);
  const shown = useMemo(() => shownInvoices(allInvoices, filter, new Date()), [allInvoices, filter]);
  const sum = invoiceSum(shown, filter);
  const customers = useMemo(() => invoiceCustomers(allInvoices), [allInvoices]);
  const customerName = customers.find((x) => x.id === filter.customerId)?.name;
  const counts: Record<Tab, number> = { to_invoice: todoRows.length, invoices: allInvoices.filter((row) => row.status === 'issued').length };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('accounts.title')} titleStyle={f.title} />
      </Appbar.Header>
      <CountBar<Tab> loading={query.isLoading} selected={tab} onSelect={setPicked}
        items={tabs.map((key) => ({ key, label: t(`accounts.tab.${key}`), count: counts[key] }))} />
      <ScrollView contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        {query.isLoading ? <Text style={s.info}>{t('accounts.loading')}</Text> : null}
        {query.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t(notApplied ? 'accounts.notYet' : 'accounts.loadFailed')}</Text>
            {notApplied ? null : <Button mode="outlined" onPress={() => { void query.refetch(); }}>{t('common.retry')}</Button>}
          </View>
        ) : null}

        {tab === 'to_invoice' && todo.data ? (
          todoRows.length === 0 ? <Text style={s.info}>{t('accounts.todo.empty')}</Text> : (
            <AdminGroup>
              {todoRows.map((row, index) => (
                <AdminRow key={row.dispatchId} title={`${row.customerName}`}
                  subtitle={[[row.code, row.challanCode, row.orderCode].filter(Boolean).join(' · '),
                    [row.dispatchDate ? formatLongDate(row.dispatchDate, language) : null,
                      t(row.sizes === 1 ? 'accounts.sizes.one' : 'accounts.sizes.other', { n: groupInt(row.sizes) }), pipesText(row.pipes, t)].filter(Boolean).join(' · ')].join('\n')}
                  warn={row.lastVoid ? t('accounts.todo.voided', { code: row.lastVoid }) : undefined}
                  right={money(row.total)}
                  last={index === todoRows.length - 1}
                  onPress={() => router.push({ pathname: '/invoice', params: { dispatchId: row.dispatchId } })} />
              ))}
            </AdminGroup>
          )
        ) : null}

        {tab === 'invoices' && invoices.data ? (
          <>
            <View style={s.chips}>
              <Chip selected={filter.thisMonth} showSelectedCheck={false} style={filter.thisMonth ? s.chipOn : null}
                accessibilityState={{ selected: filter.thisMonth }} onPress={() => setFilter({ ...filter, thisMonth: !filter.thisMonth })}>
                {t('accounts.chip.month')}
              </Chip>
              <Menu visible={customerMenu} onDismiss={() => setCustomerMenu(false)} anchor={
                <Chip selected={filter.customerId !== null} showSelectedCheck={false} style={filter.customerId !== null ? s.chipOn : null}
                  icon="menu-down" onPress={() => setCustomerMenu(true)} onClose={filter.customerId !== null ? () => setFilter({ ...filter, customerId: null }) : undefined}>
                  {customerName ?? t('accounts.chip.customer')}
                </Chip>
              }>
                {customers.map((x) => (
                  <Menu.Item key={x.id} title={x.name} onPress={() => { setFilter({ ...filter, customerId: x.id }); setCustomerMenu(false); }} />
                ))}
              </Menu>
              <Chip selected={filter.voided} showSelectedCheck={false} style={filter.voided ? s.chipOn : null}
                accessibilityState={{ selected: filter.voided }} onPress={() => setFilter({ ...filter, voided: !filter.voided })}>
                {t('accounts.chip.voided')}
              </Chip>
            </View>
            <View style={s.sumBar}>
              <Text style={s.sumText}>{t(sum.count === 1 ? 'accounts.sum.one' : 'accounts.sum.other', { n: groupInt(sum.count) })} · {pipesText(sum.pipes, t)}</Text>
              <Text style={s.sumMoney}>{rupees(sum.totalPaise)}</Text>
            </View>
            {shown.length === 0 ? <Text style={s.info}>{t('accounts.invoices.empty')}</Text> : (
              <AdminGroup>
                {shown.map((row, index) => (
                  <AdminRow key={row.id} title={`${row.code} · ${row.customerName}`}
                    subtitle={[[formatLongDate(row.issuedAt.slice(0, 10), language), row.orderCode, row.challanCode].filter(Boolean).join(' · '),
                      pipesText(row.pipes, t)].join('\n')}
                    warn={row.status === 'void' ? [t('accounts.invoices.voidLine', { reason: row.voidReason ?? '' }),
                      row.replacedBy ? t('accounts.invoices.replaced', { code: row.replacedBy }) : null].filter(Boolean).join(' · ') : undefined}
                    right={money(row.total)}
                    tag={row.status === 'void' ? { label: t('accounts.status.void'), on: false } : undefined}
                    last={index === shown.length - 1}
                    onPress={() => router.push({ pathname: '/invoice', params: { id: row.id } })} />
                ))}
              </AdminGroup>
            )}
          </>
        ) : null}
      </ScrollView>
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}
          wrapperStyle={{ bottom: insets.bottom + 8 }}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  message: { alignItems: 'flex-start', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipOn: { backgroundColor: c.tonal },
  sumBar: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, flexDirection: 'row',
    justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  sumText: { color: c.muted, fontSize: 13 },
  sumMoney: { color: c.fg, fontSize: 15, fontWeight: '700' },
});
