import { asLanguage, type Language } from '@/src/i18n/text';
import { withOptionalColumns } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { isMissingFunction, LEGACY_ACCESS, toAccess, type Access, type MyAccessRow } from './access-logic';
import type { UserRow } from './users-logic';

export interface Role {
  id: string;
  name: string;
  isAdmin: boolean;
  keys: string[];
  userCount: number;
}

export interface RoleInput { id: string | null; name: string; keys: string[] }

export interface UserInput {
  firstName: string; lastName: string; roleIds: string[]; extraKeys: string[];
  /** LNG-001: sent only when known (PROP-024 applied); left out, the database keeps (edit) or uses English (create). */
  language?: Language;
}
export interface NewUserInput extends UserInput { username: string; password: string }

/**
 * Calls the admin-users Edge Function (auth accounts need the service-role key, which only the function has). Its
 * refusals come back as { error } with a non-2xx status; they are rethrown with that message.
 */
async function adminUsers<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin-users', { body });
  if (error) {
    let message = '';
    if (error instanceof FunctionsHttpError) {
      try { message = String(((await error.context.json()) as { error?: unknown }).error ?? ''); } catch { message = ''; }
    }
    throw new Error(message || 'Couldn’t reach the server. Check your connection and try again.');
  }
  return data as T;
}

/** Data access for users, roles and access (PROP-015). Writes go only through the admin functions. */
export class RolesRepository {
  async myAccess(): Promise<Access> {
    const { data, error } = await supabase.rpc('my_access').maybeSingle<MyAccessRow>();
    // The app ships before PROP-015 is applied: without my_access() everyone keeps full work access.
    if (isMissingFunction(error)) return LEGACY_ACCESS;
    if (error) throw error;
    return toAccess(data ?? null);
  }

  async listRoles(): Promise<Role[]> {
    const { data, error } = await supabase.from('app_roles')
      .select('id, name, is_admin, app_role_access(access_key), app_user_roles(count)');
    if (error) throw error;
    type Row = { id: string; name: string; is_admin: boolean; app_role_access: { access_key: string }[] | null; app_user_roles: { count: number }[] | null };
    // FR-ACC-001: Admin first, then A–Z.
    return ((data ?? []) as Row[]).map((row) => ({
      id: String(row.id), name: String(row.name), isAdmin: Boolean(row.is_admin),
      keys: (row.app_role_access ?? []).map((item) => String(item.access_key)),
      userCount: Number(row.app_user_roles?.[0]?.count ?? 0),
    })).sort((a, b) => Number(b.isAdmin) - Number(a.isAdmin) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async saveRole(input: RoleInput): Promise<string> {
    const { data, error } = await supabase.rpc('save_app_role', { p_role_id: input.id, p_name: input.name, p_access_keys: input.keys });
    if (error) throw error;
    return String(data);
  }

  /** FR-USR-002: every user with their roles and extra access (admins only, by RLS). */
  async listUsers(): Promise<UserRow[]> {
    // The language column (PROP-024) is asked for, and left out again until it is applied.
    const { data, error } = await withOptionalColumns((language) => supabase.from('app_users')
      .select(`user_id, first_name, last_name, username, is_active, created_at, created_by${language}, app_user_roles(role_id), app_user_access(access_key)`),
    ', language');
    if (error) throw error;
    type Row = { user_id: string; first_name: string; last_name: string; username: string; is_active: boolean; created_at: string;
      created_by: string | null; language?: string | null; app_user_roles: { role_id: string }[] | null; app_user_access: { access_key: string }[] | null };
    return ((data ?? []) as unknown as Row[]).map((row) => ({
      id: String(row.user_id), firstName: String(row.first_name), lastName: String(row.last_name), username: String(row.username),
      isActive: Boolean(row.is_active), createdAt: String(row.created_at), createdBy: row.created_by ? String(row.created_by) : null,
      language: asLanguage(row.language),
      roleIds: (row.app_user_roles ?? []).map((item) => String(item.role_id)),
      extraKeys: (row.app_user_access ?? []).map((item) => String(item.access_key)),
    }));
  }

  /** FR-USR-003: the login, the app user, roles and extra access together; nothing is kept if one fails. */
  async createUser(input: NewUserInput): Promise<string> {
    const data = await adminUsers<{ user_id: string }>({
      action: 'create', first_name: input.firstName, last_name: input.lastName, username: input.username,
      password: input.password, role_ids: input.roleIds, extra_keys: input.extraKeys,
      ...(input.language ? { language: input.language } : {}),
    });
    return String(data.user_id);
  }

  /** FR-USR-005: names, roles and extra access (the database refuses anything FR-USR-009 forbids). */
  async saveUser(userId: string, input: UserInput): Promise<void> {
    const { error } = await supabase.rpc('save_app_user', {
      p_user_id: userId, p_first_name: input.firstName, p_last_name: input.lastName,
      p_role_ids: input.roleIds, p_extra_keys: input.extraKeys,
      ...(input.language ? { p_language: input.language } : {}),
    });
    if (error) throw error;
  }

  /** FR-USR-007: signs the person out everywhere. */
  async resetPassword(userId: string, password: string): Promise<void> {
    await adminUsers({ action: 'reset_password', user_id: userId, password });
  }

  /** FR-USR-008: disable blocks sign-in and ends sessions; enable reverses it. */
  async setUserActive(userId: string, active: boolean): Promise<void> {
    await adminUsers({ action: 'set_active', user_id: userId, active });
  }

  /** USR-009 (FR-USR-021-023): soft delete with a reason; signs them out and blocks sign-in, as Disable does. */
  async deleteUser(userId: string, reason: string): Promise<void> {
    await adminUsers({ action: 'delete', user_id: userId, reason: reason.trim() });
  }

  /** "Added by" name (FR-USR-006), kept after the creator is deleted (FR-USR-022); null before the apply. */
  async addedBy(userId: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('app_user_added_by', { p_user_id: userId });
    if (isMissingFunction(error)) return null;
    if (error) throw error;
    return typeof data === 'string' && data ? data : null;
  }

  async deleteRole(roleId: string): Promise<void> {
    const { error } = await supabase.rpc('delete_app_role', { p_role_id: roleId });
    if (error) throw error;
  }
}
