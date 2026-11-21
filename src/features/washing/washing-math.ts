/**
 * Acid pickling / washing rules (docs/27, FR-WSH-007–011). Weights use integer thousandths
 * (grams) via the slitting helpers so totals and differences are exact.
 */
import { formatMilli, storedToMilli, toMilli } from '../slitting/slitting-math.ts';

export { formatMilli, storedToMilli, toMilli };

export interface WeighLine { childId: string; childCode: string; weightBeforeKg: string; weightAfterKg: string; outAt: Date | null }
export interface WeighLineCheck { error?: string; warning?: string; diffMilli: number | null }

/** "1 h 25 min", "45 min", "2 d 3 h". */
export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${mins} min`;
  return `${mins} min`;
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
 * Validate one weigh line. An empty weight means "still in the tank" and is skipped, not an error (FR-WSH-008).
 * A heavier coil is allowed with a warning (DEC-031).
 */
export function checkWeighLine(line: WeighLine, startedAt: Date, now: Date): WeighLineCheck {
  if (!line.weightAfterKg.trim()) return { diffMilli: null };
  const after = toMilli(line.weightAfterKg);
  if (after === null) return { error: `Use a number above 0 for ${line.childCode}`, diffMilli: null };
  const diffMilli = after - storedToMilli(line.weightBeforeKg);
  if (!line.outAt) return { error: `Enter the out time for ${line.childCode}`, diffMilli };
  if (line.outAt.getTime() < startedAt.getTime()) return { error: `Out time for ${line.childCode} must be after ${hhmm(startedAt)}`, diffMilli };
  if (line.outAt.getTime() > now.getTime() + 60_000) return { error: `Out time for ${line.childCode} can't be in the future`, diffMilli };
  return diffMilli > 0
    ? { warning: 'Heavier than before washing. Check the scale reading.', diffMilli }
    : { diffMilli };
}

/** Button label naming the first problem, or null when at least one coil is ready to save. */
export function firstWeighProblem(lines: readonly WeighLine[], checks: readonly WeighLineCheck[]): string | null {
  const firstError = checks.find((check) => check.error)?.error;
  if (firstError) return firstError;
  if (!lines.some((line) => line.weightAfterKg.trim())) return 'Enter the weight of a coil that is out';
  return null;
}
