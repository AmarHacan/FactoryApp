import { catalogRows, type AccessKey } from './catalog.ts';
import type { LockedKey } from './access-logic.ts';
import { dayMonth, english, type Language, type Translate } from '../../i18n/text.ts';

/**
 * Pure user rules for the Users screens and sign-in (docs/03 §3a FR-USR-002–010; unit-tested in access.test.mjs).
 * The database and the admin-users function check every one of them again.
 */

/** Internal sign-in domain (users-frd §3). Must equal SIGN_IN_DOMAIN in supabase/functions/admin-users (tested). */
export const SIGN_IN_DOMAIN = 'users.forest-steel.invalid';
export const USERNAME_RULE = /^[a-z0-9._]{3,20}$/;

/** FR-USR-010: a username maps to the internal email; text with "@" is used as an email (existing accounts). */
export function signInEmail(typed: string): string {
  const text = typed.trim();
  return text.includes('@') ? text : `${text.toLowerCase()}@${SIGN_IN_DOMAIN}`;
}

/** FR-USR-010: the message for a failed sign-in. Never says whether the username exists. `t`: the app language (LNG-001). */
export function signInError(error: { code?: string; message?: string } | null | undefined, t: Translate = english): string {
  const code = error?.code ?? '';
  const message = (error?.message ?? '').toLowerCase();
  if (code === 'user_banned' || message.includes('banned')) return t('access.disabled');
  if (code === 'invalid_credentials' || message.includes('invalid login') || message.includes('invalid credentials')) {
    return t('signIn.wrong');
  }
  return t('signIn.offline');
}

export function usernameError(username: string, taken: readonly string[] = [], t: Translate = english): string | null {
  const text = username.trim();
  if (!USERNAME_RULE.test(text)) return t('users.error.username');
  if (taken.some((other) => other.toLowerCase() === text.toLowerCase())) return t('users.error.usernameTaken', { name: text });
  return null;
}

export function nameError(name: string, which: 'first' | 'last', t: Translate = english): string | null {
  const text = name.trim();
  if (!text) return t(which === 'first' ? 'users.error.first' : 'users.error.last');
  if (text.length > 40) return t('users.error.nameLength');
  return null;
}

export const passwordError = (password: string, t: Translate = english) => (password.length < 8 ? t('users.error.password') : null);

export interface UserRow {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  isActive: boolean;
  roleIds: string[];
  extraKeys: string[];
  createdAt: string;
  createdBy: string | null;
  /** LNG-001 (PROP-024); null until it is applied. */
  language: Language | null;
}

export interface RoleRef { id: string; name: string; isAdmin: boolean; keys: readonly string[] }

export const fullName = (user: Pick<UserRow, 'firstName' | 'lastName'>) => `${user.firstName} ${user.lastName}`.trim();
export const userInitials = (user: Pick<UserRow, 'firstName' | 'lastName'>) =>
  `${user.firstName.trim().charAt(0)}${user.lastName.trim().charAt(0)}`.toUpperCase();

/** FR-USR-002: first name A–Z, disabled users last. */
export function sortUsers<T extends Pick<UserRow, 'firstName' | 'lastName' | 'isActive'>>(users: readonly T[]): T[] {
  return [...users].sort((a, b) => Number(b.isActive) - Number(a.isActive)
    || a.firstName.localeCompare(b.firstName, undefined, { sensitivity: 'base' })
    || a.lastName.localeCompare(b.lastName, undefined, { sensitivity: 'base' }));
}

/** FR-USR-002 search: name or username, ignoring case. */
export function matchesUser(user: Pick<UserRow, 'firstName' | 'lastName' | 'username'>, search: string): boolean {
  const term = search.trim().toLowerCase();
  return !term || fullName(user).toLowerCase().includes(term) || user.username.toLowerCase().includes(term);
}

/** FR-USR-002 second line: "{username} · {roles}" (+ extra), "Extra access only", "No access"; "Disabled" when off. */
export function userSubtitle(user: Pick<UserRow, 'username' | 'isActive' | 'roleIds' | 'extraKeys'>, roles: readonly RoleRef[],
  t: Translate = english): string {
  if (!user.isActive) return `${user.username} · ${t('users.disabled')}`;
  return `${user.username} · ${userRolesText(user, roles, t)}`;
}

/** The role names A–Z ("+ extra" when extra keys are ticked); also the end of the online-status line (USR-010, FR-USR-026). */
export function userRolesText(user: Pick<UserRow, 'roleIds' | 'extraKeys'>, roles: readonly RoleRef[], t: Translate = english): string {
  const names = roles.filter((role) => user.roleIds.includes(role.id)).map((role) => role.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const extra = user.extraKeys.length > 0;
  return names.length > 0 ? `${names.join(', ')}${extra ? t('users.plusExtra') : ''}` : extra ? t('users.extraOnly') : t('roles.noAccess');
}

/**
 * Delete user (USR-009, FR-USR-020): the bin shows on another user who isn't the last active Admin. The database checks
 * both again (FR-USR-023).
 */
export function canDeleteUser(user: Pick<UserRow, 'id' | 'isActive' | 'roleIds'>, meId: string | null | undefined,
  users: readonly Pick<UserRow, 'id' | 'isActive' | 'roleIds'>[], roles: readonly Pick<RoleRef, 'id' | 'isAdmin'>[]): boolean {
  if (!meId || user.id === meId) return false;
  const adminIds = new Set(roles.filter((role) => role.isAdmin).map((role) => role.id));
  const isAdmin = (item: Pick<UserRow, 'roleIds'>) => item.roleIds.some((id) => adminIds.has(id));
  if (!user.isActive || !isAdmin(user)) return true;
  return users.some((other) => other.id !== user.id && other.isActive && isAdmin(other));
}

/** FR-USR-002 header. */
export function usersHeader(users: readonly Pick<UserRow, 'isActive'>[], t: Translate = english): string {
  const active = users.filter((user) => user.isActive).length;
  return t('users.header', { active, disabled: users.length - active });
}

/**
 * FR-USR-005: every key the picked roles give, ticked and locked with the role's name (the first role A–Z when two give
 * it). The Admin role gives every active key.
 */
export function lockedFromRoles(roleIds: readonly string[], roles: readonly RoleRef[]): LockedKey[] {
  const picked = roles.filter((role) => roleIds.includes(role.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const active = catalogRows().filter((row) => row.isActive).map((row) => row.key);
  const locked = new Map<AccessKey, string>();
  for (const role of picked) {
    const keys = role.isAdmin ? active : active.filter((key) => role.keys.includes(key));
    for (const key of keys) if (!locked.has(key)) locked.set(key, role.name);
  }
  return [...locked].map(([key, roleName]) => ({ key, roleName }));
}

/**
 * FR-USR-005 role picks: Admin can't be combined with other roles or extra access. Returns the next role ids and
 * whether the extra ticks are cleared (the screen asks first with "Admin can do everything. …").
 */
export function pickRoles(current: readonly string[], add: readonly string[], roles: readonly RoleRef[]): { roleIds: string[]; clearsExtra: boolean } {
  const adminId = roles.find((role) => role.isAdmin)?.id;
  if (adminId && add.includes(adminId)) return { roleIds: [adminId], clearsExtra: true };
  const base = adminId ? current.filter((id) => id !== adminId) : [...current];
  return { roleIds: [...new Set([...base, ...add])], clearsExtra: false };
}

/** "Added 28 Nov by Ahmed Raza" (FR-USR-006); "Added 28 Nov" when the creator is unknown (back-filled accounts). */
export function addedLine(createdAt: string, by: string | null, t: Translate = english, language: Language = 'en'): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  const day = dayMonth(language, date);
  return by ? t('users.addedBy', { date: day, name: by }) : t('users.added', { date: day });
}

export type UserField = 'first' | 'last' | 'username' | 'password' | 'access' | 'form';

/** Where a refusal from the database or the admin-users function shows on the user screen (FR-USR-003: under its field). */
export function userErrorPlace(message: string, firstName: string): UserField {
  if (message === 'Enter a first name.') return 'first';
  if (message === 'Enter a last name.') return 'last';
  if (message === 'Use at most 40 characters.') return firstName.trim().length > 40 ? 'first' : 'last';
  if (message.includes('is already used') || message.startsWith('Use 3–20')) return 'username';
  if (message === 'Use at least 8 characters.') return 'password';
  if (message.includes('Give a role or tick') || message.includes('needs the') || message.startsWith('Unknown access')
    || message.includes('Admin can') || message.includes('Admin role') || message.includes('at least one admin')
    || message === 'Role not found') return 'access';
  return 'form';
}
