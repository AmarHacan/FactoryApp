import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useProcessTabs } from '@/src/features/access/hooks';
import { useInventory, useMachineDays, usePipePeople, useReadyStrips } from '@/src/features/pipe-making/hooks';
import {
  inventoryFooter, inventoryRow, matchesBundle, matchesStrip, onMachineRow, readyRow, runningDays, SUPERVISION_TABS, supervisionReady,
  TAB_LABELS, type SupervisionTab,
} from '@/src/features/pipe-making/pipe-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { CountBar, flowStyles as f } from '@/src/features/slitting/ui';

/**
 * Pipe making supervision (docs/35 FR-PIP-001, 002, 006, 016; flow steps 12, 13): tabs with counts, each shown with its
 * view: Ready strips (My machines view), On machine and Inventory. Search covers strip ID, bundle ID or machine.
 */
export default function PipeMakingRoute() {
  return <RequireAccess process="pipe_making"><PipeMakingScreen /></RequireAccess>;
}

function PipeMakingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<SupervisionTab>('my_machines');
  const { tab, allowed } = useProcessTabs('pipe_making', picked, SUPERVISION_TABS);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const ready = useReadyStrips();
  const machines = useMachineDays(null);
  const inventory = useInventory(allowed('inventory'));
  const people = usePipePeople();

  const readyRows = supervisionReady(ready.data ?? [], (machines.data ?? []).map((day) => day.machine));
  const running = runningDays(machines.data ?? []);
  const bundles = inventory.data ?? [];
  const q = search.trim().toLowerCase();
  const shownReady = readyRows.filter((row) => matchesStrip(row.strip, search));
  const shownRunning = running.filter((day) => !q || day.machine.name.toLowerCase().includes(q)
    || (day.run?.strips ?? []).some((strip) => strip.code.toLowerCase().includes(q)));
  const shownBundles = bundles.filter((bundle) => matchesBundle(bundle, search));

  const current = tab === 'my_machines' ? ready : tab === 'on_machine' ? machines : inventory;
  const refetchAll = () => Promise.all([ready.refetch(), machines.refetch(), inventory.refetch()]);
  const onRefresh = async () => { setRefreshing(true); try { await refetchAll(); } finally { setRefreshing(false); } };
  const empty = (text: string) => <Text style={[f.info, s.empty]}>{q ? 'Nothing matches this search.' : text}</Text>;

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => router.navigate('/dashboard')} />
        <Appbar.Content title="Pipe making" titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
        <Searchbar placeholder="Search strip, bundle or machine" value={search} onChangeText={setSearch} autoCapitalize="characters"
          style={f.search} inputStyle={f.searchInput} />
        <CountBar<SupervisionTab> loading={ready.isLoading || machines.isLoading} selected={tab} onSelect={setPicked} show={allowed} items={[
          { key: 'my_machines', label: TAB_LABELS.my_machines, count: readyRows.length },
          { key: 'on_machine', label: TAB_LABELS.on_machine, count: running.length },
          { key: 'inventory', label: TAB_LABELS.inventory, count: bundles.length },
        ]} />

        {current.isError ? (
          <View style={f.message}>
            <Text style={f.messageText}>Couldn&apos;t load this list. Check your connection.</Text>
            <Button mode="outlined" onPress={() => void refetchAll()}>Retry</Button>
          </View>
        ) : null}

        {tab === 'my_machines' && ready.data ? (shownReady.length === 0 ? empty('No strips are ready.') : (
          <View style={f.card}>
            {shownReady.map(({ strip, noMachine }, index) => {
              const row = readyRow(strip);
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

        {tab === 'on_machine' && machines.data ? (shownRunning.length === 0 ? empty('No process is running.') : (
          <View style={f.card}>
            <View style={[s.row, s.line]}>
              <Text style={[f.thText, f.colMain]}>Machine · strips</Text>
              <Text style={[f.thText, s.time]}>Running</Text>
              <Text style={[f.thText, s.kg]}>kg</Text>
            </View>
            {shownRunning.map((day, index) => {
              const row = onMachineRow(day, people);
              return (
                <Pressable key={day.machine.id} accessibilityRole="button" accessibilityLabel={`Open ${row.title}`}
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

        {tab === 'inventory' && inventory.data ? (shownBundles.length === 0 ? empty('No bundles yet.') : (
          <>
            <View style={f.card}>
              <View style={[s.row, s.line]}>
                <Text style={[f.thText, f.colMain]}>Bundle · machine · time</Text>
                <Text style={[f.thText, s.pipes]}>Pipes</Text>
                <Text style={[f.thText, s.kg]}>kg</Text>
              </View>
              {shownBundles.map((bundle, index) => {
                const row = inventoryRow(bundle);
                return (
                  <Pressable key={bundle.id} accessibilityRole="button" accessibilityLabel={`Open ${bundle.code}`}
                    onPress={() => router.push({ pathname: '/pipe-bundle', params: { id: bundle.id } })}
                    style={({ pressed }) => [s.row, index < shownBundles.length - 1 ? s.line : null, pressed ? f.rowPressed : null]}>
                    <View style={f.colMain}>
                      <Text style={f.id}>
                        {bundle.code}
                        {row.tag ? <Text style={row.tag === 'Below' ? s.tagBelow : s.tagAbove}> {row.tag}</Text> : null}
                        {row.corrected ? <Text style={s.tagCorrected}> Corrected</Text> : null}
                      </Text>
                      <Text style={s.muted}>{row.sub}</Text>
                    </View>
                    <Text style={[f.nv, s.pipes]}>{row.pipes}</Text>
                    <Text style={[f.nv, s.kg]}>{row.kg}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={f.info}>{inventoryFooter(bundles)}</Text>
          </>
        )) : null}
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
  pipes: { textAlign: 'right', width: 44 },
  kg: { textAlign: 'right', width: 62 },
  tagBelow: { backgroundColor: c.warnBg, color: c.warnFg, fontSize: 11 },
  tagAbove: { backgroundColor: c.errBg, color: c.err, fontSize: 11 },
  tagCorrected: { backgroundColor: c.tonal, color: c.onTonal, fontSize: 11 },
});
