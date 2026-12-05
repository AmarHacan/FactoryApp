import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Dialog, HelperText, Portal, SegmentedButtons, Snackbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hasView, keysToSave, roleSummary } from '@/src/features/access/access-logic';
import { AccessPicker } from '@/src/features/access/access-picker';
import type { AccessKey } from '@/src/features/access/catalog';
import { RequireAdmin } from '@/src/features/access/guards';
import { useAccess, useCreateUser, useResetPassword, useRoles, useSaveUser, useSetUserActive, useUsers } from '@/src/features/access/hooks';
import { accessColors as c, ConfirmDialog, SaveFooter } from '@/src/features/access/ui';
import { useAuth } from '@/src/features/auth/auth-provider';
import {
  addedLine, fullName, lockedFromRoles, nameError, passwordError, pickRoles, userErrorPlace, usernameError, type UserField,
} from '@/src/features/access/users-logic';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useText } from '@/src/i18n/language';
import type { Language } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Settings → Users → Add user / a user (FR-USR-003–009): one screen for add and edit. Roles' ticks show locked and
 * grey; any other tick is extra access for this person. Admin only; the database and admin-users check everything again.
 */
export default function UserEditRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAdmin><UserEditScreen key={formKey} /></RequireAdmin>;
}


function UserEditScreen() {
  const router = useRouter();
  const back = () => router.navigate('/users');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session } = useAuth();
  const users = useUsers();
  const roles = useRoles();
  const create = useCreateUser();
  const save = useSaveUser();
  const reset = useResetPassword();
  const setActive = useSetUserActive();
  const { t } = useText();
  // LNG-001: the Language section shows once PROP-024 is applied (my_access then returns a language).
  const languageReady = useAccess().access.language !== null;

  const editing = Boolean(id);
  const user = id ? users.data?.find((item) => item.id === id) : undefined;
  const allRoles = useMemo(() => roles.data ?? [], [roles.data]);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [extra, setExtra] = useState<Set<AccessKey>>(new Set());
  /** LNG-001 (FR-LNG-001): English by default; the saved choice in edit mode. */
  const [language, setLanguage] = useState<Language>('en');
  /** The user whose saved values are in the fields (null in add mode). */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: UserField; message: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [picker, setPicker] = useState<Set<string> | null>(null);
  const [adminAsk, setAdminAsk] = useState<string[] | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [activeError, setActiveError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || loadedFor === user.id) return;
    setFirstName(user.firstName);
    setLastName(user.lastName);
    setUsername(user.username);
    setRoleIds(user.roleIds);
    setExtra(new Set(user.extraKeys as AccessKey[]));
    setLanguage(user.language ?? 'en');
    setLoadedFor(user.id);
  }, [user, loadedFor]);

  const locked = useMemo(() => lockedFromRoles(roleIds, allRoles), [roleIds, allRoles]);
  const picked = allRoles.filter((role) => roleIds.includes(role.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const isAdminUser = picked.some((role) => role.isAdmin);
  const takenUsernames = (users.data ?? []).map((item) => item.username);
  const ready = roles.data !== undefined && (!editing || loadedFor === id);
  const busy = create.isPending || save.isPending;

  const clearServer = (place: UserField) => { if (serverError?.place === place) setServerError(null); };
  const server = (place: UserField) => (serverError?.place === place ? serverError.message : null);
  const accessMissing = !hasView([...extra, ...locked.map((item) => item.key)]);
  const errors: Record<Exclude<UserField, 'form'>, string | null> = {
    first: (tried ? nameError(firstName, 'first') : null) ?? server('first'),
    last: (tried ? nameError(lastName, 'last') : null) ?? server('last'),
    username: (tried && !editing ? usernameError(username, takenUsernames) : null) ?? server('username'),
    password: (tried && !editing ? passwordError(password) : null) ?? server('password'),
    access: (tried && accessMissing ? 'Give a role or tick at least one view.' : null) ?? server('access'),
  };

  const onFailed = (error: unknown) => {
    const message = errorText(error);
    setServerError(message ? { place: userErrorPlace(message, firstName), message } : { place: 'form', message: SAVE_CONNECTION_ERROR });
  };

  const onSave = () => {
    setTried(true);
    setServerError(null);
    const invalid = nameError(firstName, 'first') || nameError(lastName, 'last') || accessMissing
      || (!editing && (usernameError(username, takenUsernames) || passwordError(password)));
    if (invalid || busy || !ready) return;
    const input = {
      firstName: firstName.trim(), lastName: lastName.trim(), roleIds, extraKeys: keysToSave(extra, locked),
      // Sent only while the section shows, and never for yourself (FR-LNG-001): otherwise the saved one stays.
      ...(languageReady && !(editing && id === session?.user.id) ? { language } : {}),
    };
    if (editing && id) {
      save.mutate({ userId: id, input }, { onSuccess: () => setToast('Saved.'), onError: onFailed });
      return;
    }
    const name = username.trim();
    create.mutate({ ...input, username: name, password }, {
      onSuccess: (newId) => {
        // FR-USR-004: the same screen stays open in edit mode, with what was typed.
        setLoadedFor(newId);
        setPassword('');
        setTried(false);
        router.setParams({ id: newId });
        setToast(`${fullName(input)} added. Username: ${name}`);
      },
      onError: onFailed,
    });
  };

  const applyRoles = (add: string[]) => {
    const next = pickRoles(roleIds, add, allRoles);
    setRoleIds(next.roleIds);
    if (next.clearsExtra) setExtra(new Set());
    clearServer('access');
  };

  const onPickDone = () => {
    const add = [...(picker ?? [])];
    setPicker(null);
    if (add.length === 0) return;
    const adminId = allRoles.find((role) => role.isAdmin)?.id;
    const othersToRemove = roleIds.some((roleId) => roleId !== adminId) || add.some((roleId) => roleId !== adminId) || extra.size > 0;
    if (adminId && add.includes(adminId) && othersToRemove) { setAdminAsk(add); return; }
    applyRoles(add);
  };

  const onReset = () => {
    const problem = passwordError(newPassword);
    if (problem) { setResetError(problem); return; }
    if (!id) return;
    setResetError(null);
    reset.mutate({ userId: id, password: newPassword }, {
      onSuccess: () => { setResetOpen(false); setNewPassword(''); setToast(`Password changed. Give it to ${firstName.trim()}.`); },
      onError: (error) => setResetError(errorText(error) || SAVE_CONNECTION_ERROR),
    });
  };

  const changeActive = (active: boolean) => {
    if (!id) return;
    setActiveError(null);
    setActive.mutate({ userId: id, active }, {
      onSuccess: () => { setDisableOpen(false); setToast(active ? `${fullName({ firstName, lastName })} can sign in again.` : `${fullName({ firstName, lastName })} is disabled.`); },
      onError: (error) => setActiveError(errorText(error) || SAVE_CONNECTION_ERROR),
    });
  };

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={editing ? (user ? fullName(user) : 'User') : 'Add user'} titleStyle={f.title} />
    </Appbar.Header>
  );

  // Right after Create the list may not have the new user yet: keep the form (loadedFor) rather than "no longer exists".
  if ((editing && !user && loadedFor !== id) || users.isError || roles.isError) {
    const failed = users.isError || roles.isError;
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}>
          {failed ? (
            <>
              <Text style={s.info}>Couldn&apos;t load the user. Check your connection.</Text>
              <Button mode="outlined" onPress={() => { void users.refetch(); void roles.refetch(); }} style={s.start}>Retry</Button>
            </>
          ) : users.data ? <Text style={s.info}>This user no longer exists.</Text> : <Text style={s.info}>Loading user…</Text>}
        </View>
      </View>
    );
  }

  const creator = user?.createdBy ? users.data?.find((item) => item.id === user.createdBy) : undefined;
  const isMe = Boolean(user && user.id === session?.user.id);
  const choosable = allRoles.filter((role) => !roleIds.includes(role.id))
    .sort((a, b) => Number(b.isAdmin) - Number(a.isAdmin) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  return (
    <View style={f.screen}>
      {header}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Field label="First name" value={firstName} maxLength={40} error={errors.first} disabled={!ready}
            onChange={(text) => { setFirstName(text); clearServer('first'); }} />
          <Field label="Last name" value={lastName} maxLength={40} error={errors.last} disabled={!ready}
            onChange={(text) => { setLastName(text); clearServer('last'); }} />
          <Field label="Username" value={username} maxLength={20} error={errors.username} disabled={!ready || editing}
            hint={editing ? 'Used to sign in. Can’t be changed.' : 'Used to sign in. Can’t be changed later.'} autoCapitalize="none"
            onChange={(text) => { setUsername(text.toLowerCase()); clearServer('username'); }} />
          {editing ? (
            <Button mode="outlined" icon="lock-reset" disabled={!ready} style={s.start}
              onPress={() => { setNewPassword(''); setResetError(null); setResetOpen(true); }}>Reset password</Button>
          ) : (
            <View>
              <TextInput mode="outlined" label="Password" value={password} secureTextEntry={!showPassword} autoCapitalize="none"
                autoComplete="new-password" disabled={!ready} error={Boolean(errors.password)}
                right={<TextInput.Icon icon={showPassword ? 'eye-off' : 'eye'} onPress={() => setShowPassword((on) => !on)}
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'} />}
                onChangeText={(text) => { setPassword(text); clearServer('password'); }} />
              <HelperText type={errors.password ? 'error' : 'info'} visible>{errors.password ?? 'At least 8 characters.'}</HelperText>
            </View>
          )}

          {languageReady ? (
            <View style={s.section}>
              <Text style={s.sectionTitle}>{t('users.language.title')}</Text>
              <SegmentedButtons value={language} onValueChange={(value) => setLanguage(value as Language)}
                buttons={[{ value: 'en', label: t('language.en'), disabled: !ready || isMe },
                  { value: 'zh', label: t('language.zh'), disabled: !ready || isMe }]} />
              <Text style={s.info}>{t('users.language.hint')}</Text>
            </View>
          ) : null}

          <View style={s.section}>
            <Text style={s.sectionTitle}>Roles</Text>
            <View style={s.chips}>
              {picked.map((role) => (
                <Chip key={role.id} onClose={() => { setRoleIds(roleIds.filter((roleId) => roleId !== role.id)); clearServer('access'); }}
                  closeIconAccessibilityLabel={`Remove ${role.name}`} style={s.chip}>{role.name}</Chip>
              ))}
              <Button mode="text" icon="plus" disabled={!ready || choosable.length === 0} onPress={() => setPicker(new Set())}>Add role</Button>
            </View>
          </View>

          <View style={s.section}>
            <Text style={s.sectionTitle}>Access</Text>
            <Text style={s.info}>
              {isAdminUser ? 'Admin can do everything.' : 'Grey ticks come from a role. Tick anything else as extra access for this person.'}
            </Text>
            {errors.access ? <HelperText type="error" visible style={s.noPad}>{errors.access}</HelperText> : null}
            <AccessPicker value={extra} locked={locked} disabled={!ready || isAdminUser}
              onChange={(next) => { setExtra(next); clearServer('access'); }} />
          </View>

          {editing && user ? (
            <View style={s.section}>
              {user.isActive ? (
                <Button mode="outlined" icon="account-off-outline" textColor={c.err} style={s.start} disabled={isMe}
                  onPress={() => { setActiveError(null); setDisableOpen(true); }}>Disable user</Button>
              ) : (
                <Button mode="outlined" icon="account-check-outline" style={s.start} loading={setActive.isPending}
                  disabled={setActive.isPending} onPress={() => changeActive(true)}>Enable user</Button>
              )}
              {isMe ? <Text style={s.info}>You can&apos;t disable yourself.</Text> : null}
              {!user.isActive && activeError ? <HelperText type="error" visible style={s.noPad}>{activeError}</HelperText> : null}
              <Text style={s.info}>{addedLine(user.createdAt, creator ? fullName(creator) : null)}</Text>
            </View>
          ) : null}
        </ScrollView>
        <SaveFooter label={editing ? 'Save' : 'Create user'} busy={busy} onPress={onSave} error={server('form')} />
      </KeyboardAvoidingView>

      <Portal>
        <Dialog visible={picker !== null} onDismiss={() => setPicker(null)}>
          <Dialog.Title>Add role</Dialog.Title>
          <Dialog.ScrollArea style={s.pickArea}>
            <ScrollView>
              {choosable.map((role) => {
                const on = picker?.has(role.id) ?? false;
                return (
                  <Pressable key={role.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                    onPress={() => setPicker((current) => {
                      const next = new Set(current ?? []);
                      if (next.has(role.id)) next.delete(role.id); else next.add(role.id);
                      return next;
                    })}
                    style={({ pressed }) => [s.pickRow, pressed ? s.pressed : null]}>
                    <MaterialCommunityIcons size={22} name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} color={on ? c.ok : c.outline} />
                    <View style={s.pickMain}>
                      <Text style={s.pickName}>{role.name}</Text>
                      <Text style={s.pickSummary} numberOfLines={2}>{roleSummary(role.keys, role.isAdmin)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setPicker(null)}>Cancel</Button>
            <Button onPress={onPickDone} disabled={(picker?.size ?? 0) === 0}>Add</Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={resetOpen} onDismiss={reset.isPending ? undefined : () => setResetOpen(false)}>
          <Dialog.Title>New password for {firstName.trim()}</Dialog.Title>
          <Dialog.Content>
            <TextInput mode="outlined" label="New password" value={newPassword} secureTextEntry autoCapitalize="none"
              autoComplete="new-password" error={Boolean(resetError)} onChangeText={(text) => { setNewPassword(text); setResetError(null); }} />
            <HelperText type={resetError ? 'error' : 'info'} visible>
              {resetError ?? 'At least 8 characters. They are signed out on every phone.'}
            </HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setResetOpen(false)} disabled={reset.isPending}>Cancel</Button>
            <Button onPress={onReset} loading={reset.isPending} disabled={reset.isPending}>Set password</Button>
          </Dialog.Actions>
        </Dialog>

        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>

      <ConfirmDialog visible={adminAsk !== null} title="Make this person an admin?"
        body="Admin can do everything. Other roles and extra access are removed." action="Make admin"
        onCancel={() => setAdminAsk(null)} onConfirm={() => { if (adminAsk) applyRoles(adminAsk); setAdminAsk(null); }} />
      <ConfirmDialog visible={disableOpen} title={`Disable ${fullName({ firstName, lastName })}?`}
        body="They are signed out and can't sign in. Everything they saved stays, with their name. You can enable them again later."
        action="Disable" busy={setActive.isPending} error={activeError} onCancel={() => setDisableOpen(false)}
        onConfirm={() => changeActive(false)} />
    </View>
  );
}

function Field({ label, value, onChange, error, hint, maxLength, disabled, autoCapitalize }: {
  label: string; value: string; onChange: (text: string) => void; error: string | null; hint?: string; maxLength: number;
  disabled?: boolean; autoCapitalize?: 'none' | 'words';
}) {
  return (
    <View>
      <TextInput mode="outlined" label={label} value={value} maxLength={maxLength} disabled={disabled} error={Boolean(error)}
        autoCapitalize={autoCapitalize ?? 'words'} autoCorrect={false} onChangeText={onChange} />
      {error || hint ? <HelperText type={error ? 'error' : 'info'} visible>{error ?? hint}</HelperText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  section: { gap: 8 },
  sectionTitle: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  noPad: { paddingHorizontal: 4 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  chips: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: c.tonal },
  pickArea: { maxHeight: 380, paddingHorizontal: 0 },
  pickRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 20, paddingVertical: 8 },
  pressed: { backgroundColor: c.newBg },
  pickMain: { flex: 1, gap: 2 },
  pickName: { color: c.fg, fontSize: 15, fontWeight: '600' },
  pickSummary: { color: c.muted, fontSize: 13 },
});
