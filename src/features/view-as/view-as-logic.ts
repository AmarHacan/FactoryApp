/**
 * View as user, read only (USR-011; view-as-user-frd FR-USR-029–034, V1–V8). Pure: the view session the server returns,
 * the access the app uses while viewing, which requests are writes (none is sent while viewing), and the read-only
 * error. The server is the real guard (VIW01); this only keeps the app from sending what it would refuse.
 */
import { toAccess, type Access, type MyAccessRow } from '../access/access-logic.ts';
import { VIEW_AS_ALLOWED, VIEW_AS_WRITE_RPCS } from './write-rpcs.ts';

/** The database's refusal while viewing (VIEW01 in the FRD; Postgres error codes have five characters). */
export const VIEW_AS_CODE = 'VIW01';
export const VIEW_AS_ERROR = 'ViewAsReadOnlyError';

export interface ViewSession {
  userId: string;
  firstName: string;
  lastName: string;
  username: string;
  roles: string[];
  /** The viewed user's access (keys, roles, admin), from start_view_as. */
  access: Access;
  /** When the server ends the view (30 minutes after the start). */
  expiresAt: string;
}

export interface StartViewRow extends MyAccessRow { expires_at?: string | null }

/** start_view_as's answer; null when it is missing or has no expiry. */
export function toViewSession(userId: string, row: StartViewRow | null | undefined): ViewSession | null {
  if (!row?.expires_at) return null;
  const access = toAccess(row);
  return {
    userId, firstName: row.first_name ?? '', lastName: row.last_name ?? '', username: row.username ?? '', roles: access.roles,
    access, expiresAt: row.expires_at,
  };
}

export const viewName = (view: Pick<ViewSession, 'firstName' | 'lastName'>) => `${view.firstName} ${view.lastName}`.trim();

/** The access every screen uses while viewing: the viewed user's keys, roles and admin; the Admin's own name and
 * language (V8). */
export const viewAccess = (own: Access, view: ViewSession): Access => ({
  ...view.access, firstName: own.firstName, lastName: own.lastName, username: own.username, language: own.language,
});

export const isExpired = (view: Pick<ViewSession, 'expiresAt'>, now: Date) => new Date(view.expiresAt).getTime() <= now.getTime();

/** Milliseconds until the view ends (0 when it has). */
export const msLeft = (view: Pick<ViewSession, 'expiresAt'>, now: Date) => Math.max(0, new Date(view.expiresAt).getTime() - now.getTime());

const requestUrl = (input: unknown): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : String((input as { url?: unknown } | null)?.url ?? '');
const requestMethod = (input: unknown, method: string | undefined) =>
  (method ?? (typeof input === 'object' && input !== null ? String((input as { method?: unknown }).method ?? '') : '') ?? '').toUpperCase() || 'GET';

/**
 * A request of this project that would change something: a database function that writes, any change to a table, a
 * file upload, change or delete, or an edge function (the admin-users function creates logins and passwords). Reads,
 * signed file links and the allowed writes (heartbeat, closing the view) pass.
 */
export function isWriteRequest(input: unknown, method: string | undefined, baseUrl: string): boolean {
  const verb = requestMethod(input, method);
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS') return false;
  const base = baseUrl.replace(/\/+$/, '');
  const url = requestUrl(input);
  if (!url.startsWith(`${base}/`)) return false;
  const path = url.slice(base.length).split('?')[0] ?? '';
  const rpc = /^\/rest\/v1\/rpc\/([A-Za-z0-9_]+)\/?$/.exec(path);
  if (rpc) return VIEW_AS_WRITE_RPCS.has(rpc[1] ?? '') && !VIEW_AS_ALLOWED.has(rpc[1] ?? '');
  if (path.startsWith('/rest/v1/')) return true;
  if (path.startsWith('/storage/v1/object/')) return !/^\/storage\/v1\/object\/(list|sign|info)\//.test(path);
  return path.startsWith('/functions/v1/');
}

/** Thrown in the app for a write while viewing; its message is the read-only line the screen shows. */
export class ViewAsReadOnlyError extends Error {
  readonly code = VIEW_AS_CODE;
  constructor(message: string) {
    super(message);
    this.name = VIEW_AS_ERROR;
  }
}

/** The app's own refusal, or the database's (VIW01), as an Error or as supabase-js's error object. */
export const isViewAsError = (error: unknown) => {
  const value = error as { name?: unknown; code?: unknown; message?: unknown } | null;
  return value?.name === VIEW_AS_ERROR || value?.code === VIEW_AS_CODE || String(value?.message ?? '').startsWith(`${VIEW_AS_ERROR}:`);
};

/** The stored heartbeat while viewing is "view-as › {username} › {screen}" (the server adds it). */
export const VIEW_AS_ROUTE = 'view-as';
