import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hasView, keysToSave, roleNameError } from '@/src/features/access/access-logic';
import { AccessPicker } from '@/src/features/access/access-picker';
import type { AccessKey } from '@/src/features/access/catalog';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess, useDeleteRole, useRoles, useSaveRole } from '@/src/features/access/hooks';
import { accessColors as c, ConfirmDialog, SaveFooter } from '@/src/features/access/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { countText, type Translate } from '@/src/i18n/text';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';

/** Settings → Roles → Add role / a role (FR-ACC-002, FR-ACC-003). Changing is Admin only; anyone
 * with Roles list opens a role read-only, with no Save or Delete, and can't add one (FR-ACC-009). The Admin role itself
 * can't be opened. */
export default function RoleEditRoute() {
  // A fresh form each time the screen opens (it stays mounted between visits).
  const formKey = useFreshFormKey();
  return <RequireAccess process="roles"><RoleEditScreen key={formKey} /></RequireAccess>;
}

const NAME_ERRORS = ['Enter a role name.', 'Use at most 30 characters.'];
const has = (message: string, part: string) => message.includes(part);

/** Where a database refusal shows: under the name, under the ticks, or above Save. */
function placeError(message: string): 'name' | 'access' | 'form' {
  if (NAME_ERRORS.includes(message) || has(message, 'is already a role')) return 'name';
  if (has(message, 'Tick at least one view') || has(message, 'needs the') || has(message, 'Unknown access')) return 'access';
  return 'form';
}

const userHave = (n: number, t: Translate) => countText(t, 'roles.have', n);

function RoleEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useText();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const roles = useRoles();
  const save = useSaveRole();
  const remove = useDeleteRole();
  const readOnly = !useAccess().access.isAdmin;

  const role = id ? roles.data?.find((item) => item.id === id && !item.isAdmin) : undefined;
  const editing = Boolean(id);
  const others = useMemo(() => (roles.data ?? []).filter((item) => item.id !== id).map((item) => item.name), [roles.data, id]);

  const [name, setName] = useState('');
  const [keys, setKeys] = useState<Set<AccessKey>>(new Set());
  const [loaded, setLoaded] = useState(!editing);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ place: 'name' | 'access' | 'form'; message: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (loaded || !role) return;
    setName(role.name);
    setKeys(new Set(role.keys as AccessKey[]));
    setLoaded(true);
  }, [loaded, role]);

  const back = (notice?: string) => router.navigate(notice ? { pathname: '/roles', params: { notice } } : '/roles');
  useBackTo(back);

  const nameError = (tried ? roleNameError(name, others, t) : null) ?? (serverError?.place === 'name' ? serverError.message : null);
  const accessError = (tried && !hasView(keys) ? t('roles.error.tickView') : null) ?? (serverError?.place === 'access' ? serverError.message : null);

  const onSave = () => {
    setTried(true);
    setServerError(null);
    if (roleNameError(name, others) || !hasView(keys) || save.isPending) return;
    save.mutate({ id: id ?? null, name: name.trim(), keys: keysToSave(keys) }, {
      onSuccess: () => back(editing && role ? `${t('roles.saved')} ${userHave(role.userCount, t)}` : t('roles.saved')),
      onError: (error) => {
        const message = error instanceof Error ? error.message : String((error as { message?: string }).message ?? error);
        const place = placeError(message);
        setServerError({ place, message: place === 'form' && !message ? t('roles.saveOffline') : message });
      },
    });
  };

  const onDelete = () => {
    if (!role) return;
    setDeleteError(null);
    remove.mutate(role.id, {
      onSuccess: () => { setConfirm(false); back(t('roles.deleted', { name: role.name })); },
      onError: (error) => setDeleteError(error instanceof Error ? error.message : t('roles.deleteFailed')),
    });
  };

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={() => back()} />
      <Appbar.Content title={editing ? (role?.name ?? t('roles.title.role')) : t('roles.add')} titleStyle={f.title} />
    </Appbar.Header>
  );

  // Add role without Admin (a deep link): nothing to show.
  if (readOnly && !editing) {
    return <View style={f.screen}>{header}<View style={s.content}><Text style={s.info}>{t('access.noScreen')}</Text></View></View>;
  }

  if (editing && !role) {
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}>
          {roles.isLoading ? <Text style={s.info}>{t('roles.loadingOne')}</Text> : null}
          {roles.isError ? (
            <>
              <Text style={s.info}>{t('roles.loadOneFailed')}</Text>
              <Button mode="outlined" onPress={() => void roles.refetch()} style={s.start}>{t('common.retry')}</Button>
            </>
          ) : null}
          {roles.data ? <Text style={s.info}>{t('roles.gone')}</Text> : null}
        </View>
      </View>
    );
  }

  const inUse = (role?.userCount ?? 0) > 0;

  return (
    <View style={f.screen}>
      {header}
      <KeyboardAvoidingView style={f.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View>
            <TextInput mode="outlined" label={t('roles.label.name')} value={name} maxLength={30} disabled={!loaded || readOnly}
              onChangeText={(text) => { setName(text); if (serverError?.place === 'name') setServerError(null); }}
              error={Boolean(nameError)} />
            <HelperText type={nameError ? 'error' : 'info'} visible>
              {nameError ?? (readOnly ? t('roles.viewOnly') : t('roles.hint.name'))}
            </HelperText>
          </View>
          {role ? <Text style={s.info}>{userHave(role.userCount, t)}</Text> : null}
          <View style={s.section}>
            <Text style={s.sectionTitle}>{t('roles.access')}</Text>
            {readOnly ? null : <Text style={s.info}>{t('roles.accessHint')}</Text>}
            {accessError ? <HelperText type="error" visible style={s.noPad}>{accessError}</HelperText> : null}
            <AccessPicker value={keys} disabled={!loaded || readOnly}
              onChange={(next) => { setKeys(next); if (serverError?.place === 'access') setServerError(null); }} />
          </View>
          {role && !readOnly ? (
            <View style={s.section}>
              <Button mode="outlined" icon="delete-outline" textColor={c.err} disabled={inUse}
                onPress={() => { setDeleteError(null); setConfirm(true); }} style={s.start}>{t('roles.delete')}</Button>
              {inUse ? <Text style={s.info}>{userHave(role.userCount, t)} {t('roles.changeFirst')}</Text> : null}
            </View>
          ) : null}
        </ScrollView>
        {readOnly ? null : (
          <SaveFooter label={t('roles.save')} busy={save.isPending} onPress={onSave}
            error={serverError?.place === 'form' ? serverError.message : null} />
        )}
      </KeyboardAvoidingView>
      <ConfirmDialog visible={confirm} title={t('roles.deleteTitle', { name: role?.name ?? '' })} body={t('roles.deleteBody')}
        action={t('delete.action')} busy={remove.isPending} error={deleteError} onCancel={() => setConfirm(false)} onConfirm={onDelete} />
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 14, padding: 14, paddingBottom: 32 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  section: { gap: 8 },
  sectionTitle: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  noPad: { paddingHorizontal: 4 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
});
