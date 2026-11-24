import { useMemo, useState } from 'react';
import Constants from 'expo-constants';
import { Alert, StyleSheet, View } from 'react-native';
import { Button, Card, Divider, List, Text } from 'react-native-paper';
import { useAuth } from '@/src/features/auth/auth-provider';
import { useSlittingTolerance } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { formatPctMilli, pctToMilli } from '@/src/features/slitting/slitting-math';
import { supabase } from '@/src/lib/supabase';

export default function SettingsScreen() {
  const { session } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const slitting = useMemo(() => new SlittingRepository(), []);
  const tolerance = useSlittingTolerance(slitting);
  // FR-SLT-026 / DEC-033: read-only until roles exist; it changes only through a reviewed database migration.
  const toleranceText = tolerance.isLoading ? 'Loading…'
    : tolerance.isError || tolerance.data === undefined ? "Couldn't load. Check your connection."
    : `${formatPctMilli(pctToMilli(tolerance.data))}% of the parent weight · read-only`;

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
    <View style={styles.content}>
      <View style={styles.intro}>
        <Text variant="headlineMedium" style={styles.title}>Settings</Text>
        <Text variant="bodyMedium" style={styles.subtitle}>Application preferences and account access.</Text>
      </View>
      <Card mode="outlined" style={styles.card}>
        <List.Item title="Appearance" description="Material Design 3 · Light theme" left={(props) => <List.Icon {...props} icon="palette-outline" />} />
        <Divider />
        <List.Item title="Application" description="FactoryApp · Android preview" left={(props) => <List.Icon {...props} icon="factory" />} />
        <Divider />
        <List.Item title="Big Slitting tolerance" description={toleranceText} left={(props) => <List.Icon {...props} icon="scale-balance" />} />
        <Divider />
        <List.Item title="Release version" description={String(Constants.expoConfig?.version ?? 'Unknown') + ' · Build ' + String(Constants.expoConfig?.android?.versionCode ?? 'Unknown')} left={(props) => <List.Icon {...props} icon="tag-outline" />} />
      </Card>
      <Card mode="outlined" style={styles.card}>
        <Card.Content style={styles.account}>
          <Text variant="titleMedium" style={styles.title}>Account</Text>
          <Text variant="bodyMedium" style={styles.email}>{session?.user.email ?? 'Email unavailable'}</Text>
          <Button icon="logout" mode="outlined" onPress={signOut} loading={isSigningOut} disabled={isSigningOut} style={styles.signOut}>Sign out</Button>
        </Card.Content>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', flex: 1, gap: 20, padding: 16 },
  intro: { gap: 5, paddingTop: 4 }, title: { color: '#17252D', fontWeight: '700' },
  subtitle: { color: '#52616B', lineHeight: 20 }, card: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' },
  account: { gap: 10 }, email: { color: '#52616B' }, signOut: { alignSelf: 'flex-start', marginTop: 8 },
});
