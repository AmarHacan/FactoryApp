import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow, SwipeRow } from '@/src/features/access/ui';
import { gaugesHeader, gaugeSubtitle, gaugeTitle, matchesGauge, sortGauges } from '@/src/features/gauges/gauges-logic';
import { useGauges } from '@/src/features/gauges/hooks';
import { moldBadge } from '@/src/features/molds/molds-logic';
import { useListDelete } from '@/src/features/settings-delete/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Settings → Gauges (docs/37 FR-PIP-033, FR-SET-004): by mold, then thickness; search; Add gauge only with Add / edit
 * gauges. With the list view only, rows open the gauge read-only.
 */
export default function GaugesRoute() {
  return <RequireAccess process="gauges"><GaugesScreen /></RequireAccess>;
}

function GaugesScreen() {
  const router = useRouter();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ notice?: string; highlight?: string }>();
  const gauges = useGauges();
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const del = useListDelete('gauge', useCan('gauges.edit'), setToast);

  useEffect(() => {
    if (!params.notice && !params.highlight) return;
    if (params.notice) setToast(params.notice);
    setHighlight(params.highlight ?? null);
    router.setParams({ notice: undefined, highlight: undefined });
  }, [params.notice, params.highlight, router]);

  const all = sortGauges(gauges.data ?? []);
  const shown = all.filter((gauge) => matchesGauge(gauge, search));

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title="Gauges" titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" onScrollBeginDrag={del.closeOpen}>
        {all.length > 0
          ? <Searchbar placeholder="Search mold or gauge" value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
          : null}
        {gauges.isLoading ? <Text style={s.info}>Loading gauges…</Text> : null}
        {gauges.isError ? (
          <View style={s.message}>
            <Text style={s.info}>Couldn&apos;t load gauges. Check your connection.</Text>
            <Button mode="outlined" onPress={() => { void gauges.refetch(); }}>Retry</Button>
          </View>
        ) : null}
        {gauges.data ? (
          <>
            <View style={s.header}>
              <Text style={s.info}>{all.length === 0 ? 'No gauges yet.' : gaugesHeader(all.length)}</Text>
              {all.length > 1 ? <Text style={s.info}>By mold, then thickness</Text> : null}
            </View>
            {shown.length > 0 ? (
              <AdminGroup>
                {shown.map((gauge, index) => (
                  <SwipeRow key={gauge.id} {...del.swipe(gauge.id, gaugeTitle(gauge))}>
                    <AdminRow initials={moldBadge(gauge.moldCode)} title={gaugeTitle(gauge)} subtitle={gaugeSubtitle(gauge)}
                      tag={{ label: gauge.isActive ? 'Active' : 'Inactive', on: gauge.isActive }} highlight={gauge.id === highlight}
                      last={index === shown.length - 1}
                      onPress={() => { if (!del.closeOpen()) router.push({ pathname: '/gauge-edit', params: { id: gauge.id } }); }} />
                  </SwipeRow>
                ))}
              </AdminGroup>
            ) : null}
            {all.length > 0 && shown.length === 0 ? <Text style={s.info}>Nothing matches. Clear the search.</Text> : null}
          </>
        ) : null}
        <Operation op="gauges.edit">
          <Button mode="contained" icon="plus" onPress={() => router.push('/gauge-edit')} style={s.add} contentStyle={s.addContent}>
            Add gauge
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
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  message: { alignItems: 'flex-start', gap: 10 },
  add: { borderRadius: 13, marginTop: 4 },
  addContent: { minHeight: 52 },
});
