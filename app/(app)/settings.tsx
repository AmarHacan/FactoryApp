import { Alert, Button, SafeAreaView, StyleSheet, Text } from 'react-native';

import { supabase } from '@/src/lib/supabase';

export default function SettingsScreen() {
  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      Alert.alert('Sign out failed', error.message);
    }
  }

  return (
    <SafeAreaView style={styles.page}>
      <Text style={styles.title}>Settings</Text>
      <Button onPress={signOut} title="Sign out" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 16, padding: 24 },
  title: { fontSize: 28, fontWeight: '700' },
});
