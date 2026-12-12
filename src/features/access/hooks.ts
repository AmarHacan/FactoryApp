import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/features/auth/auth-provider';
import { allowedTab, can as canKey, canAnyView, LEGACY_ACCESS, type Access } from './access-logic';
import type { AccessKey, ProcessId } from './catalog';
import { RolesRepository, type NewUserInput, type RoleInput, type UserInput } from './repository';
import { useViewAs } from '@/src/features/view-as/hooks';
import { viewAccess } from '@/src/features/view-as/view-as-logic';

/**
 * The one access module (FR-USR-013): my_access() is loaded once after sign-in (cached per user; the auth provider
 * clears the cache when the user changes) and every screen, tab, button and Settings row asks here. Hiding is for the
 * user only: the database refuses every save the user has no key for (FR-USR-016).
 */
export const accessQueryKeys = { all: ['access'] as const, me: (userId: string | null) => ['access', 'me', userId] as const };
export const rolesQueryKeys = { all: ['roles'] as const, list: () => ['roles', 'list'] as const };
export const usersQueryKeys = { all: ['users'] as const, list: () => ['users', 'list'] as const };

const repository = new RolesRepository();

export interface AccessState {
  /** False until my_access() answered: tabs and guarded screens wait (FR-USR-017 e). */
  ready: boolean;
  failed: boolean;
  access: Access;
  can: (key: AccessKey) => boolean;
  canProcess: (process: ProcessId) => boolean;
  refetch: () => void;
}

const NOTHING: Access = { ...LEGACY_ACCESS, mode: 'roles', keys: new Set() };

export function useAccess(): AccessState {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const query = useQuery({
    queryKey: accessQueryKeys.me(userId),
    queryFn: () => repository.myAccess(),
    enabled: userId !== null,
    staleTime: Infinity,
  });
  // USR-011 (FR-USR-032): while viewing as another user, every screen, tab and button uses that user's access (the
  // Admin's own name and language stay, V8). The server overlays the same access, so this only narrows.
  const view = useViewAs();
  const own = query.data ?? NOTHING;
  const access = view ? viewAccess(own, view) : own;
  return {
    ready: query.data !== undefined,
    failed: query.isError && query.data === undefined,
    access,
    can: (key) => canKey(access, key),
    canProcess: (process) => canAnyView(access, process),
    refetch: () => { void query.refetch(); },
  };
}

export const useCan = (key: AccessKey) => useAccess().can(key);

/**
 * A process screen's tabs (FR-USR-017 d): tab `x` of process `p` needs view key `p.x`. Returns the tab to show (the
 * picked one if allowed, else the first allowed) and a filter for the tab bar. The screen itself is wrapped in
 * RequireAccess, so at least one tab is allowed.
 */
export function useProcessTabs<K extends string>(process: ProcessId, picked: K, tabs: readonly K[]) {
  const { access } = useAccess();
  const items = tabs.map((key) => ({ key, accessKey: `${process}.${key}` as AccessKey }));
  const tab = allowedTab(items, picked, access.keys) ?? picked;
  return { tab, allowed: (key: K) => access.keys.has(`${process}.${key}` as AccessKey) };
}

export function useRoles(enabled = true) {
  return useQuery({ queryKey: rolesQueryKeys.list(), queryFn: () => repository.listRoles(), enabled });
}

/** After a role change: the roles list and (for the admin's own Settings) access reload. Other users get it at their next app start or pull-to-refresh (FR-ACC-002). */
function useInvalidateRoles() {
  const client = useQueryClient();
  return () => Promise.all([client.invalidateQueries({ queryKey: rolesQueryKeys.all }), client.invalidateQueries({ queryKey: accessQueryKeys.all })]);
}

export function useSaveRole() {
  const invalidate = useInvalidateRoles();
  return useMutation({ mutationFn: (input: RoleInput) => repository.saveRole(input), onSuccess: invalidate });
}

export function useDeleteRole() {
  const invalidate = useInvalidateRoles();
  return useMutation({ mutationFn: (roleId: string) => repository.deleteRole(roleId), onSuccess: invalidate });
}

export function useUsers(enabled = true) {
  return useQuery({ queryKey: usersQueryKeys.list(), queryFn: () => repository.listUsers(), enabled });
}

/** Who added a user whose creator is not in the Users list (deleted): read from the server (FR-USR-022). */
export function useAddedBy(userId: string | null) {
  return useQuery({ queryKey: ['users', 'addedBy', userId], queryFn: () => repository.addedBy(userId as string), enabled: Boolean(userId) });
}

/** After a user change: the users list, the roles' user counts and (for the admin's own row) access reload. */
function useInvalidateUsers() {
  const client = useQueryClient();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: usersQueryKeys.all }),
    client.invalidateQueries({ queryKey: rolesQueryKeys.all }),
    client.invalidateQueries({ queryKey: accessQueryKeys.all }),
  ]);
}

export function useCreateUser() {
  const invalidate = useInvalidateUsers();
  return useMutation({ mutationFn: (input: NewUserInput) => repository.createUser(input), onSuccess: invalidate });
}

export function useSaveUser() {
  const invalidate = useInvalidateUsers();
  return useMutation({ mutationFn: ({ userId, input }: { userId: string; input: UserInput }) => repository.saveUser(userId, input), onSuccess: invalidate });
}

export function useResetPassword() {
  return useMutation({ mutationFn: ({ userId, password }: { userId: string; password: string }) => repository.resetPassword(userId, password) });
}

/** Delete user (USR-009): the Users list, role counts and access refetch after it. */
export function useDeleteUser() {
  const invalidate = useInvalidateUsers();
  return useMutation({ mutationFn: ({ userId, reason }: { userId: string; reason: string }) => repository.deleteUser(userId, reason), onSuccess: invalidate });
}

export function useSetUserActive() {
  const invalidate = useInvalidateUsers();
  return useMutation({ mutationFn: ({ userId, active }: { userId: string; active: boolean }) => repository.setUserActive(userId, active), onSuccess: invalidate });
}
