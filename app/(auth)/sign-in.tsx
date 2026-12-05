import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { signInEmail, signInError } from '@/src/features/access/users-logic';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';
import { supabase } from '@/src/lib/supabase';

/**
 * Sign in (FR-USR-010): username and password. A username maps to the internal sign-in email; text with "@" is used
 * as an email, so accounts made before users existed keep working. One message for a wrong username or password.
 * Branding (BRD-001, FR-BRD-004): the stacked Forest Steel logo in place of the title; "username" as the placeholder.
 * Language (LNG-001, FR-LNG-005): the last user's language on this phone; a new install shows English.
 */
export default function SignInScreen() {
  const { t } = useText();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setIsSubmitting(true);
    setError(null);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: signInEmail(username), password });
      if (authError) setError(signInError(authError, t));
    } catch {
      setError(signInError(null, t));
    } finally {
      setIsSubmitting(false);
    }
  }

  const canSubmit = !isSubmitting && username.trim().length > 0 && password.length > 0;

  return (
    <SafeAreaView style={s.page}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.content}>
          <Image source={require('@/assets/images/logo-stacked.png')} style={s.logo} accessibilityRole="image" accessibilityLabel="Forest Steel" />
          <Text style={s.subtitle}>{t('signIn.subtitle')}</Text>
          {error ? <HelperText type="error" visible style={s.error}>{error}</HelperText> : null}
          <TextInput mode="outlined" label={t('signIn.username')} placeholder={t('signIn.usernamePlaceholder')} value={username} autoCapitalize="none" autoCorrect={false}
            autoComplete="username" textContentType="username" error={Boolean(error)}
            onChangeText={(text) => { setUsername(text); setError(null); }} />
          <TextInput mode="outlined" label={t('signIn.password')} value={password} secureTextEntry={!showPassword} autoCapitalize="none"
            autoComplete="current-password" textContentType="password" error={Boolean(error)}
            right={<TextInput.Icon icon={showPassword ? 'eye-off' : 'eye'} onPress={() => setShowPassword((on) => !on)}
              accessibilityLabel={showPassword ? t('common.hidePassword') : t('common.showPassword')} />}
            onChangeText={(text) => { setPassword(text); setError(null); }} onSubmitEditing={() => { if (canSubmit) void signIn(); }} />
          <Button mode="contained" onPress={() => void signIn()} loading={isSubmitting} disabled={!canSubmit}
            style={s.button} contentStyle={s.buttonContent}>{t('signIn.submit')}</Button>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { backgroundColor: c.screen, flex: 1 },
  flex: { flex: 1, justifyContent: 'center' },
  content: { gap: 12, padding: 24, width: '100%' },
  // The stacked logo is 1.61:1 (150 × 93 dp).
  logo: { alignSelf: 'center', height: 93, marginBottom: 8, width: 150 },
  subtitle: { color: c.muted, fontSize: 15, marginBottom: 12 },
  error: { fontSize: 14, paddingHorizontal: 0 },
  button: { borderRadius: 13, marginTop: 8 },
  buttonContent: { minHeight: 52 },
});
