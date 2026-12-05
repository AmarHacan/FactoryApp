/**
 * Acid pickling / washing rules (docs/27, FR-WSH-007–011). Weights use integer thousandths
 * (grams) via the slitting helpers so totals and differences are exact.
 */
import { english, type Translate } from '../../i18n/text.ts';
import { formatMilli, storedToMilli, toMilli } from '../slitting/slitting-math.ts';

export { formatMilli, storedToMilli, toMilli };

/** One coil out of the tank (V2: one coil per wash, FR-WSH-006). */
export interface WeighCheck {
  /** The first problem, used as the Review button label; undefined when the coil can be reviewed. */
  error?: string;
  /** Which input `error` is about (the field it marks), in any language. */
  problem?: 'weightMissing' | 'weightInvalid' | 'timeBefore' | 'timeFuture';
  /** Heavier after washing: allowed, shown in amber (FR-WSH-017). */
  warning?: string;
  /** Weight after − weight before in milli-kg; null until a valid weight is typed. */
  diffMilli: number | null;
}
/** "1 h 25 min", "45 min", "2 d 3 h" (Chinese: "1 小时 25 分"). */
export function formatDuration(ms: number, t: Translate = english): string {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return t('time.days', { d: days, h: hours });
  if (hours > 0) return t('time.hours', { h: hours, m: mins });
  return t('time.minutes', { m: mins });
}

/** "−19", "+5.5", "0" — weight after minus weight before, in kg. */
export function formatDiff(diffMilli: number): string {
  if (diffMilli === 0) return '0';
  return `${diffMilli < 0 ? '−' : '+'}${formatMilli(Math.abs(diffMilli))}`;
}

/** Percentage change to two decimals: "0.48%". */
export function formatPercent(diffMilli: number, beforeMilli: number): string {
  if (beforeMilli <= 0) return '–';
  return `${(Math.abs(diffMilli) / beforeMilli * 100).toFixed(2)}%`;
}

export function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * Check the weight after washing and the out time of one coil (FR-WSH-006, 007, 017). Messages follow the
 * design FRD §4. A heavier coil is allowed with a warning that never blocks.
 */
export function checkWeigh(weightBeforeKg: string, weightAfterKg: string, outAt: Date, startedAt: Date, now: Date,
  t: Translate = english): WeighCheck {
  if (!weightAfterKg.trim()) return { error: t('washing.check.enterWeight'), problem: 'weightMissing', diffMilli: null };
  const after = toMilli(weightAfterKg);
  if (after === null) return { error: t('washing.check.number'), problem: 'weightInvalid', diffMilli: null };
  const diffMilli = after - storedToMilli(weightBeforeKg);
  if (outAt.getTime() < startedAt.getTime()) return { error: t('washing.check.outAfter', { time: hhmm(startedAt) }), problem: 'timeBefore', diffMilli };
  if (outAt.getTime() > now.getTime() + 60_000) return { error: t('common.timeFuture'), problem: 'timeFuture', diffMilli };
  return diffMilli > 0
    ? { warning: t('washing.check.heavier', { kg: formatMilli(diffMilli) }), diffMilli }
    : { diffMilli };
}
