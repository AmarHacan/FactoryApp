import { useState } from 'react';
import { Alert, Button, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';

import { supabase } from '@/src/lib/supabase';

export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function signIn() {
    setIsSubmitting(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setIsSubmitting(false);

    if (error) {
      Alert.alert('Sign in failed', error.message);
    }
  }

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        <Text style={styles.title}>FactoryApp</Text>
        <Text style={styles.subtitle}>Sign in with your assigned account.</Text>
        <TextInput
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          onChangeText={setEmail}
          placeholder="Email"
          style={styles.input}
          value={email}
        />
        <TextInput
          autoComplete="current-password"
          onChangeText={setPassword}
          placeholder="Password"
          secureTextEntry
          style={styles.input}
          value={password}
        />
        <Button disabled={isSubmitting || !email || !password} onPress={signIn} title={isSubmitting ? 'Signing in…' : 'Sign in'} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, width: '100%' },
  input: { borderColor: '#9ca3af', borderRadius: 6, borderWidth: 1, padding: 12 },
  page: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 },
  subtitle: { color: '#4b5563', marginBottom: 16 },
  title: { fontSize: 32, fontWeight: '700' },
});
