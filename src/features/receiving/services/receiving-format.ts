/** Display helpers. Values stay decimal strings so NUMERIC precision is never rounded for storage. */
import { dayMonth, fullDate, type Language } from '../../../i18n/text.ts';

function groupThousands(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "7980.000" → "7,980"; "8105.5" → "8,105.5". Trailing zero decimals are dropped. */
export function formatDecimal(value: string, group = true): string {
  const [integer = '0', fraction = ''] = value.trim().split('.');
  const trimmedFraction = fraction.replace(/0+$/, '');
  const head = group ? groupThousands(integer) : integer;
  return trimmedFraction ? `${head}.${trimmedFraction}` : head;
}

/** kg → tonnes with exactly 3 decimals, computed on digits to avoid float error: "8105" → "8.105". */
export function kgToTonnes(kg: string): string | null {
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(kg.trim());
  if (!match) return null;
  const grams = BigInt(match[1] ?? '0') * 1000n + BigInt((match[2] ?? '').padEnd(3, '0'));
  const tonnes = grams / 1_000_000n;
  const fraction = ((grams % 1_000_000n) / 1000n).toString().padStart(3, '0');
  return `${groupThousands(tonnes.toString())}.${fraction}`;
}

/** "2026-11-20" → "20 Nov" (Chinese: "11月20日", LNG-001). */
export const formatShortDate = (isoDate: string, language: Language = 'en'): string => dayMonth(language, fromIsoDate(isoDate));

/** "2026-11-20" → "20 Nov 2026" (Chinese: "2026年11月20日"). */
export const formatLongDate = (isoDate: string, language: Language = 'en'): string => fullDate(language, fromIsoDate(isoDate));

/** Local calendar date as YYYY-MM-DD (not UTC, so "today" matches the operator's clock). */
export function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function fromIsoDate(isoDate: string): Date {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/** Timestamp → "20 Nov 2026, 09:58" in the device's local time (Chinese: "2026年11月20日 09:58"). */
export function formatDateTime(timestamp: string, language: Language = 'en'): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${formatLongDate(toIsoDate(date), language)}${language === 'zh' ? ' ' : ', '}${hours}:${minutes}`;
}
