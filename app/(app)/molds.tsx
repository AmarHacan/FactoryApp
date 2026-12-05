import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Operation, RequireAccess } from '@/src/features/access/guards';
import { useCan } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow, SwipeRow } from '@/src/features/access/ui';
import { useMolds, useReadyStripWidths } from '@/src/features/molds/hooks';
import { useListDelete } from '@/src/features/settings-delete/ui';
import {
  matchesMold, missingWidthLine, missingWidths, moldBadge, moldsHeader, moldSubtitle, sortMolds,
} from '@/src/features/molds/molds-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Settings → Molds (docs/36 FR-PIP-030, FR-SET-004): active by strip width then code, inactive last; search; the
 * missing-width line; Add mold only with Add / edit molds. With the list view only, rows open the mold read-only.
 */
export default function MoldsRoute() {
  return <RequireAccess process="molds"><MoldsScreen /></RequireAccess>;
}

function MoldsScreen() {
  const router = useRouter();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const params = useLocalSearchParams<{ notice?: string; highlight?: string }>();
  const molds = useMolds();
  const ready = useReadyStripWidths();
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const del = useListDelete('mold', useCan('molds.edit'), setToast);

  useEffect(() => {
    if (!params.notice && !params.highlight) return;
    if (params.notice) setToast(params.notice);
    setHighlight(params.highlight ?? null);
    router.setParams({ notice: undefined, highlight: undefined });
  }, [params.notice, params.highlight, router]);

  const all = sortMolds(molds.data ?? []);
  const shown = all.filter((mold) => matchesMold(mold, search));
  // The warning needs both lists; if the strips can't load, the list still shows without it.
  const warning = molds.data && ready.data ? missingWidthLine(missingWidths(molds.data, ready.data), t) : null;

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('settings.molds.title')} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" onScrollBeginDrag={del.closeOpen}>
        {all.length > 0
          ? <Searchbar placeholder={t('molds.search')} value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
          : null}
        {molds.isLoading ? <Text style={s.info}>{t('molds.loading')}</Text> : null}
        {molds.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t('molds.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => { void molds.refetch(); void ready.refetch(); }}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {molds.data ? (
          <>
            <View style={s.header}>
              <Text style={s.info}>{all.length === 0 ? t('molds.empty') : moldsHeader(all.length, t)}</Text>
              {all.length > 1 ? <Text style={s.info}>{t('molds.byStrip')}</Text> : null}
            </View>
            {shown.length > 0 ? (
              <AdminGroup>
                {shown.map((mold, index) => (
                  <SwipeRow key={mold.id} {...del.swipe(mold.id, mold.code)}>
                    <AdminRow initials={moldBadge(mold.code)} title={mold.code} subtitle={moldSubtitle(mold, t)}
                      tag={{ label: t(mold.isActive ? 'settingsList.active' : 'settingsList.inactive'), on: mold.isActive }} highlight={mold.id === highlight}
                      last={index === shown.length - 1}
                      onPress={() => { if (!del.closeOpen()) router.push({ pathname: '/mold-edit', params: { id: mold.id } }); }} />
                  </SwipeRow>
                ))}
              </AdminGroup>
            ) : null}
            {all.length > 0 && shown.length === 0 ? <Text style={s.info}>{t('settingsList.noMatch')}</Text> : null}
            {warning ? <Text style={s.warning}>{warning}</Text> : null}
          </>
        ) : null}
        <Operation op="molds.edit">
          <Button mode="contained" icon="plus" onPress={() => router.push('/mold-edit')} style={s.add} contentStyle={s.addContent}>
            {t('molds.add')}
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
  warning: { backgroundColor: c.warnBg, borderRadius: 10, color: c.warnFg, fontSize: 14, lineHeight: 20, padding: 12 },
  message: { alignItems: 'flex-start', gap: 10 },
  add: { borderRadius: 13, marginTop: 4 },
  addContent: { minHeight: 52 },
});
