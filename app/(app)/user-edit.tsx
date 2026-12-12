import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Chip, Dialog, HelperText, Portal, SegmentedButtons, Snackbar, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hasView, keysToSave, roleSummary } from '@/src/features/access/access-logic';
import { AccessPicker } from '@/src/features/access/access-picker';
import type { AccessKey } from '@/src/features/access/catalog';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useAddedBy, useCreateUser, useDeleteUser, useResetPassword, useRoles, useSaveUser, useSetUserActive, useUsers } from '@/src/features/access/hooks';
import { accessColors as c, ConfirmDialog, ReasonConfirmDialog, SaveFooter } from '@/src/features/access/ui';
import { useAuth } from '@/src/features/auth/auth-provider';
import {
  addedLine, canDeleteUser, fullName, lockedFromRoles, nameError, passwordError, pickRoles, userErrorPlace, usernameError, type UserField,
} from '@/src/features/access/users-logic';
import { ActivityCard } from '@/src/features/presence/ui';
import { useViewAsControls } from '@/src/features/view-as/hooks';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useText } from '@/src/i18n/language';
import type { Language } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/**
 * Settings → Users → Add user / a user (FR-USR-003–009): one screen for add and edit. Roles' ticks show locked and
 * grey; any other tick is extra access for this person. Changing is Admin only; anyone with Users list opens a user
 * read-only, with no Save, Disable, Enable or Reset password, and can't add one (FR-ACC-009). The red bin at the top
 * deletes the user with a reason (USR-009, FR-USR-020-023). The database and admin-users check everything again.
 */
export default function UserEditRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAccess process="users"><UserEditScreen key={formKey} /></RequireAccess>;
}


function UserEditScreen() {
  const router = useRouter();
  const back = () => router.navigate('/users');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { id, notice } = useLocalSearchParams<{ id?: string; notice?: string }>();
  const { session } = useAuth();
  const users = useUsers();
  const roles = useRoles();
  const create = useCreateUser();
  const save = useSaveUser();
  const reset = useResetPassword();
  const setActive = useSetUserActive();
  const remove = useDeleteUser();
  const { t, language: appLanguage } = useText();
  const { access: me } = useAccess();
  // LNG-001: the Language section shows once PROP-024 is applied (my_access then returns a language).
  const languageReady = me.language !== null;
  const readOnly = !me.isAdmin;

  const editing = Boolean(id);
  const user = id ? users.data?.find((item) => item.id === id) : undefined;
  const addedBy = useAddedBy(user?.createdBy && !users.data?.some((item) => item.id === user.createdBy) ? user.id : null);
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
  const [deleteOpen, setDeleteOpen] = useState(false);
  // USR-011 (FR-USR-029): View as {name}, and the toast when Exit brings the Admin back here.
  const viewAs = useViewAsControls();
  const [viewOpen, setViewOpen] = useState(false);
  const [viewBusy, setViewBusy] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    setToast(notice);
    router.setParams({ notice: undefined });
  }, [notice, router]);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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
    first: (tried ? nameError(firstName, 'first', t) : null) ?? server('first'),
    last: (tried ? nameError(lastName, 'last', t) : null) ?? server('last'),
    username: (tried && !editing ? usernameError(username, takenUsernames, t) : null) ?? server('username'),
    password: (tried && !editing ? passwordError(password, t) : null) ?? server('password'),
    access: (tried && accessMissing ? t('users.error.access') : null) ?? server('access'),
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
      // Sent only while the section shows; otherwise the saved one stays. An admin can set their own (owner 5 Dec).
      ...(languageReady ? { language } : {}),
    };
    if (editing && id) {
      save.mutate({ userId: id, input }, { onSuccess: () => setToast(t('roles.saved')), onError: onFailed });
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
        setToast(t('users.addedToast', { name: fullName(input), username: name }));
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
    const problem = passwordError(newPassword, t);
    if (problem) { setResetError(problem); return; }
    if (!id) return;
    setResetError(null);
    reset.mutate({ userId: id, password: newPassword }, {
      onSuccess: () => { setResetOpen(false); setNewPassword(''); setToast(t('users.passwordChanged', { name: firstName.trim() })); },
      onError: (error) => setResetError(errorText(error) || SAVE_CONNECTION_ERROR),
    });
  };

  const changeActive = (active: boolean) => {
    if (!id) return;
    setActiveError(null);
    setActive.mutate({ userId: id, active }, {
      onSuccess: () => { setDisableOpen(false); setToast(t(active ? 'users.enabledToast' : 'users.disabledToast', { name: fullName({ firstName, lastName }) })); },
      onError: (error) => setActiveError(errorText(error) || SAVE_CONNECTION_ERROR),
    });
  };

  // USR-009 (FR-USR-020-023): soft delete with a reason; back on Users with "{name} deleted."
  const onDelete = (reason: string) => {
    if (!user) return;
    setDeleteError(null);
    remove.mutate({ userId: user.id, reason }, {
      onSuccess: () => { setDeleteOpen(false); router.navigate({ pathname: '/users', params: { notice: t('users.deletedToast', { name: fullName(user) }) } }); },
      onError: (error) => setDeleteError(errorText(error) || SAVE_CONNECTION_ERROR),
    });
  };
  // The red bin at the top (FR-USR-020): Admin only, not on yourself, the last active Admin, or in add mode.
  const showDelete = Boolean(editing && user && !readOnly && canDeleteUser(user, session?.user.id, users.data ?? [], allRoles));
  // FR-USR-029 (V1): Admin only, an active user who is not you.
  const showViewAs = Boolean(editing && user && me.isAdmin && user.isActive && user.id !== session?.user.id);
  const onViewAs = () => {
    if (!user) return;
    setViewBusy(true);
    setViewError(null);
    viewAs.start(user.id)
      .then(() => setViewOpen(false))
      .catch((error: unknown) => setViewError(errorText(error) || SAVE_CONNECTION_ERROR))
      .finally(() => setViewBusy(false));
  };

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={editing ? (user ? fullName(user) : t('users.title.user')) : t('users.add')} titleStyle={f.title} />
      {showViewAs ? (
        <Appbar.Action icon="eye-outline" accessibilityLabel={t('viewAs.action')}
          onPress={() => { setViewError(null); setViewOpen(true); }} />
      ) : null}
      {showDelete ? (
        <Appbar.Action icon="delete-outline" color={c.err} accessibilityLabel={t('users.delete')}
          onPress={() => { setDeleteError(null); setDeleteOpen(true); }} />
      ) : null}
    </Appbar.Header>
  );

  // Add user without Admin (a deep link): nothing to show.
  if (readOnly && !editing) {
    return <View style={f.screen}>{header}<View style={s.content}><Text style={s.info}>{t('access.noScreen')}</Text></View></View>;
  }

  // Right after Create the list may not have the new user yet: keep the form (loadedFor) rather than "no longer exists".
  if ((editing && !user && loadedFor !== id) || users.isError || roles.isError) {
    const failed = users.isError || roles.isError;
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}>
          {failed ? (
            <>
              <Text style={s.info}>{t('users.loadOneFailed')}</Text>
              <Button mode="outlined" onPress={() => { void users.refetch(); void roles.refetch(); }} style={s.start}>{t('common.retry')}</Button>
            </>
          ) : users.data ? <Text style={s.info}>{t('users.gone')}</Text> : <Text style={s.info}>{t('users.loadingOne')}</Text>}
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
          {/* USR-010 (FR-USR-027, step 17): the Activity card, read only, Admin only. */}
          {editing && user && me.isAdmin ? <ActivityCard userId={user.id} /> : null}
          <Field label={t('users.label.first')} value={firstName} maxLength={40} error={errors.first} disabled={!ready || readOnly}
            onChange={(text) => { setFirstName(text); clearServer('first'); }} />
          <Field label={t('users.label.last')} value={lastName} maxLength={40} error={errors.last} disabled={!ready || readOnly}
            onChange={(text) => { setLastName(text); clearServer('last'); }} />
          <Field label={t('signIn.username')} value={username} maxLength={20} error={errors.username} disabled={!ready || editing}
            hint={editing ? t('users.hint.usernameFixed') : t('users.hint.username')} autoCapitalize="none"
            onChange={(text) => { setUsername(text.toLowerCase()); clearServer('username'); }} />
          {editing && readOnly ? null : editing ? (
            <Button mode="outlined" icon="lock-reset" disabled={!ready} style={s.start}
              onPress={() => { setNewPassword(''); setResetError(null); setResetOpen(true); }}>{t('users.resetPassword')}</Button>
          ) : (
            <View>
              <TextInput mode="outlined" label={t('signIn.password')} value={password} secureTextEntry={!showPassword} autoCapitalize="none"
                autoComplete="new-password" disabled={!ready} error={Boolean(errors.password)}
                right={<TextInput.Icon icon={showPassword ? 'eye-off' : 'eye'} onPress={() => setShowPassword((on) => !on)}
                  accessibilityLabel={showPassword ? t('common.hidePassword') : t('common.showPassword')} />}
                onChangeText={(text) => { setPassword(text); clearServer('password'); }} />
              <HelperText type={errors.password ? 'error' : 'info'} visible>{errors.password ?? t('users.hint.password')}</HelperText>
            </View>
          )}

          {languageReady ? (
            <View style={s.section}>
              <Text style={s.sectionTitle}>{t('users.language.title')}</Text>
              <SegmentedButtons value={language} onValueChange={(value) => setLanguage(value as Language)}
                buttons={[{ value: 'en', label: t('language.en'), disabled: !ready || readOnly },
                  { value: 'zh', label: t('language.zh'), disabled: !ready || readOnly }]} />
              {readOnly ? null : <Text style={s.info}>{t('users.language.hint')}</Text>}
            </View>
          ) : null}

          <View style={s.section}>
            <Text style={s.sectionTitle}>{t('settings.roles.title')}</Text>
            <View style={s.chips}>
              {picked.map((role) => (
                <Chip key={role.id} onClose={readOnly ? undefined : () => { setRoleIds(roleIds.filter((roleId) => roleId !== role.id)); clearServer('access'); }}
                  closeIconAccessibilityLabel={t('machines.op.remove', { name: role.name })} style={s.chip}>{role.name}</Chip>
              ))}
              {readOnly ? null : (
                <Button mode="text" icon="plus" disabled={!ready || choosable.length === 0} onPress={() => setPicker(new Set())}>{t('roles.add')}</Button>
              )}
            </View>
          </View>

          <View style={s.section}>
            <Text style={s.sectionTitle}>{t('roles.access')}</Text>
            <Text style={s.info}>
              {isAdminUser ? t('users.adminAll') : readOnly ? t('users.viewOnly') : t('users.accessHint')}
            </Text>
            {errors.access ? <HelperText type="error" visible style={s.noPad}>{errors.access}</HelperText> : null}
            <AccessPicker value={extra} locked={locked} disabled={!ready || isAdminUser || readOnly}
              onChange={(next) => { setExtra(next); clearServer('access'); }} />
          </View>

          {editing && user ? (
            <View style={s.section}>
              {readOnly ? null : user.isActive ? (
                <Button mode="outlined" icon="account-off-outline" textColor={c.err} style={s.start} disabled={isMe}
                  onPress={() => { setActiveError(null); setDisableOpen(true); }}>{t('users.disable')}</Button>
              ) : (
                <Button mode="outlined" icon="account-check-outline" style={s.start} loading={setActive.isPending}
                  disabled={setActive.isPending} onPress={() => changeActive(true)}>{t('users.enable')}</Button>
              )}
              {isMe && !readOnly ? <Text style={s.info}>{t('users.notYourself')}</Text> : null}
              {!user.isActive && activeError ? <HelperText type="error" visible style={s.noPad}>{activeError}</HelperText> : null}
              <Text style={s.info}>{addedLine(user.createdAt, creator ? fullName(creator) : addedBy.data ?? null, t, appLanguage)}</Text>
            </View>
          ) : null}
        </ScrollView>
        {readOnly ? null : <SaveFooter label={editing ? t('machines.action.save') : t('users.create')} busy={busy} onPress={onSave} error={server('form')} />}
      </KeyboardAvoidingView>

      <Portal>
        <Dialog visible={picker !== null} onDismiss={() => setPicker(null)}>
          <Dialog.Title>{t('roles.add')}</Dialog.Title>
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
                      <Text style={s.pickSummary} numberOfLines={2}>{roleSummary(role.keys, role.isAdmin, t)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setPicker(null)}>{t('common.cancel')}</Button>
            <Button onPress={onPickDone} disabled={(picker?.size ?? 0) === 0}>{t('users.pickAdd')}</Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={resetOpen} onDismiss={reset.isPending ? undefined : () => setResetOpen(false)}>
          <Dialog.Title>{t('users.reset.title', { name: firstName.trim() })}</Dialog.Title>
          <Dialog.Content>
            <TextInput mode="outlined" label={t('users.reset.label')} value={newPassword} secureTextEntry autoCapitalize="none"
              autoComplete="new-password" error={Boolean(resetError)} onChangeText={(text) => { setNewPassword(text); setResetError(null); }} />
            <HelperText type={resetError ? 'error' : 'info'} visible>
              {resetError ?? t('users.reset.hint')}
            </HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setResetOpen(false)} disabled={reset.isPending}>{t('common.cancel')}</Button>
            <Button onPress={onReset} loading={reset.isPending} disabled={reset.isPending}>{t('users.reset.action')}</Button>
          </Dialog.Actions>
        </Dialog>

        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={4000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>

      <ConfirmDialog visible={adminAsk !== null} title={t('users.admin.title')}
        body={t('users.admin.body')} action={t('users.admin.action')}
        onCancel={() => setAdminAsk(null)} onConfirm={() => { if (adminAsk) applyRoles(adminAsk); setAdminAsk(null); }} />
      <ConfirmDialog visible={disableOpen} title={t('users.disableTitle', { name: fullName({ firstName, lastName }) })}
        body={t('users.disableBody')}
        action={t('users.disableAction')} busy={setActive.isPending} error={activeError} onCancel={() => setDisableOpen(false)}
        onConfirm={() => changeActive(false)} />
      <ReasonConfirmDialog visible={deleteOpen} title={t('users.deleteTitle', { name: user ? fullName(user) : '' })}
        body={t('users.deleteBody', { username: user?.username ?? '' })} action={t('users.deleteAction')}
        busy={remove.isPending} error={deleteError} onCancel={() => setDeleteOpen(false)} onConfirm={onDelete} />
      <ConfirmDialog visible={viewOpen} title={t('viewAs.confirmTitle', { name: user ? fullName(user) : '' })}
        body={t('viewAs.confirmBody', { name: user?.firstName ?? '' })} action={t('viewAs.confirmAction', { name: user?.firstName ?? '' })}
        busy={viewBusy} error={viewError} onCancel={() => setViewOpen(false)} onConfirm={onViewAs} />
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
