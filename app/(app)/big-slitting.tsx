import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { useBigSlittingOperations } from '@/src/features/slitting/hooks';
import type { BigSlittingOperation } from '@/src/features/slitting/models';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { formatMilli, operationBalance } from '@/src/features/slitting/slitting-math';
import { CountBar, flowStyles as f, operationStatusDisplay, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';

type Filter = 'all' | 'in_progress' | 'completed';
const weightLeftMilli = (operation: BigSlittingOperation) => operationBalance(operation).weightLeft;

export default function BigSlittingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new SlittingRepository(), []);
  const operations = useBigSlittingOperations(repository);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const all = useMemo(() => operations.data ?? [], [operations.data]);
  const counts = useMemo(() => ({
    all: all.length,
    in_progress: all.filter((operation) => operation.status === 'in_progress').length,
    completed: all.filter((operation) => operation.status === 'completed').length,
  }), [all]);
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return all.filter((operation) => (filter === 'all' || operation.status === filter)
      && (!term || [operation.parentCoilCode, ...operation.children.map((child) => child.childCode)]
        .some((code) => code.toLowerCase().includes(term))));
  }, [all, filter, search]);

  const header = (
    <View style={s.header}>
      <Button mode="contained" icon="content-cut" onPress={() => router.push('/slitting-parent')}
        contentStyle={f.btn} labelStyle={f.btnLabel} style={f.btnShape}>New slitting</Button>
      <Searchbar placeholder="Search parent or child coil ID" value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <CountBar<Filter> loading={operations.isLoading} selected={filter} onSelect={setFilter} items={[
        { key: 'all', label: 'All', count: counts.all },
        { key: 'in_progress', label: 'In progress', count: counts.in_progress },
        { key: 'completed', label: 'Completed', count: counts.completed },
      ]} />
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>Parent coil · status</Text>
        <Text style={[f.thText, f.right, s.colCoils]}>Coils</Text>
        <Text style={[f.thText, f.right, s.colLeft]}>Left kg</Text>
        <View style={s.colChev} />
      </View>
    </View>
  );

  const empty = operations.isLoading ? (
    <View style={f.tableBody}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
  ) : operations.isError ? (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>Couldn&apos;t load operations. Check your connection.</Text>
      <Button mode="outlined" onPress={() => void operations.refetch()}>Retry</Button>
    </View>
  ) : (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{all.length === 0
        ? 'No slitting yet. Tap New slitting to cut the first coil.'
        : 'No operations match. Clear the search or pick another filter.'}</Text>
    </View>
  );

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={() => router.navigate('/dashboard')} />
        <Appbar.Content title="Big Slitting" titleStyle={f.title} />
      </Appbar.Header>
      <FlatList
        data={shown}
        keyExtractor={(operation) => operation.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshing={operations.isRefetching}
        onRefresh={() => void operations.refetch()}
        renderItem={({ item, index }) => {
          const status = operationStatusDisplay[item.status];
          const left = weightLeftMilli(item);
          const coilCount = item.children.filter((child) => child.childType === 'coil').length;
          return (
            <Pressable onPress={() => router.push({ pathname: '/big-slitting-operation', params: { id: item.id } })}
              accessibilityRole="button" accessibilityHint="Opens the operation"
              accessibilityLabel={`${item.parentCoilCode}, ${status.label}, started ${formatShortDate(item.operationDate)}, ${coilCount} child coils, ${formatMilli(left)} kilograms left`}
              style={({ pressed }) => [f.grid, f.row, index === shown.length - 1 ? f.rowLast : null, pressed ? f.rowPressed : null]}>
              <View style={f.colMain}>
                <Text style={f.id} numberOfLines={1}>{item.parentCoilCode}</Text>
                <StatusLine dot={status.dot} text={`${status.label} · ${formatShortDate(item.operationDate)}`} />
              </View>
              <Text style={[f.nv, f.right, s.colCoils]}>{coilCount}</Text>
              <Text style={[f.nv, f.right, s.colLeft, item.status === 'in_progress' ? f.nvLeft : null]}>{formatMilli(left)}</Text>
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
  colCoils: { width: 44 },
  colLeft: { width: 68 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
});
