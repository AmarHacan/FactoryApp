/**
 * The factory time zone, the app-side twin of the database's public.pipe_factory_date (owner 2026-11-28: "Asia/Karachi
 * (PKT)"). Change both together.
 */
export const FACTORY_TIME_ZONE = 'Asia/Karachi';

/** The factory day (YYYY-MM-DD) of a timestamp. */
export function factoryDate(at: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: FACTORY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(typeof at === 'string' ? new Date(at) : at);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** "13-12-2026 18:42": a moment's day and time in factory time (XLS-001, FR-XLS-002, 003). */
export function factoryDateTime(at: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: FACTORY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(typeof at === 'string' ? new Date(at) : at);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('day')}-${part('month')}-${part('year')} ${part('hour')}:${part('minute')}`;
}
