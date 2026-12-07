import { useMemo, useState } from 'react';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import type { AccessKey } from '@/src/features/access/catalog';
import { useAccess, useRoles, useUsers } from '@/src/features/access/hooks';
import { useOpeningSummary } from '@/src/features/opening/hooks';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { useAuth } from '@/src/features/auth/auth-provider';
import { signOut as signOutUser } from '@/src/features/auth/auth-service';
import { forgetThisPhone } from '@/src/features/notifications/push';
import { useSlittingTolerance } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { formatPctMilli, pctToMilli } from '@/src/features/slitting/slitting-math';
import { useText } from '@/src/i18n/language';
import { countText, type TextKey } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * Pipe making setup rows (FR-USR-017 c): each shows with that process's list view (owner 28 and 30 Nov, Pipe making
 * decisions 63–67). Molds, Gauges and Manage machines (last, USR-008) open their screens (docs/36, 37, 38).
 */
const SETUP_ROWS: {
  title: TextKey; subtitle: TextKey; icon: 'cog-outline' | 'shape-outline' | 'ruler'; key: AccessKey;
  route: '/molds' | '/gauges' | '/manage-machines';
}[] = [
  { title: 'settings.molds.title', subtitle: 'settings.molds.subtitle', icon: 'shape-outline', key: 'molds.list', route: '/molds' },
  { title: 'settings.gauges.title', subtitle: 'settings.gauges.subtitle', icon: 'ruler', key: 'gauges.list', route: '/gauges' },
  { title: 'settings.machines.title', subtitle: 'settings.machines.subtitle', icon: 'cog-outline', key: 'machines.list', route: '/manage-machines' },
];

/** One row of the Settings Admin group (FR-ACC-010). */
interface AdminLink {
  key: string; icon: 'account-outline' | 'shield-account-outline' | 'package-variant' | 'content-cut' | 'tag-text-outline';
  title: string; subtitle: string; right?: string; route: '/users' | '/roles' | '/opening-stock' | '/slitting-planner' | '/prices';
}

export default function SettingsScreen() {
  const router = useRouter();
  const { t } = useText();
  useBackTo(() => router.navigate('/dashboard'));
  const { session } = useAuth();
  const { access, can } = useAccess();
  // Admin features (FR-ACC-010): each row by its key (Admin has every key); Users and Roles say "View" without Admin.
  const roles = useRoles(can('roles.list'));
  const users = useUsers(can('users.list'));
  // Opening stock (docs/39 FR-OPN-001): only once its database part is applied (null before).
  const opening = useOpeningSummary(can('opening_stock.list'));
  const [isSigningOut, setIsSigningOut] = useState(false);
  const slitting = useMemo(() => new SlittingRepository(), []);
  const tolerance = useSlittingTolerance(slitting);
  // FR-SLT-026 / DEC-033: read-only; it changes only through a reviewed database migration.
  const toleranceText = tolerance.isLoading ? t('settings.tolerance.loading')
    : tolerance.isError || tolerance.data === undefined ? t('settings.tolerance.failed')
    : t('settings.tolerance.value', { pct: formatPctMilli(pctToMilli(tolerance.data)) });
  const version = t('settings.version.value', {
    version: String(Constants.expoConfig?.version ?? t('common.unknown')), build: String(Constants.expoConfig?.android?.versionCode ?? t('common.unknown')),
  });
  const setup = SETUP_ROWS.filter((row) => can(row.key));
  const viewOnly = t('settings.viewOnly');
  const adminRows = [
    can('users.list') ? { key: 'users', icon: 'account-outline', title: t('settings.users.title'), subtitle: access.isAdmin ? t('settings.users.subtitle') : viewOnly,
      right: users.data ? t('settings.users.active', { n: users.data.filter((user) => user.isActive).length }) : undefined, route: '/users' } : null,
    can('roles.list') ? { key: 'roles', icon: 'shield-account-outline', title: t('settings.roles.title'), subtitle: access.isAdmin ? t('settings.roles.subtitle') : viewOnly,
      right: roles.data ? countText(t, 'settings.roles.count', roles.data.length) : undefined, route: '/roles' } : null,
    can('opening_stock.list') && opening.data ? { key: 'opening', icon: 'package-variant', title: t('settings.opening.title'), subtitle: t('settings.opening.subtitle'), route: '/opening-stock' } : null,
    // SPL-001 (docs/40 FR-SPL-002, 012): a tool, not linked to any process.
    can('slitting_planner.use') ? { key: 'planner', icon: 'content-cut', title: t('settings.planner.title'), subtitle: t('settings.planner.subtitle'), route: '/slitting-planner' } : null,
    // Prices (docs/41 FR-SAL-005, SAL-PRICES): for admins and anyone with the Prices list.
    can('prices.list') ? { key: 'prices', icon: 'tag-text-outline', title: t('settings.prices.title'), subtitle: t('settings.prices.subtitle'), route: '/prices' } : null,
  ].filter((row) => row !== null) as AdminLink[];
  const fullName = [access.firstName, access.lastName].filter(Boolean).join(' ');
  const signedInAs = fullName ? `${fullName}${access.username ? ` · ${access.username}` : ''}` : (session?.user.email ?? t('common.unknown'));

  async function signOut() {
    setIsSigningOut(true);
    try {
      // NTF-003 (docs/43 FR-NTF-008): this phone stops getting this person's notifications.
      await forgetThisPhone().catch(() => undefined);
      const { error } = await signOutUser();
      if (error) Alert.alert(t('settings.signOutFailed'), error.message);
    } catch {
      Alert.alert(t('settings.signOutFailed'), t('settings.signOutOffline'));
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {adminRows.length > 0 ? (
          <AdminGroup title={t('settings.group.admin')}>
            {adminRows.map((row, index) => (
              <AdminRow key={row.key} icon={row.icon} title={row.title} subtitle={row.subtitle} right={row.right}
                last={index === adminRows.length - 1} onPress={() => router.push(row.route)} />
            ))}
          </AdminGroup>
        ) : null}
        {setup.length > 0 ? (
          <AdminGroup title={t('process.pipe_making')}>
            {setup.map((row, index) => (
              <AdminRow key={row.route} icon={row.icon} title={t(row.title)} subtitle={t(row.subtitle)} last={index === setup.length - 1}
                onPress={() => router.push(row.route)} />
            ))}
          </AdminGroup>
        ) : null}
        <AdminGroup title={t('settings.group.app')}>
          {/* NTF-003 (docs/43 FR-NTF-010): for everyone. */}
          <AdminRow icon="bell-outline" title={t('ntf.title')} subtitle={t('ntfSet.row')} onPress={() => router.push('/notification-settings')} />
          <AdminRow icon="scale-balance" title={t('settings.tolerance.title')} subtitle={toleranceText} />
          <AdminRow icon="tag-outline" title={t('settings.version.title')} subtitle={version} last />
        </AdminGroup>
        <AdminGroup title={t('settings.group.account')}>
          <View style={styles.account}>
            <Text style={styles.muted}>{t('settings.signedInAs')}</Text>
            <Text style={styles.name}>{signedInAs}</Text>
            {access.roles.length > 0 ? <Text style={styles.muted}>{access.roles.join(' · ')}</Text> : null}
            <Button icon="logout" mode="outlined" onPress={signOut} loading={isSigningOut} disabled={isSigningOut} style={styles.signOut}>{t('settings.signOut')}</Button>
          </View>
        </AdminGroup>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: c.screen, flex: 1 },
  content: { gap: 18, padding: 14, paddingBottom: 32 },
  account: { gap: 4, padding: 14 },
  muted: { color: c.muted, fontSize: 13 },
  name: { color: c.fg, fontSize: 15, fontWeight: '600' },
  signOut: { alignSelf: 'flex-start', marginTop: 10 },
});
