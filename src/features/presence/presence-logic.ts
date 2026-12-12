/**
 * Online status and last activity (USR-010; users-frd FR-USR-024–028; users-flow steps 15–17; DEC-079). Pure: what the
 * heartbeat sends, and what the Users list, its filter, the Settings row and the Activity card show. The marks are worked
 * out on the server (user_presence, user_activity); times read in the factory day (Asia/Karachi), as the marks do.
 */
import { SCREEN_ACCESS, SCREEN_PROCESSES } from '../access/screens.ts';
import { RECORD_ROUTE, type EditCard } from '../process-edit/edit-logic.ts';
import { formatShortDate } from '../receiving/services/receiving-format.ts';
import { FACTORY_TIME_ZONE, factoryDate } from '../../lib/factory-time.ts';
import { VIEW_AS_ROUTE } from '../view-as/view-as-logic.ts';
import type { TextKey } from '../../i18n/en.ts';
import { english, type Translate } from '../../i18n/text.ts';

/** The heartbeat's pace while the app is in front (FR-USR-024, O2). */
export const HEARTBEAT_MS = 2 * 60 * 1000;

/** green = active now, yellow = away (earlier today), dark cross = no sign-in today (FR-USR-025). */
export type PresenceStatus = 'active' | 'away' | 'none';
export type PresenceFilter = 'all' | PresenceStatus;
export const PRESENCE_FILTERS: readonly PresenceFilter[] = ['all', 'active', 'away', 'none'];

export interface UserPresence { userId: string; status: PresenceStatus; lastSeenAt: string | null; disabledAt: string | null }

const asStatus = (value: unknown): PresenceStatus => (value === 'active' || value === 'away' ? value : 'none');
const text = (value: unknown) => (typeof value === 'string' && value ? value : null);

/** user_presence's rows → by user id. */
export function toPresenceMap(rows: unknown): Map<string, UserPresence> {
  const map = new Map<string, UserPresence>();
  if (!Array.isArray(rows)) return map;
  for (const row of rows as Record<string, unknown>[]) {
    const userId = text(row?.user_id);
    if (userId) map.set(userId, { userId, status: asStatus(row.status), lastSeenAt: text(row.last_seen_at), disabledAt: text(row.disabled_at) });
  }
  return map;
}

// ---- The heartbeat ------------------------------------------------------------------------------------------------

/** The route key of a path ("/pipe-machine" → "pipe-machine"; "/" → "dashboard"). */
export function routeKey(pathname: string): string {
  const key = pathname.replace(/^\/+|\/+$/g, '').split('/').pop() ?? '';
  return key || 'dashboard';
}

/**
 * What the heartbeat stores as the screen: the route key, and a record name where the screen has one ("pipe-machine ›
 * M2"). Never field contents (FR-USR-024); kept within the 80 characters the database takes.
 */
export function screenSignal(pathname: string, detail?: string | null): string {
  const name = detail?.trim();
  return (name ? `${routeKey(pathname)} › ${name}` : routeKey(pathname)).slice(0, 80);
}

/** The platform the heartbeat stores (Platform.OS). */
export const platformSignal = (os: string): 'android' | 'ios' | 'web' | null =>
  (os === 'android' || os === 'ios' || os === 'web' ? os : null);

/** A stored screen in the reader's language: the process the screen belongs to, then the record ("Pipe making › M2"). */
export function screenLabel(stored: string | null, t: Translate = english): string | null {
  if (!stored) return null;
  const [route = '', ...rest] = stored.split(' › ');
  // USR-011: the Admin's heartbeat while viewing ("view-as › {username} › {screen}") reads "Viewing as {username} › …".
  if (route === VIEW_AS_ROUTE) {
    const [name = '', ...more] = rest;
    return [t('presence.viewingAs', { name }), screenLabel(more.join(' › ') || null, t)].filter(Boolean).join(' › ');
  }
  const access = SCREEN_ACCESS[route];
  let label = route;
  if (route === 'dashboard') label = t('tabs.home');
  else if (access?.kind === 'process') label = t(`accessCatalog.process.${access.process}` as TextKey);
  else if (access?.kind === 'op') label = t(`accessCatalog.process.${access.op.split('.')[0]}` as TextKey);
  else if (access?.kind === 'anyOf') label = t(`accessCatalog.process.${SCREEN_PROCESSES[access.name][0]}` as TextKey);
  else if (access?.kind === 'open') label = t('tabs.settings');
  return [label, ...rest].join(' › ');
}

// ---- Time text (FR-USR-025) ---------------------------------------------------------------------------------------

/** hh:mm of a timestamp in the factory time zone. */
export function factoryClock(at: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: FACTORY_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(typeof at === 'string' ? new Date(at) : at);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return `${part('hour')}:${part('minute')}`;
}

const dayBefore = (isoDate: string) => {
  const [year = 1970, month = 1, day = 1] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
};

/** A time as the list says it: today "09:42", yesterday "Yesterday 17:05", older "12 Dec". */
export function seenText(at: string, now: Date, t: Translate = english): string {
  const day = factoryDate(at);
  const today = factoryDate(now);
  if (day === today) return factoryClock(at);
  if (day === dayBefore(today)) return t('presence.yesterday', { time: factoryClock(at) });
  return formatShortDate(day, t.language);
}

/** "Disabled 2 Dec", or "Disabled" when the day isn't known. */
export const disabledText = (disabledAt: string | null, t: Translate = english): string =>
  (disabledAt ? t('presence.disabled', { date: formatShortDate(factoryDate(disabledAt), t.language) }) : t('presence.disabledNoDate'));

/**
 * The status part of a Users list line (FR-USR-026): "Online", "Last active 09:42", "Yesterday 17:05", "12 Dec",
 * "Never signed in", "Disabled 2 Dec". The screen adds " · {roles}" after it.
 */
export function statusText(isActive: boolean, presence: UserPresence | undefined, now: Date, t: Translate = english): string {
  if (!isActive) return disabledText(presence?.disabledAt ?? null, t);
  if (!presence?.lastSeenAt) return t('presence.never');
  if (presence.status === 'active') return t('presence.online');
  if (factoryDate(presence.lastSeenAt) === factoryDate(now)) return t('presence.lastActive', { time: factoryClock(presence.lastSeenAt) });
  return seenText(presence.lastSeenAt, now, t);
}

// ---- The Users list -----------------------------------------------------------------------------------------------

export interface PresenceUser { id: string; firstName: string; isActive: boolean }

/** A disabled user is always none, whatever an old row says. */
export const statusOf = (user: PresenceUser, map: Map<string, UserPresence>): PresenceStatus =>
  (user.isActive ? map.get(user.id)?.status ?? 'none' : 'none');

/** Active first, then away, then the rest by first name, with disabled users last (FR-USR-026). */
export function sortByPresence<T extends PresenceUser>(users: readonly T[], map: Map<string, UserPresence>): T[] {
  const rank = (user: T) => (!user.isActive ? 3 : ({ active: 0, away: 1, none: 2 } as const)[statusOf(user, map)]);
  return [...users].sort((a, b) => rank(a) - rank(b) || a.firstName.localeCompare(b.firstName, undefined, { sensitivity: 'base' }));
}

/** The filter's counts: All · Active · Away · No login. */
export function filterCounts(users: readonly PresenceUser[], map: Map<string, UserPresence>): Record<PresenceFilter, number> {
  const counts: Record<PresenceFilter, number> = { all: users.length, active: 0, away: 0, none: 0 };
  for (const user of users) counts[statusOf(user, map)] += 1;
  return counts;
}

export const matchesFilter = (user: PresenceUser, map: Map<string, UserPresence>, filter: PresenceFilter): boolean =>
  filter === 'all' || statusOf(user, map) === filter;

/** The Settings Users row: "{n} online · {n} active · {n} disabled" (FR-USR-026, step 15). */
export function settingsLine(users: readonly PresenceUser[], map: Map<string, UserPresence>, t: Translate = english): string {
  const online = users.filter((user) => statusOf(user, map) === 'active').length;
  const active = users.filter((user) => user.isActive).length;
  return t('presence.settingsLine', { online, active, disabled: users.length - active });
}

// ---- The Activity card (FR-USR-027) -------------------------------------------------------------------------------

export type SavedCard = EditCard | 'receiving' | 'sales' | 'dispatch';
export interface LastSaved { card: SavedCard; code: string; recordId: string | null; at: string }
export interface UserActivity {
  status: PresenceStatus; screen: string | null; lastSeenAt: string | null; platform: string | null;
  lastSignInAt: string | null; disabledAt: string | null; lastSaved: LastSaved | null;
  /** USR-011 (FR-USR-027): the last View as of this user; null until the first one. */
  lastViewed: { admin: string; at: string } | null;
}

const SAVED_CARDS: readonly SavedCard[] = ['receiving', 'washing', 'big_slitting', 'cold_rolling', 'small_slitting', 'pipe_making', 'sales', 'dispatch'];

/** user_activity's answer. */
export function toActivity(raw: unknown): UserActivity | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const saved = row.last_saved && typeof row.last_saved === 'object' ? row.last_saved as Record<string, unknown> : null;
  const card = SAVED_CARDS.find((item) => item === saved?.card);
  const viewed = row.last_viewed && typeof row.last_viewed === 'object' ? row.last_viewed as Record<string, unknown> : null;
  return {
    status: asStatus(row.status), screen: text(row.screen), lastSeenAt: text(row.last_seen_at), platform: text(row.platform),
    lastSignInAt: text(row.last_sign_in_at), disabledAt: text(row.disabled_at),
    lastSaved: saved && card && text(saved.at)
      ? { card, code: String(saved.code ?? ''), recordId: text(saved.record_id), at: String(saved.at) } : null,
    lastViewed: viewed && text(viewed.at) ? { admin: String(viewed.admin ?? ''), at: String(viewed.at) } : null,
  };
}

/** The screen that opens a saved record (tap on Last saved). */
const SAVED_ROUTE: Record<SavedCard, string | undefined> = {
  ...RECORD_ROUTE, receiving: '/receiving-coil', sales: '/sales-order', dispatch: '/dispatch-detail',
} as Record<SavedCard, string | undefined>;

export function lastSavedRoute(saved: LastSaved | null): { pathname: string; params: { id: string } } | null {
  const pathname = saved ? SAVED_ROUTE[saved.card] : undefined;
  return saved?.recordId && pathname ? { pathname, params: { id: saved.recordId } } : null;
}

/** "Bundle B-1213-04 · 10:05" (today) or "Bundle B-1213-04 · Yesterday 17:05". */
export const lastSavedText = (saved: LastSaved, now: Date, t: Translate = english): string =>
  `${t(`presence.saved.${saved.card}` as TextKey)} ${saved.code} · ${seenText(saved.at, now, t)}`;

/** "Android", "iOS", "Web", or null. */
export const platformText = (platform: string | null, t: Translate = english): string | null => {
  const os = platform ? platformSignal(platform) : null;
  return os ? t(`presence.platform.${os}` as TextKey) : null;
};
