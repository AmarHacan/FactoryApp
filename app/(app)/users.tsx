import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Portal, Searchbar, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useRoles, useUsers } from '@/src/features/access/hooks';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { fullName, matchesUser, sortUsers, userInitials, usersHeader, userRolesText, userSubtitle } from '@/src/features/access/users-logic';
import { usePresence } from '@/src/features/presence/hooks';
import { filterCounts, matchesFilter, sortByPresence, statusOf, statusText, type PresenceFilter } from '@/src/features/presence/presence-logic';
import { PresenceFilters } from '@/src/features/presence/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/** Settings → Users (FR-USR-002): first name A–Z, disabled last; search; Add user at the bottom (Admin only).
 * Anyone with Users list sees it read-only: no Add user (FR-ACC-009).
 * USR-010 (FR-USR-025, 026): each row's status mark and line (status · roles), active first, then away; the All · Active ·
 * Away · No login filter and legend; refreshes on open and on pull-down. Admin only; the Users list view and the time
 * before the migration is applied keep the old line. */
export default function UsersRoute() {
  return <RequireAccess process="users"><UsersScreen /></RequireAccess>;
}

function UsersScreen() {
  const router = useRouter();
  const back = () => router.navigate('/settings');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const params = useLocalSearchParams<{ notice?: string }>();
  const users = useUsers();
  const roles = useRoles();
  const isAdmin = useAccess().access.isAdmin;
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  // USR-010 marks: Admin only (FR-USR-026); the Users list view keeps the old line.
  const presence = usePresence(isAdmin);
  const [filter, setFilter] = useState<PresenceFilter>('all');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  // The marks; null before the apply (the old line and sort stay).
  const marks = isAdmin ? presence.data ?? null : null;
  const all = marks ? sortByPresence(users.data ?? [], marks) : sortUsers(users.data ?? []);
  const shown = all.filter((user) => matchesUser(user, search) && (!marks || matchesFilter(user, marks, filter)));
  const failed = users.isError || roles.isError;
  const loaded = users.data !== undefined && roles.data !== undefined;
  const retry = () => { void users.refetch(); void roles.refetch(); };
  const refresh = async () => {
    setRefreshing(true);
    // refetch() runs even on a disabled query, so the marks only for Admin (the server refuses everyone else).
    await Promise.allSettled([users.refetch(), roles.refetch(), ...(isAdmin ? [presence.refetch()] : [])]);
    setRefreshing(false);
  };
  const now = new Date();
  const line = (user: (typeof all)[number]) => (marks
    ? `${statusText(user.isActive, marks.get(user.id), now, t)} · ${userRolesText(user, roles.data ?? [], t)}`
    : userSubtitle(user, roles.data ?? [], t));

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('settings.users.title')} titleStyle={f.title} />
      </Appbar.Header>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} colors={[c.primary]} />}>
        {all.length > 0
          ? <Searchbar placeholder={t('users.search')} value={search} onChangeText={setSearch} style={f.search} inputStyle={f.searchInput} />
          : null}
        {!loaded && !failed ? <Text style={s.info}>{t('users.loading')}</Text> : null}
        {failed ? (
          <View style={s.message}>
            <Text style={s.info}>{t('users.loadFailed')}</Text>
            <Button mode="outlined" onPress={retry}>{t('common.retry')}</Button>
          </View>
        ) : null}
        {loaded ? (
          <>
            <Text style={s.info}>{usersHeader(all, t)}</Text>
            {marks && all.length > 0
              ? <PresenceFilters filter={filter} counts={filterCounts(all, marks)} onChange={setFilter} />
              : null}
            {shown.length > 0 ? (
              <AdminGroup>
                {shown.map((user, index) => (
                  <AdminRow key={user.id} initials={userInitials(user)} title={fullName(user)}
                    subtitle={line(user)} status={user.isActive ? 'active' : 'disabled'}
                    presence={marks ? statusOf(user, marks) : undefined}
                    last={index === shown.length - 1}
                    onPress={() => router.push({ pathname: '/user-edit', params: { id: user.id } })} />
                ))}
              </AdminGroup>
            ) : null}
            {all.length > 0 && shown.length === 0 ? <Text style={s.info}>{t('settingsList.noMatch')}</Text> : null}
          </>
        ) : null}
        {isAdmin ? (
          <Button mode="contained" icon="account-plus-outline" onPress={() => router.push('/user-edit')} style={s.add} contentStyle={s.addContent}>
            {t('users.add')}
          </Button>
        ) : null}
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
