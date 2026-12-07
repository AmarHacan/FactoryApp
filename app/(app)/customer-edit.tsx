import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, Switch, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, SaveFooter } from '@/src/features/access/ui';
import { DeleteSection } from '@/src/features/inventory-delete/ui';
import { useCustomers, useSaveCustomer } from '@/src/features/sales/hooks';
import { customerErrorPlace, customerErrors, type CustomerField } from '@/src/features/sales/sales-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import type { TextKey } from '@/src/i18n/text';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Sales → Customers → Add customer / a customer (docs/41 FR-SAL-004, SAL-CUSTOMER-EDIT): code issued once on save,
 * Name, City, Address, Phone number and Active. There is no delete: a customer is made inactive. Without Add / edit
 * customers the customer is shown read-only. save_customer checks every rule again.
 */
export default function CustomerEditRoute() {
  const formKey = useFreshFormKey();
  return <RequireAccess process="customers"><CustomerEditScreen key={formKey} /></RequireAccess>;
}

const ORDER: Exclude<CustomerField, 'form'>[] = ['name', 'city', 'address', 'phone'];

function CustomerEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const canEdit = useCan('customers.edit');
  const customers = useCustomers();
  const save = useSaveCustomer();

  const editing = Boolean(id);
  const customer = id ? customers.data?.find((item) => item.id === id) : undefined;
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [active, setActive] = useState(true);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: CustomerField; message: string } | null>(null);

  useEffect(() => {
    if (!customer || loadedFor === customer.id) return;
    setName(customer.name);
    setCity(customer.city);
    setAddress(customer.address ?? '');
    setPhone(customer.phone);
    setActive(customer.isActive);
    setLoadedFor(customer.id);
  }, [customer, loadedFor]);

  const back = () => router.navigate({ pathname: '/sales', params: { tab: 'customers' } });
  useBackTo(back);
  const header = (title: string) => (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={title} titleStyle={f.title} />
    </Appbar.Header>
  );

  if (!editing && !canEdit) {
    return <View style={f.screen}>{header(t('customers.add'))}<View style={s.content}><Text style={s.info}>{t('customers.noAccessAdd')}</Text></View></View>;
  }
  if (editing && !customer) {
    return (
      <View style={f.screen}>
        {header(t('customers.title.one'))}
        <View style={s.content}>
          {customers.isError ? (
            <>
              <Text style={s.info}>{t('customers.loadFailed')}</Text>
              <Button mode="outlined" onPress={() => { void customers.refetch(); }} style={s.start}>{t('common.retry')}</Button>
            </>
          ) : <Text style={s.info}>{customers.data ? t('customers.gone') : t('customers.loading')}</Text>}
        </View>
      </View>
    );
  }

  const ready = !editing || loadedFor === id;
  const readOnly = !canEdit;
  const disabled = !ready || readOnly;
  const local = customerErrors({ name, city, address, phone }, t);
  const server = (place: CustomerField) => (serverError?.place === place ? serverError.message : null);
  const clearServer = (place: CustomerField) => {
    if (serverError && (serverError.place === place || serverError.place === 'form')) setServerError(null);
  };
  const errors = Object.fromEntries(ORDER.map((field) => [field, (tried ? local[field] : null) ?? server(field)])) as typeof local;
  const firstProblem = ORDER.find((field) => local[field]) ?? null;

  const onSave = () => {
    setTried(true);
    setServerError(null);
    if (firstProblem || save.isPending || !ready) return;
    save.mutate({ id: id ?? null, name, city, address, phone, isActive: active }, {
      onSuccess: (saved) => router.navigate({
        pathname: '/sales',
        params: { tab: 'customers', highlight: saved.id, notice: t(editing ? 'customers.saved' : 'customers.added', { code: saved.code, name: name.trim() }) },
      }),
      onError: (error) => {
        const message = errorText(error);
        if (!message) { setServerError({ place: 'form', message: SAVE_CONNECTION_ERROR }); return; }
        setServerError({ place: customerErrorPlace(message), message });
      },
    });
  };

  const title = !editing ? t('customers.add') : (customer?.name ?? t('customers.title.one'));
  return (
    <View style={f.screen}>
      {header(title)}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.code}>
            <Text style={s.codeLabel}>{t('customers.label.code')}</Text>
            <Text style={s.codeValue}>{customer?.code ?? t('customers.codeAuto')}</Text>
          </View>
          <Field label={t('customers.label.name')} value={name} maxLength={60} error={errors.name} disabled={disabled}
            onChange={(next) => { setName(next); clearServer('name'); }} />
          <Field label={t('customers.label.city')} value={city} maxLength={40} error={errors.city} disabled={disabled}
            onChange={(next) => { setCity(next); clearServer('city'); }} />
          <Field label={t('customers.label.address')} value={address} maxLength={200} error={errors.address} disabled={disabled}
            hint={t('customers.hint.address')} onChange={(next) => { setAddress(next); clearServer('address'); }} />
          <Field label={t('customers.label.phone')} value={phone} maxLength={20} error={errors.phone} disabled={disabled} phone
            onChange={(next) => { setPhone(next); clearServer('phone'); }} />
          <View style={s.activeRow}>
            <Text style={s.activeLabel}>{t('settingsList.active')}</Text>
            <Switch value={active} disabled={disabled} onValueChange={setActive} accessibilityLabel={t('settingsList.active')} />
          </View>
          <Text style={s.info}>{t('customers.keepNote')}</Text>
          {customer ? (
            <DeleteSection card="customers" id={customer.id} label={customer.name}
              onDeleted={(notice) => router.navigate({ pathname: '/sales', params: { tab: 'customers', notice } })} />
          ) : null}
        </ScrollView>
        {readOnly ? null : (
          <SaveFooter label={firstProblem ? t(`customers.fix.${firstProblem}` as TextKey) : t('customers.save')} busy={save.isPending}
            onPress={onSave} error={server('form')} />
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

function Field({ label, value, onChange, error, hint, maxLength, disabled, phone }: {
  label: string; value: string; onChange: (text: string) => void; error: string | null; hint?: string; maxLength: number;
  disabled?: boolean; phone?: boolean;
}) {
  return (
    <View>
      <TextInput mode="outlined" label={label} value={value} maxLength={maxLength} disabled={disabled} error={Boolean(error)}
        keyboardType={phone ? 'phone-pad' : 'default'} autoCapitalize={phone ? 'none' : 'words'} autoCorrect={false} onChangeText={onChange} />
      {error || hint ? <HelperText type={error ? 'error' : 'info'} visible>{error ?? hint}</HelperText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  code: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1, gap: 2, paddingHorizontal: 14, paddingVertical: 10 },
  codeLabel: { color: c.muted, fontSize: 12 },
  codeValue: { color: c.fg, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '600' },
  activeRow: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 10, borderWidth: 1,
    flexDirection: 'row', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14 },
  activeLabel: { color: c.fg, fontSize: 15, fontWeight: '600' },
});
