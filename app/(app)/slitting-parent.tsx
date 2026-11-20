import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { BackHandler, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Appbar, Button, Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDecimal, formatShortDate } from '@/src/features/receiving/services/receiving-format';
import { useReadyParentCoils } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { flowStyles as f, slittingColors as c, StatusLine } from '@/src/features/slitting/ui';

/** FR-SLT-010: only Available parent coils with no operation; coils being slit are continued from their operation. */
export default function ChooseParentScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const repository = useMemo(() => new SlittingRepository(), []);
  const ready = useReadyParentCoils(repository);
  const [search, setSearch] = useState('');

  const close = useCallback(() => { setSearch(''); router.navigate('/big-slitting'); }, [router]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => subscription.remove();
  }, [close]));

  const all = useMemo(() => ready.data ?? [], [ready.data]);
  const term = search.trim().toLowerCase();
  const shown = all.filter((coil) => !term || coil.coilId.toLowerCase().includes(term));

  const header = (
    <View style={s.header}>
      <Searchbar placeholder="Search coil ID" value={search} onChangeText={setSearch}
        style={f.search} inputStyle={f.searchInput} autoCapitalize="characters" />
      <View style={s.ready}>
        <Text style={f.small}>{ready.isLoading ? 'Loading…' : `${all.length} ${all.length === 1 ? 'coil' : 'coils'} ready to slit`}</Text>
        <Text style={f.small}>Newest first</Text>
      </View>
      <View style={[f.grid, f.th]}>
        <Text style={[f.thText, f.colMain]}>Coil ID · received</Text>
        <Text style={[f.thText, f.right, s.colSize]}>T × W mm</Text>
        <Text style={[f.thText, f.right, s.colKg]}>kg</Text>
        <View style={s.colChev} />
      </View>
    </View>
  );

  const empty = ready.isLoading ? (
    <View style={f.tableBody}>{[0, 1, 2, 3].map((i) => <View key={i} style={[f.grid, s.placeholderRow]}><View style={f.placeholder} /></View>)}</View>
  ) : ready.isError ? (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>Couldn&apos;t load coils. Check your connection.</Text>
      <Button mode="outlined" onPress={() => void ready.refetch()}>Retry</Button>
    </View>
  ) : (
    <View style={[f.tableBody, f.message]}>
      <Text style={f.messageText}>{all.length === 0 ? 'No coils are ready to slit. Receive a coil first.' : 'No coils match. Clear the search.'}</Text>
    </View>
  );

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.Action icon="close" onPress={close} accessibilityLabel="Close" />
        <Appbar.Content title="Choose parent coil" titleStyle={f.title} />
      </Appbar.Header>
      <FlatList
        data={shown}
        keyExtractor={(coil) => coil.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={<Text style={[f.info, s.footer]}>Coils already being slit aren&apos;t listed here. Open them from the operations list to add more records.</Text>}
        contentContainerStyle={[s.content, { paddingBottom: 24 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshing={ready.isRefetching}
        onRefresh={() => void ready.refetch()}
        renderItem={({ item, index }) => (
          <Pressable
            onPress={() => { setSearch(''); router.push({ pathname: '/slitting-record', params: { parentId: item.id } }); }}
            accessibilityRole="button"
            accessibilityLabel={`${item.coilId}, received ${formatShortDate(item.receivedDate)}, ${formatDecimal(item.thicknessMm)} by ${formatDecimal(item.widthMm, false)} millimetres, ${formatDecimal(item.originalWeightKg)} kilograms`}
            style={({ pressed }) => [f.grid, f.row, index === shown.length - 1 ? f.rowLast : null, pressed ? f.rowPressed : null]}>
            <View style={f.colMain}>
              <Text style={f.id} numberOfLines={1}>{item.coilId}</Text>
              <StatusLine dot={c.ok} text={formatShortDate(item.receivedDate)} />
            </View>
            <Text style={[f.nv, f.right, s.colSize]} numberOfLines={1}>{formatDecimal(item.thicknessMm)} × {formatDecimal(item.widthMm, false)}</Text>
            <Text style={[f.nv, f.nvBold, f.right, s.colKg]} numberOfLines={1}>{formatDecimal(item.originalWeightKg)}</Text>
            <MaterialCommunityIcons name="chevron-right" size={16} color={c.outline} style={s.colChev} />
          </Pressable>
        )}
      />
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: 14 },
  header: { gap: 10 },
  ready: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2 },
  colSize: { width: 84 },
  colKg: { width: 56 },
  colChev: { width: 16 },
  placeholderRow: { minHeight: 52, paddingVertical: 6 },
  footer: { marginTop: 12 },
});
