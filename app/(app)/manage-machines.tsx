import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { AdminGroup, AdminRow, SwipeRow } from '@/src/features/access/ui';
import { useMachines } from '@/src/features/machines/hooks';
import { machinesHeader, machineSubtitle, matchesMachine, sortMachines } from '@/src/features/machines/machines-logic';
import { machineStyles as m, statusTag } from '@/src/features/machines/ui';
import { useListDelete } from '@/src/features/settings-delete/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Settings → Manage machines (docs/38 FR-PIP-021, FR-SET-003, 004): machines A–Z, inactive last; search machine or
 * operator; Add machine only with Add / edit machines. A row opens the machine's setup (mold, gauge, operators).
 */
export default function ManageMachinesRoute() {
  return <RequireAccess process="machines"><ManageMachinesScreen /></RequireAccess>;
}

function ManageMachinesScreen() {
  const router = useRouter();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const params = useLocalSearchParams<{ notice?: string; highlight?: string }>();
  const machines = useMachines();
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const del = useListDelete('machine', useCan('machines.edit'), setToast);

  useEffect(() => {
    if (!params.notice && !params.highlight) return;
    if (params.notice) setToast(params.notice);
    setHighlight(params.highlight ?? null);
    router.setParams({ notice: undefined, highlight: undefined });
  }, [params.notice, params.highlight, router]);

  const all = sortMachines(machines.data ?? []);
  const shown = all.filter((machine) => matchesMachine(machine, search));

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('settings.machines.title')} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" onScrollBeginDrag={del.closeOpen}>
        {all.length > 0
          ? <Searchbar placeholder={t('machines.search')} value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
          : null}
        {machines.isLoading ? <Text style={m.muted}>{t('machines.loading')}</Text> : null}
        {machines.isError ? (
          <View style={s.message}>
            <Text style={m.muted}>{t('machines.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void machines.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {machines.data ? (
          <>
            <View style={s.header}>
              <Text style={m.muted}>{all.length === 0 ? t('machines.empty') : machinesHeader(all, t)}</Text>
              {all.length > 1 ? <Text style={m.muted}>{t('machines.az')}</Text> : null}
            </View>
            {shown.length > 0 ? (
              <AdminGroup>
                {shown.map((machine, index) => (
                  <SwipeRow key={machine.id} {...del.swipe(machine.id, machine.name)}>
                    <AdminRow initials={machine.name.slice(0, 3).toUpperCase()} title={machine.name}
                      subtitle={machineSubtitle(machine, t)} tag={statusTag(machine, t)} highlight={machine.id === highlight}
                      last={index === shown.length - 1}
                      onPress={() => { if (!del.closeOpen()) router.push({ pathname: '/machine-setup', params: { id: machine.id } }); }} />
                  </SwipeRow>
                ))}
              </AdminGroup>
            ) : null}
            {all.length > 0 && shown.length === 0 ? <Text style={m.muted}>{t('settingsList.noMatch')}</Text> : null}
          </>
        ) : null}
        <Operation op="machines.edit">
          <Button mode="contained" icon="plus" onPress={() => router.push('/machine-edit')} style={s.add} contentStyle={s.addContent}>
            {t('machines.add')}
          </Button>
        </Operation>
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
  header: { flexDirection: 'row', justifyContent: 'space-between' },
  message: { alignItems: 'flex-start', gap: 10 },
  add: { borderRadius: 13, marginTop: 4 },
  addContent: { minHeight: 52 },
});
