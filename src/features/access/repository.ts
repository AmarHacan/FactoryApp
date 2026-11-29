import { supabase } from '@/src/lib/supabase';
import { isMissingFunction, LEGACY_ACCESS, toAccess, type Access, type MyAccessRow } from './access-logic';

export interface Role {
  id: string;
  name: string;
  isAdmin: boolean;
  keys: string[];
  userCount: number;
}

export interface RoleInput { id: string | null; name: string; keys: string[] }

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

  async deleteRole(roleId: string): Promise<void> {
    const { error } = await supabase.rpc('delete_app_role', { p_role_id: roleId });
    if (error) throw error;
  }
}
