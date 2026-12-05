import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { useCustomers } from '@/src/features/sales/hooks';
import { customerSubtitle, matchesCustomer } from '@/src/features/sales/sales-logic';
import { CountBar, flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Sales (docs/41 FR-SAL-003, 010; SAL-CUSTOMERS). SAL-001 has the Customers tab only, opened from Home's Sales card;
 * SAL-002 adds the Orders and Approvals tabs, each by its key (lead, 6 Dec 2026). Add customer needs Add / edit
 * customers; with the list only, a row opens the customer read-only.
 */
export default function SalesRoute() {
  return <RequireAccess process="customers"><SalesScreen /></RequireAccess>;
}

type Tab = 'customers';

function SalesScreen() {
  const router = useRouter();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const params = useLocalSearchParams<{ notice?: string; highlight?: string }>();
  const customers = useCustomers();
  const [tab, setTab] = useState<Tab>('customers');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  useEffect(() => {
    if (!params.notice && !params.highlight) return;
    if (params.notice) setToast(params.notice);
    setHighlight(params.highlight ?? null);
    router.setParams({ notice: undefined, highlight: undefined });
  }, [params.notice, params.highlight, router]);

  const all = customers.data ?? [];
  const shown = all.filter((customer) => matchesCustomer(customer, search));

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('sales.title')} titleStyle={f.title} />
      </Appbar.Header>
      <CountBar<Tab> loading={customers.isLoading} selected={tab} onSelect={setTab}
        items={[{ key: 'customers', label: t('sales.tab.customers'), count: all.length }]} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {all.length > 0
          ? <Searchbar placeholder={t('customers.search')} value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
          : null}
        {customers.isLoading ? <Text style={s.info}>{t('customers.loading')}</Text> : null}
        {customers.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t('customers.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void customers.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {customers.data && all.length === 0 ? <Text style={s.info}>{t('customers.empty')}</Text> : null}
        {shown.length > 0 ? (
          <AdminGroup>
            {shown.map((customer, index) => (
              <AdminRow key={customer.id} title={customer.name} subtitle={`${customer.code} · ${customerSubtitle(customer)}`}
                tag={{ label: t(customer.isActive ? 'settingsList.active' : 'settingsList.inactive'), on: customer.isActive }}
                highlight={customer.id === highlight} last={index === shown.length - 1}
                onPress={() => router.push({ pathname: '/customer-edit', params: { id: customer.id } })} />
            ))}
          </AdminGroup>
        ) : null}
        {all.length > 0 && shown.length === 0 ? <Text style={s.info}>{t('settingsList.noMatch')}</Text> : null}
        <Operation op="customers.edit">
          <Button mode="contained" icon="plus" onPress={() => router.push('/customer-edit')} style={s.add} contentStyle={s.addContent}>
            {t('customers.add')}
          </Button>
        </Operation>
        {customers.data ? <Text style={s.info}>{t('customers.note')}</Text> : null}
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
  add: { borderRadius: 13, marginTop: 4 },
  addContent: { minHeight: 52 },
});
