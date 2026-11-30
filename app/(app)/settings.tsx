import { useMemo, useState } from 'react';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Portal, Snackbar, Text } from 'react-native-paper';
import type { AccessKey } from '@/src/features/access/catalog';
import { useAccess, useRoles, useUsers } from '@/src/features/access/hooks';
import { useOpeningSummary } from '@/src/features/opening/hooks';
import { accessColors as c, AdminGroup, AdminRow } from '@/src/features/access/ui';
import { useAuth } from '@/src/features/auth/auth-provider';
import { useSlittingTolerance } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { formatPctMilli, pctToMilli } from '@/src/features/slitting/slitting-math';
import { supabase } from '@/src/lib/supabase';

/**
 * Pipe making setup rows (FR-USR-017 c): each shows with that process's list view (owner 28 Nov, Pipe making decisions
 * 63–64). Molds and Gauges open their screens (docs/36, 37); the others come with their own tasks.
 */
const SETUP_ROWS: {
  title: string; subtitle: string; icon: 'cog-outline' | 'shape-outline' | 'ruler' | 'account-group-outline'; key: AccessKey;
  /** The screen it opens; rows without one aren't built yet. */
  route?: '/molds' | '/gauges';
}[] = [
  { title: 'Machines', subtitle: 'Add, edit, set mold & gauge', icon: 'cog-outline', key: 'machines.list' },
  { title: 'Molds', subtitle: 'Add, edit', icon: 'shape-outline', key: 'molds.list', route: '/molds' },
  { title: 'Gauges', subtitle: 'Add, edit', icon: 'ruler', key: 'gauges.list', route: '/gauges' },
  { title: 'Manage operators', subtitle: 'Who works on which machine', icon: 'account-group-outline', key: 'operators.list' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { access, can } = useAccess();
  const roles = useRoles(access.isAdmin);
  const users = useUsers(access.isAdmin);
  // Opening stock (docs/39 FR-OPN-001): admin only, and only once its database part is applied (null before).
  const opening = useOpeningSummary(access.isAdmin);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const slitting = useMemo(() => new SlittingRepository(), []);
  const tolerance = useSlittingTolerance(slitting);
  // FR-SLT-026 / DEC-033: read-only; it changes only through a reviewed database migration.
  const toleranceText = tolerance.isLoading ? 'Loading…'
    : tolerance.isError || tolerance.data === undefined ? "Couldn't load. Check your connection."
    : `${formatPctMilli(pctToMilli(tolerance.data))}% of the parent weight · read-only`;
  const version = `${String(Constants.expoConfig?.version ?? 'Unknown')} · Build ${String(Constants.expoConfig?.android?.versionCode ?? 'Unknown')}`;
  const setup = SETUP_ROWS.filter((row) => can(row.key));
  const fullName = [access.firstName, access.lastName].filter(Boolean).join(' ');
  const signedInAs = fullName ? `${fullName}${access.username ? ` · ${access.username}` : ''}` : (session?.user.email ?? 'Unknown');
  const roleCount = roles.data ? `${roles.data.length} role${roles.data.length === 1 ? '' : 's'}` : undefined;

  async function signOut() {
    setIsSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) Alert.alert('Sign out failed', error.message);
    } catch {
      Alert.alert('Sign out failed', 'Unable to sign out. Check your connection and try again.');
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {access.isAdmin ? (
          <AdminGroup title="Admin">
            <AdminRow icon="account-outline" title="Users" subtitle="Who can sign in, with their roles"
              right={users.data ? `${users.data.filter((user) => user.isActive).length} active` : undefined}
              onPress={() => router.push('/users')} />
            <AdminRow icon="shield-account-outline" title="Roles" subtitle="What each kind of job can see and do"
              right={roleCount} last={!opening.data} onPress={() => router.push('/roles')} />
            {opening.data ? (
              <AdminRow icon="package-variant" title="Opening stock" subtitle="Stock already on the floor" last
                onPress={() => router.push('/opening-stock')} />
            ) : null}
          </AdminGroup>
        ) : null}
        {setup.length > 0 ? (
          <AdminGroup title="Pipe making">
            {setup.map((row, index) => (
              <AdminRow key={row.title} icon={row.icon} title={row.title} subtitle={row.subtitle} last={index === setup.length - 1}
                onPress={() => (row.route ? router.push(row.route) : setToast(`${row.title} isn't in the app yet.`))} />
            ))}
          </AdminGroup>
        ) : null}
        <AdminGroup title="App">
          <AdminRow icon="scale-balance" title="Big Slitting tolerance" subtitle={toleranceText} />
          <AdminRow icon="tag-outline" title="Release version" subtitle={version} last />
        </AdminGroup>
        <AdminGroup title="Account">
          <View style={styles.account}>
            <Text style={styles.muted}>Signed in as</Text>
            <Text style={styles.name}>{signedInAs}</Text>
            {access.roles.length > 0 ? <Text style={styles.muted}>{access.roles.join(' · ')}</Text> : null}
            <Button icon="logout" mode="outlined" onPress={signOut} loading={isSigningOut} disabled={isSigningOut} style={styles.signOut}>Sign out</Button>
          </View>
        </AdminGroup>
      </ScrollView>
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={3000}>{toast ?? ''}</Snackbar>
      </Portal>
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
