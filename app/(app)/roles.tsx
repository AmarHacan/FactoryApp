import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { initials, roleSummary, usersText } from '@/src/features/access/access-logic';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useRoles } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/** Settings → Roles (FR-ACC-001): Admin first and locked, then every role A–Z; Add role at the bottom (Admin only).
 * Anyone with Roles list sees it read-only: no Add role (FR-ACC-009). */
export default function RolesRoute() {
  return <RequireAccess process="roles"><RolesScreen /></RequireAccess>;
}

function RolesScreen() {
  const router = useRouter();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const params = useLocalSearchParams<{ notice?: string }>();
  const roles = useRoles();
  const isAdmin = useAccess().access.isAdmin;
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  const all = roles.data ?? [];
  const admin = all.find((role) => role.isAdmin);
  const others = all.filter((role) => !role.isAdmin);
  const term = search.trim().toLowerCase();
  const shown = others.filter((role) => !term || role.name.toLowerCase().includes(term));

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('settings.roles.title')} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {others.length > 0
          ? <Searchbar placeholder={t('roles.search')} value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
          : null}
        {roles.isLoading ? <Text style={s.info}>{t('roles.loading')}</Text> : null}
        {roles.isError ? (
          <View style={s.message}>
            <Text style={s.info}>{t('roles.loadFailed')}</Text>
            <Button mode="outlined" onPress={() => void roles.refetch()}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {roles.data ? (
          <AdminGroup>
            {admin ? <AdminRow initials="AD" title="Admin" subtitle={`${t('roles.everything')} · ${usersText(admin.userCount, t)}`} locked last={shown.length === 0} /> : null}
            {shown.map((role, index) => (
              <AdminRow key={role.id} initials={initials(role.name)} title={role.name}
                subtitle={`${roleSummary(role.keys, false, t)} · ${usersText(role.userCount, t)}`} last={index === shown.length - 1}
                onPress={() => router.push({ pathname: '/role-edit', params: { id: role.id } })} />
            ))}
          </AdminGroup>
        ) : null}
        {roles.data && others.length === 0
          ? <Text style={s.info}>{t('roles.empty')}</Text> : null}
        {roles.data && others.length > 0 && shown.length === 0 ? <Text style={s.info}>{t('settingsList.noMatch')}</Text> : null}
        {isAdmin ? <Button mode="contained" icon="plus" onPress={() => router.push('/role-edit')} style={s.add} contentStyle={s.addContent}>{t('roles.add')}</Button> : null}
      </ScrollView>
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={f.toastOk}>{toast ?? ''}</Snackbar>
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
