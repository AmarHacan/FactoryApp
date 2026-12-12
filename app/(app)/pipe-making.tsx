import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AccessKey } from '@/src/features/access/catalog';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { ActivityAction } from '@/src/features/inventory-delete/ui';
import { useInventory, useMachineDays, useMyMachines, usePipePeople, useReadyStrips, useSizeLocks } from '@/src/features/pipe-making/hooks';
import {
  inYard, matchesStrip, onMachineRow, pipeTab, pipeTabs, readyRow, runningDays, supervisionReady,
  TAB_LABELS, type PipeTab,
} from '@/src/features/pipe-making/pipe-logic';
import { NO_PIPE_FILTER, onlyParam, type PipeFilter } from '@/src/features/analytics/pipe-filter';
import { InventoryTab } from '@/src/features/pipe-making/inventory';
import { MachinePanel, MyMachines } from '@/src/features/pipe-making/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { CountBar, flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';
import { useTabSwipe } from '@/src/lib/use-tab-swipe';

/**
 * Pipe making (docs/35 FR-PIP-001 revised 5 Dec, 002, 006, 016; V3 flow steps 1a, 12r–15; PIP-035): the same screen
 * for every role. Tabs with counts, each shown with its view: My machines (opens by default; the machine cards), Ready
 * strips, On machine and Inventory (by pipe size and gauge, PIP-038). With only My machines there is no tab bar, and
 * with one machine its screen shows here. Search (strip ID, bundle ID or machine) is on the other tabs.
 */
export default function PipeMakingRoute() {
  return <RequireAccess process="pipe_making"><PipeMakingScreen /></RequireAccess>;
}

function PipeMakingScreen() {
  const router = useRouter();
  const { t } = useText();
  const back = () => router.navigate('/dashboard');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { can } = useAccess();
  const tabs = pipeTabs((key) => can(key as AccessKey));
  const [picked, setPicked] = useState<PipeTab>('machines');
  const tab = pipeTab(tabs, picked) ?? 'machines';
  const swipe = useTabSwipe(tabs, tab, setPicked);
  const [search, setSearch] = useState('');
  // PIP-040: the Inventory filter chips; kept here only, so they reset when Pipe making is left (FR-PIP-045).
  const [pipeFilter, setPipeFilter] = useState<PipeFilter>(NO_PIPE_FILTER);
  const [refreshing, setRefreshing] = useState(false);
  const mine = useMyMachines();
  const ready = useReadyStrips();
  const machines = useMachineDays(null);
  const inventory = useInventory(tabs.includes('inventory'));
  const locks = useSizeLocks(tabs.includes('inventory'));
  const people = usePipePeople();

  const readyRows = supervisionReady(ready.data ?? [], (machines.data ?? []).map((day) => day.machine), t);
  const running = runningDays(machines.data ?? []);
  // In the yard: a bundle sent out in full by Dispatch leaves Inventory (SAL-003, FR-DSP-011).
  const bundles = inYard(inventory.data ?? []);
  const q = search.trim().toLowerCase();
  const shownReady = readyRows.filter((row) => matchesStrip(row.strip, search));
  const shownRunning = running.filter((day) => !q || day.machine.name.toLowerCase().includes(q)
    || (day.run?.strips ?? []).some((strip) => strip.code.toLowerCase().includes(q)));

  const current = tab === 'ready' ? ready : tab === 'on_machine' ? machines : inventory;
  const refetchAll = () => Promise.all([ready.refetch(), machines.refetch(), inventory.refetch(), locks.refetch()]);
  const onRefresh = async () => { setRefreshing(true); try { await refetchAll(); } finally { setRefreshing(false); } };
  const empty = (text: string) => <Text style={[f.info, s.empty]}>{q ? t('pipe.list.noMatch') : text}</Text>;

  const appbar = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={t('pipe.title')} titleStyle={f.title} />
      <ActivityAction card="pipe_making" />
    </Appbar.Header>
  );
  const bar = tabs.length > 1 ? (
    <CountBar<PipeTab> loading={mine.isLoading || ready.isLoading || machines.isLoading} selected={tab} onSelect={setPicked}
      show={(key) => tabs.includes(key)} items={[
        { key: 'machines', label: t(TAB_LABELS.machines), count: (mine.data ?? []).length },
        { key: 'ready', label: t(TAB_LABELS.ready), count: readyRows.length },
        { key: 'on_machine', label: t(TAB_LABELS.on_machine), count: running.length },
        { key: 'inventory', label: t(TAB_LABELS.inventory), count: bundles.length },
      ]} />
  ) : null;

  if (tab === 'machines') {
    // Only My machines and one machine: that machine's screen (FR-PIP-001).
    const only = tabs.length === 1 && mine.data?.length === 1 ? mine.data[0] : undefined;
    return (
      <View style={f.screen} {...swipe}>
        {appbar}
        {only ? <MachinePanel key={only.machine.id} machineId={only.machine.id} /> : (
          <MyMachines header={bar}
            onOpen={(id) => router.push({ pathname: '/pipe-machine', params: { id } })} />
        )}
      </View>
    );
  }

  return (
    <View style={f.screen} {...swipe}>
      {appbar}
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <Searchbar placeholder={t('pipe.list.search')} value={search} onChangeText={setSearch} autoCapitalize="characters"
          style={f.search} inputStyle={f.searchInput} />
        {bar}

        {current.isError ? (
          <View style={f.message}>
            <Text style={f.messageText}>{t('pipe.list.failed')}</Text>
            <Button mode="outlined" onPress={() => void refetchAll()}>{t('common.retry')}</Button>
          </View>
        ) : null}

        {tab === 'ready' && ready.data ? (shownReady.length === 0 ? empty(t('pipe.list.noReady')) : (
          <View style={f.card}>
            {shownReady.map(({ strip, noMachine }, index) => {
              const row = readyRow(strip, t);
              return (
                <View key={strip.id} style={[s.row, index < shownReady.length - 1 ? s.line : null]}>
                  <View style={f.colMain}>
                    <Text style={f.id}>{strip.code} <Text style={f.small}>{row.sub}</Text></Text>
                    <Text style={noMachine ? s.warn : s.muted}>{noMachine ? `${row.size} · ${noMachine}` : row.size}</Text>
                  </View>
                  <Text style={f.nv}>{row.kg}</Text>
                </View>
              );
            })}
          </View>
        )) : null}

        {tab === 'on_machine' && machines.data ? (shownRunning.length === 0 ? empty(t('pipe.list.noRunning')) : (
          <View style={f.card}>
            <View style={[s.row, s.line]}>
              <Text style={[f.thText, f.colMain]}>{t('pipe.list.head.machine')}</Text>
              <Text style={[f.thText, s.time]}>{t('pipe.complete.running')}</Text>
              <Text style={[f.thText, s.kg]}>{t('common.col.kg')}</Text>
            </View>
            {shownRunning.map((day, index) => {
              const row = onMachineRow(day, people, new Date(), t);
              return (
                <Pressable key={day.machine.id} accessibilityRole="button" accessibilityLabel={t('pipe.ui.openRow', { label: row.title })}
                  onPress={() => router.push({ pathname: '/pipe-run', params: { id: day.machine.id } })}
                  style={({ pressed }) => [s.row, index < shownRunning.length - 1 ? s.line : null, pressed ? f.rowPressed : null]}>
                  <View style={f.colMain}>
                    <Text style={s.title}>{row.title}</Text>
                    <Text style={s.muted}>{row.sub}</Text>
                  </View>
                  <Text style={[f.nv, s.time]}>{row.running}</Text>
                  <Text style={[f.nv, s.kg]}>{row.kg}</Text>
                  <MaterialCommunityIcons name="chevron-right" size={18} color={c.outline} />
                </Pressable>
              );
            })}
          </View>
        )) : null}

        {tab === 'inventory' && inventory.data ? (
          <InventoryTab bundles={bundles} locks={locks.data} search={search} filter={pipeFilter} onFilter={setPipeFilter} empty={empty}
            onSize={(size) => { const only = onlyParam(pipeFilter); router.push({ pathname: '/pipe-size', params: only ? { size, only } : { size } }); }}
            onBundle={(id) => router.push({ pathname: '/pipe-bundle', params: { id } })} />
        ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 10, padding: 16, paddingBottom: 32 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 8, minHeight: 46, paddingHorizontal: 12, paddingVertical: 6 },
  line: { borderBottomColor: c.soft, borderBottomWidth: 1 },
  title: { color: c.fg, fontSize: 14, fontWeight: '600' },
  muted: { color: c.muted, fontSize: 12 },
  warn: { color: c.warnFg, fontSize: 12, fontWeight: '600' },
  empty: { paddingVertical: 16, textAlign: 'center' },
  time: { textAlign: 'right', width: 70 },
  kg: { textAlign: 'right', width: 62 },
});
