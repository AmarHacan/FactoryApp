import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { SCREEN_PROCESSES } from '@/src/features/access/screens';
import { accessColors as c, AdminGroup, AdminRow, SwipeRow } from '@/src/features/access/ui';
import { SalesDispatches } from '@/src/features/dispatch/sales-dispatches';
import { useSalesDispatches } from '@/src/features/dispatch/hooks';
import { ActivityAction, useInventoryDelete } from '@/src/features/inventory-delete/ui';
import { useCustomers, useOrders } from '@/src/features/sales/hooks';
import { approvalOrders, isOpenOrder, shownOrders, type OrderFilter } from '@/src/features/sales/order-logic';
import { ApprovalRow, OrderListRow } from '@/src/features/sales/order-ui';
import { customerSubtitle, matchesCustomer } from '@/src/features/sales/sales-logic';
import { CountBar, flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Sales (docs/41 FR-SAL-003, 010, 015; SAL-ORDERS, SAL-APPROVALS, SAL-CUSTOMERS): tabs Orders · Approvals · Customers,
 * each shown with its key. Orders: chips Open / Closed / All, search by customer or SO number, New order. Approvals (the
 * CEO): Pending / Approved. Customers: the list and Add customer; with Customers › Delete a customer with no orders swipes
 * to Delete (DEL-CUST, FR-DEL-009). The clock opens the Activity of the tab's card (orders or customers); the boxes icon
 * beside it opens Inventory, Live and Future (FR-ANL-033). Dispatches (SAL-010, FR-DSP-026): with Orders; key holders see
 * every order's dispatches, others their own orders'.
 */
export default function SalesRoute() {
  return <RequireAccess anyOf={SCREEN_PROCESSES.SALES_SCREEN}><SalesScreen /></RequireAccess>;
}

type Tab = 'orders' | 'approvals' | 'customers' | 'dispatches';

function SalesScreen() {
  const router = useRouter();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const { can, canProcess } = useAccess();
  const params = useLocalSearchParams<{ notice?: string; highlight?: string; tab?: string }>();
  const tabs = (['orders', 'approvals', 'customers', 'dispatches'] as const)
    .filter((key) => canProcess(key === 'orders' || key === 'dispatches' ? 'sales_orders' : key));
  const ordersVisible = tabs.includes('orders') || tabs.includes('approvals');
  const orders = useOrders(ordersVisible);
  const customers = useCustomers(tabs.includes('customers'));
  const dispatches = useSalesDispatches(tabs.includes('dispatches'));
  const [picked, setPicked] = useState<Tab>('orders');
  const tab: Tab = tabs.includes(picked) ? picked : tabs[0] ?? 'customers';
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<OrderFilter>('open');
  const approvalTabs = (['pending', 'approved'] as const).filter((key) => can(`approvals.${key}`));
  const [approvalPicked, setApprovalPicked] = useState<'pending' | 'approved'>('pending');
  const approvalTab = approvalTabs.includes(approvalPicked) ? approvalPicked : approvalTabs[0] ?? 'pending';
  const [toast, setToast] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  useEffect(() => {
    if (!params.notice && !params.highlight && !params.tab) return;
    if (params.notice) setToast(params.notice);
    if (params.tab === 'orders' || params.tab === 'approvals' || params.tab === 'customers' || params.tab === 'dispatches') setPicked(params.tab);
    setHighlight(params.highlight ?? null);
    router.setParams({ notice: undefined, highlight: undefined, tab: undefined });
  }, [params.notice, params.highlight, params.tab, router]);

  const del = useInventoryDelete('customers', setToast, customers.data);
  const allOrders = orders.data ?? [];
  const allCustomers = customers.data ?? [];
  const openOrder = (id: string) => router.push({ pathname: '/sales-order', params: { id } });
  const counts: Record<Tab, number> = {
    orders: allOrders.filter((order) => isOpenOrder(order.status)).length,
    approvals: approvalOrders(allOrders, 'pending').length,
    customers: allCustomers.length,
    dispatches: (dispatches.data ?? []).length,
  };
  const labels: Record<Tab, string> = { orders: t('sales.tab.orders'), approvals: t('sales.tab.approvals'), customers: t('sales.tab.customers'),
    dispatches: t('sales.tab.dispatches') };
  const loading = tab === 'customers' ? customers.isLoading : orders.isLoading;
  const failed = tab === 'customers' ? customers.isError : orders.isError;
  const retry = () => { void (tab === 'customers' ? customers.refetch() : orders.refetch()); };
  const now = new Date();

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('sales.title')} titleStyle={f.title} />
        {/* Inventory, Live and Future (ANL-008, FR-ANL-033): every tab, with the Sales Orders view. */}
        {canProcess('sales_orders') ? (
          <Appbar.Action icon="package-variant-closed" accessibilityLabel={t('live.open')} onPress={() => router.push('/sales-inventory')} />
        ) : null}
        {tab === 'customers' ? <ActivityAction card="customers" /> : canProcess('sales_orders') ? <ActivityAction card="sales_orders" /> : null}
      </Appbar.Header>
      <CountBar<Tab> loading={orders.isLoading || customers.isLoading} selected={tab} onSelect={(key) => { setPicked(key); setSearch(''); }}
        items={tabs.map((key) => ({ key, label: labels[key], count: counts[key] }))} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" onScrollBeginDrag={del.closeOpen}>
        {tab === 'dispatches' ? <SalesDispatches /> : null}
        {tab === 'orders' || tab === 'customers' ? (
          <Searchbar placeholder={t(tab === 'orders' ? 'orders.search' : 'customers.search')} value={search} onChangeText={setSearch}
            style={f.search} inputStyle={f.searchInput} />
        ) : null}
        {tab !== 'dispatches' && loading ? <Text style={s.info}>{t(tab === 'customers' ? 'customers.loading' : 'orders.loading')}</Text> : null}
        {tab !== 'dispatches' && failed ? (
          <View style={s.message}>
            <Text style={s.info}>{t(tab === 'customers' ? 'customers.loadFailed' : 'orders.loadFailed')}</Text>
            <Button mode="outlined" onPress={retry}>{t('common.retry')}</Button>
          </View>
        ) : null}

        {tab === 'orders' && orders.data ? (() => {
          const shown = shownOrders(allOrders, filter, search);
          return (
            <>
              <View style={s.chips}>
                {(['open', 'closed', 'all'] as const).map((key) => (
                  <Chip key={key} selected={filter === key} showSelectedOverlay onPress={() => setFilter(key)}>
                    {key === 'open' ? t('orders.chip.open', { n: counts.orders }) : t(`orders.chip.${key}`)}
                  </Chip>
                ))}
              </View>
              {shown.length > 0 ? (
                <AdminGroup>
                  {shown.map((order, index) => (
                    <OrderListRow key={order.id} order={order} last={index === shown.length - 1} highlight={order.id === highlight}
                      onPress={() => openOrder(order.id)} />
                  ))}
                </AdminGroup>
              ) : <Text style={s.info}>{t(allOrders.length === 0 ? 'orders.empty' : 'settingsList.noMatch')}</Text>}
              <Operation op="sales_orders.edit">
                <Button mode="contained" icon="plus" onPress={() => router.push('/order-edit')} style={s.add} contentStyle={s.addContent}>
                  {t('orders.new')}
                </Button>
              </Operation>
              <Text style={s.info}>{t('orders.note')}</Text>
            </>
          );
        })() : null}

        {tab === 'approvals' && orders.data ? (() => {
          const shown = approvalOrders(allOrders, approvalTab);
          return (
            <>
              <View style={s.chips}>
                {approvalTabs.map((key) => (
                  <Chip key={key} selected={approvalTab === key} showSelectedOverlay onPress={() => setApprovalPicked(key)}>
                    {t(`approvals.chip.${key}`, { n: approvalOrders(allOrders, key).length })}
                  </Chip>
                ))}
              </View>
              {shown.length > 0 ? (
                <AdminGroup>
                  {shown.map((order, index) => (
                    <ApprovalRow key={order.id} order={order} last={index === shown.length - 1} now={now} onPress={() => openOrder(order.id)} />
                  ))}
                </AdminGroup>
              ) : <Text style={s.info}>{t(approvalTab === 'pending' ? 'approvals.nonePending' : 'approvals.noneApproved')}</Text>}
              <Text style={s.info}>{t('approvals.note')}</Text>
            </>
          );
        })() : null}

        {tab === 'customers' && customers.data ? (() => {
          const shown = allCustomers.filter((customer) => matchesCustomer(customer, search));
          return (
            <>
              {allCustomers.length === 0 ? <Text style={s.info}>{t('customers.empty')}</Text> : null}
              {shown.length > 0 ? (
                <AdminGroup>
                  {shown.map((customer, index) => (
                    <SwipeRow key={customer.id} {...del.swipe(customer.id)}>
                      <AdminRow title={customer.name} subtitle={`${customer.code} · ${customerSubtitle(customer)}`}
                        tag={{ label: t(customer.isActive ? 'settingsList.active' : 'settingsList.inactive'), on: customer.isActive }}
                        highlight={customer.id === highlight} last={index === shown.length - 1}
                        onPress={() => { if (!del.closeOpen()) router.push({ pathname: '/customer-edit', params: { id: customer.id } }); }} />
                    </SwipeRow>
                  ))}
                </AdminGroup>
              ) : null}
              {allCustomers.length > 0 && shown.length === 0 ? <Text style={s.info}>{t('settingsList.noMatch')}</Text> : null}
              <Operation op="customers.edit">
                <Button mode="contained" icon="plus" onPress={() => router.push('/customer-edit')} style={s.add} contentStyle={s.addContent}>
                  {t('customers.add')}
                </Button>
              </Operation>
              <Text style={s.info}>{t('customers.note')}</Text>
            </>
          );
        })() : null}
      </ScrollView>
      {del.dialog}
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  message: { alignItems: 'flex-start', gap: 10 },
  add: { borderRadius: 13, marginTop: 4 },
  addContent: { minHeight: 52 },
});
