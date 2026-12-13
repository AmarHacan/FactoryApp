import { en, type TextKey } from '../../i18n/en.ts';
import { asLanguage, countText, english, type Language, type Translate } from '../../i18n/text.ts';
import { ACCESS_CATALOG, ALL_KEYS, catalogRows, isAdminFeature, type AccessKey, type CatalogProcess, type CatalogView, type ProcessId } from './catalog.ts';

/**
 * Pure access rules shared by the hooks, the access picker and the role list (unit-tested in access.test.mjs).
 * The database is the authority (FR-USR-016); these only decide what the app shows.
 */

/** One row of my_access() (PROP-015). */
export interface MyAccessRow {
  is_admin: boolean;
  roles: string[] | null;
  extra_keys: string[] | null;
  access_keys: string[] | null;
  is_active: boolean;
  first_name: string | null;
  last_name: string | null;
  username: string | null;
  /** PROP-024 (LNG-001): missing before it is applied. */
  language?: string | null;
}

export interface Access {
  /** 'legacy': the database has no roles yet (PROP-015 not applied), so everyone keeps full work access. */
  mode: 'roles' | 'legacy';
  isAdmin: boolean;
  isActive: boolean;
  roles: string[];
  keys: ReadonlySet<AccessKey>;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  /** The user's app language (LNG-001); null when unknown (PROP-024 not applied, legacy): the app keeps its language. */
  language: Language | null;
}

/** The signed-in user's own name ("First Last", else the username), e.g. for an Excel file's Downloaded line (XLS-001). */
export const accessName = (access: Pick<Access, 'firstName' | 'lastName' | 'username'>): string | null =>
  [access.firstName, access.lastName].filter(Boolean).join(' ') || access.username || null;

const known = new Set<string>(catalogRows().map((row) => row.key));
const onlyKnown = (keys: readonly string[] | null | undefined) => (keys ?? []).filter((key): key is AccessKey => known.has(key));

/** Before PROP-015 is applied: everything the app had before roles, and no admin screens (no admin features). */
export const LEGACY_ACCESS: Access = {
  mode: 'legacy', isAdmin: false, isActive: true, roles: [], keys: new Set(ALL_KEYS.filter((key) => !isAdminFeature(key))),
  firstName: null, lastName: null, username: null, language: null,
};

export function toAccess(row: MyAccessRow | null): Access {
  // No app_users row yet (an account made outside the app): active, with no access ("No access yet").
  if (!row) return { ...LEGACY_ACCESS, mode: 'roles', keys: new Set() };
  const active = row.is_active !== false;
  return {
    mode: 'roles',
    isAdmin: Boolean(row.is_admin) && active,
    isActive: active,
    roles: row.roles ?? [],
    // Admin has every key (FR-ACC-005), also those the database doesn’t list yet: an app update can ship before its
    // migration (ACC-001: without this, Admin lost Users, Roles, Opening stock and the planner until PROP-027 is applied).
    keys: new Set(!active ? [] : row.is_admin ? ALL_KEYS : onlyKnown(row.access_keys)),
    firstName: row.first_name, lastName: row.last_name, username: row.username, language: asLanguage(row.language),
  };
}

/** PostgREST "function not found" (PGRST202) or Postgres undefined_function (42883): PROP-015 isn't applied yet. */
export function isMissingFunction(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}

export const can = (access: Access, key: AccessKey) => access.keys.has(key);

export function processById(id: ProcessId): CatalogProcess {
  const found = ACCESS_CATALOG.find((process) => process.id === id);
  if (!found) throw new Error(`Unknown process ${id}`);
  return found;
}

/** FR-USR-017 (a, c): a process opens with any of its active views (not a wider one: All machines alone opens nothing). */
export const canAnyView = (access: Access, process: ProcessId) =>
  (processById(process).views as readonly CatalogView[]).some((view) => !view.inactive && !view.wider && access.keys.has(view.key as AccessKey));

/** FR-USR-017 (d): the selected tab if allowed, else the first allowed tab, else null. */
export function allowedTab<K extends string>(items: { key: K; accessKey: AccessKey }[], selected: K, keys: ReadonlySet<AccessKey>): K | null {
  const allowed = items.filter((item) => keys.has(item.accessKey));
  if (allowed.some((item) => item.key === selected)) return selected;
  return allowed[0]?.key ?? null;
}

// ---- Access picker (FR-ACC-002, FR-USR-005) ----------------------------------------------------------------------

export interface LockedKey { key: AccessKey; roleName: string }

export interface TickState {
  checked: boolean;
  /** Can't be changed here: given by a role (locked), or an operation whose view isn't on. */
  disabled: boolean;
  /** The role that gives it, shown beside a locked tick. */
  lockedBy: string | null;
}

export function tickState(key: AccessKey, value: ReadonlySet<AccessKey>, locked: readonly LockedKey[] = []): TickState {
  const lock = locked.find((item) => item.key === key);
  if (lock) return { checked: true, disabled: true, lockedBy: lock.roleName };
  const needs = catalogRows().find((row) => row.key === key)?.needsKey ?? null;
  const viewOn = needs === null || value.has(needs) || locked.some((item) => item.key === needs);
  return { checked: viewOn && value.has(key), disabled: !viewOn, lockedBy: null };
}

/** Tick or untick one box. Unticking a view also unticks the operations that need it (unless a role gives the view). */
export function toggleKey(value: ReadonlySet<AccessKey>, key: AccessKey, locked: readonly LockedKey[] = []): Set<AccessKey> {
  const next = new Set(value);
  if (next.has(key)) {
    next.delete(key);
    if (!locked.some((item) => item.key === key)) {
      for (const row of catalogRows()) if (row.needsKey === key) next.delete(row.key);
    }
  } else {
    next.add(key);
  }
  return next;
}

/** The keys to save: only active keys, no operation without its view, nothing a role already gives. */
export function keysToSave(value: ReadonlySet<AccessKey>, locked: readonly LockedKey[] = []): AccessKey[] {
  const lockedKeys = new Set(locked.map((item) => item.key));
  return catalogRows()
    .filter((row) => row.isActive && value.has(row.key) && !lockedKeys.has(row.key))
    .filter((row) => row.needsKey === null || value.has(row.needsKey) || lockedKeys.has(row.needsKey))
    .map((row) => row.key);
}

export const hasView = (keys: Iterable<AccessKey>) => {
  const views = new Set(catalogRows().filter((row) => row.kind === 'section').map((row) => row.key));
  for (const key of keys) if (views.has(key)) return true;
  return false;
};

/** Ticked / total counts for a process card header. */
export function processCount(process: CatalogProcess, value: ReadonlySet<AccessKey>, locked: readonly LockedKey[] = []) {
  // Inactive keys (USR-008: operators.list) are not shown, so they aren't counted.
  const keys = [...process.views, ...process.operations].filter((item) => !item.inactive).map((item) => item.key as AccessKey);
  const on = keys.filter((key) => tickState(key, value, locked).checked).length;
  return { on, total: keys.length };
}

// ---- Roles list (FR-ACC-001) -------------------------------------------------------------------------------------

export const usersText = (n: number, t: Translate = english) => countText(t, 'roles.users', n);

/**
 * A catalog word (process name, view or operation) in the app language. The catalog keeps the English words (the
 * database list is generated from it); `accessCatalog.{id}` lines hold them for the text files. `id` is an access key,
 * or `process.{process id}` for a process name. Unknown ids show the catalog's own word.
 */
export function catalogText(t: Translate, id: string, word: string): string {
  const key = `accessCatalog.${id}`;
  return key in en ? t(key as TextKey) : word;
}

/**
 * The one-line summary under a role: "Everything" for Admin; "Views all" when it has every view; then the processes
 * it covers (with "Views all": only those where it has an operation); Pipe making setup processes become "Pipe making
 * setup"; the admin features it has come last (FR-ACC-011). "Views all" leaves out admin features (All machines, Users …).
 * Example: "Views all · Pipe making setup"; a CEO: "Views all · Users, Roles, Opening stock, Planner".
 */
export function roleSummary(keys: readonly string[], isAdmin = false, t: Translate = english): string {
  if (isAdmin) return t('roles.everything');
  const set = new Set(keys);
  const rows = catalogRows().filter((row) => row.isActive);
  const allViews = rows.filter((row) => row.kind === 'section' && !isAdminFeature(row.key)).every((row) => set.has(row.key));
  const parts: string[] = allViews ? [t('roles.viewsAll')] : [];
  const admin: string[] = [];
  let setup = false;
  for (const process of ACCESS_CATALOG as readonly CatalogProcess[]) {
    const items = [...process.views, ...process.operations].filter((item) => !item.inactive);
    if (process.group === 'admin') {
      if (items.some((item) => set.has(item.key))) {
        admin.push(process.short ? catalogText(t, `short.${process.id}`, process.short) : catalogText(t, `process.${process.id}`, process.name));
      }
      continue;
    }
    const covered = allViews
      ? process.operations.some((op) => set.has(op.key))
      : items.some((item) => set.has(item.key));
    if (!covered) continue;
    if (process.setup) setup = true;
    else parts.push(catalogText(t, `process.${process.id}`, process.name));
  }
  if (setup) parts.push(t('roles.setup'));
  if (admin.length > 0) parts.push(admin.join(t('roles.listJoin')));
  return parts.length > 0 ? parts.join(' · ') : t('roles.noAccess');
}

/** FR-ACC-002 name rules, checked before saving (the database checks again). */
export function roleNameError(name: string, otherNames: readonly string[], t: Translate = english): string | null {
  const trimmed = name.trim();
  if (!trimmed) return t('roles.error.enterName');
  if (trimmed.length > 30) return t('roles.error.nameLength');
  if (otherNames.some((other) => other.toLowerCase() === trimmed.toLowerCase())) return t('roles.error.taken', { name: trimmed });
  return null;
}

export const initials = (name: string) => name.trim().slice(0, 2).toUpperCase();

/** The process a guarded screen belongs to (FR-ACS-007): its own, an operation's, or the first of a shared screen's. */
export function guardedProcess(guard: { op?: AccessKey; process?: ProcessId; anyOf?: readonly ProcessId[] }): ProcessId | null {
  if (guard.process) return guard.process;
  const id = guard.op?.split('.')[0];
  if (id && ACCESS_CATALOG.some((process) => process.id === id)) return id as ProcessId;
  return guard.anyOf?.[0] ?? null;
}

/** "Acid washing": a process's name in the app language, for "You no longer have access to {process}." */
export function processText(t: Translate, id: ProcessId): string {
  return catalogText(t, `process.${id}`, ACCESS_CATALOG.find((process) => process.id === id)?.name ?? id);
}

/** A Supabase error refused for access (42501, "You don't have access to do this."): reload access (FR-ACS-007). */
export const isAccessRefusal = (error: unknown) => (error as { code?: unknown } | null)?.code === '42501';
