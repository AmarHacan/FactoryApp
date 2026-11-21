import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatShortDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { CountBar, flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';
import { useWashingRuns } from '@/src/features/washing/hooks';
import type { WashingRun } from '@/src/features/washing/models';
import { WashingRepository } from '@/src/features/washing/repository';
import { formatMilli, hhmm, storedToMilli } from '@/src/features/washing/washing-math';

type Filter = 'all' | 'in_washing' | 'finished';

/** kg is the weight before washing while in the tank, and after washing once finished (design step 1). */
function runKg(run: WashingRun): number {
  return run.coils.reduce((sum, coil) => sum + storedToMilli(run.status === 'finished' && coil.weightAfterKg ? coil.weightAfterKg : coil.weightBeforeKg), 0);
}

/** FR-WSH-001: one row per wash (tank load); loads still in the tank first. */
export default function WashingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new WashingRepository(), []);
  const runs = useWashingRuns(repository);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const all = useMemo(() => [...(runs.data ?? [])].sort((a, b) =>
    (a.status === b.status ? 0 : a.status === 'in_washing' ? -1 : 1) || b.startedAt.localeCompare(a.startedAt)), [runs.data]);
  const counts = {
    all: all.length,
    in_washing: all.filter((run) => run.status === 'in_washing').length,
    finished: all.filter((run) => run.status === 'finished').length,
  };
  const term = search.trim().toLowerCase();
  const shown = all.filter((run) => (filter === 'all' || run.status === filter)
    && (!term || [run.reference ?? '', ...run.coils.map((coil) => coil.childCode)].some((text) => text.toLowerCase().includes(term))));

  const header = (
    <View style={s.header}>
      <Button mode="contained" icon="water-outline" onPress={() => router.push('/washing-start')}
        contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>Start washing</Button>
      <Searchbar placeholder="Search coil ID or reference" value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <CountBar<Filter> loading={runs.isLoading} selected={filter} onSelect={setFilter} items={[
        { key: 'all', label: 'All', count: counts.all },
        { key: 'in_washing', label: 'In washing', count: counts.in_washing },
        { key: 'finished', label: 'Finished', count: counts.finished },
      ]} />
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>Coils · status</Text>
        <Text style={[f.thText, f.right, s.colCount]}>Coils</Text>
        <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
        <View style={s.colChev} />
      </View>
    </View>
  );

  const empty = runs.isLoading ? (
    <View style={f.tableBody}>{[0, 1, 2, 3].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
  ) : runs.isError ? (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>Couldn&apos;t load washes. Check your connection.</Text>
      <Button mode="outlined" onPress={() => void runs.refetch()}>Retry</Button>
    </View>
  ) : (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{all.length === 0 ? 'No washes yet. Tap Start washing to put the first coils in the tank.' : 'No washes match. Clear the search or pick another filter.'}</Text>
    </View>
  );

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => router.navigate('/dashboard')} />
        <Appbar.Content title="Acid pickling / washing" titleStyle={f.title} />
      </Appbar.Header>
      <FlatList
        data={shown}
        keyExtractor={(run) => run.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={all.length ? <Text style={[f.info, s.footer]}>kg is the weight before washing while in the tank, and the weight after washing once finished.</Text> : null}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={runs.isRefetching}
        onRefresh={() => void runs.refetch()}
        renderItem={({ item, index }) => {
          const inWashing = item.status === 'in_washing';
          const started = new Date(item.startedAt);
          const when = inWashing ? hhmm(started) : formatShortDate(toIsoDate(new Date(item.finishedAt ?? item.startedAt)));
          const codes = item.coils.map((coil) => coil.childCode).join(', ');
          return (
            <Pressable onPress={() => router.push({ pathname: '/washing-run', params: { id: item.id } })}
              accessibilityRole="button" accessibilityHint="Opens the wash"
              accessibilityLabel={`${codes}, ${inWashing ? 'in washing since' : 'finished'} ${when}, ${item.coils.length} coils, ${formatMilli(runKg(item))} kilograms`}
              style={({ pressed }) => [f.grid, f.row, index === shown.length - 1 ? f.rowLast : null, pressed ? f.rowPressed : null]}>
              <View style={f.colMain}>
                <Text style={f.id} numberOfLines={1}>{codes}</Text>
                <StatusLine dot={inWashing ? c.primary : c.outline} text={`${inWashing ? 'In washing' : 'Finished'} · ${when}`} />
              </View>
              <Text style={[f.nv, f.right, s.colCount]}>{item.coils.length}</Text>
              <Text style={[f.nv, f.nvBold, f.right, s.colKg]}>{formatMilli(runKg(item))}</Text>
              <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  header: { gap: 10 },
  colCount: { width: 44 },
  colKg: { width: 64 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  footer: { marginTop: 12 },
});
