/**
 * Cold rolling rules (docs/28, FR-ROL-006, 007, 010). Measurements use integer thousandths via the slitting
 * helpers so differences are exact. Rolling never weighs the coil (FR-ROL-013).
 */
import { formatMilli, storedToMilli, toMilli } from '../slitting/slitting-math.ts';

export { formatMilli, storedToMilli, toMilli };

function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** "−39.2%": change relative to the value before, one decimal; "0%" when unchanged. */
export function changePercent(beforeMilli: number, afterMilli: number): string {
  if (beforeMilli <= 0) return '–';
  const pct = ((afterMilli - beforeMilli) / beforeMilli) * 100;
  if (pct === 0) return '0%';
  return `${pct < 0 ? '−' : '+'}${Math.abs(pct).toFixed(1)}%`;
}

/** "−0.98", "+1.5", "0": after minus before. */
export function formatChange(beforeMilli: number, afterMilli: number): string {
  const diff = afterMilli - beforeMilli;
  if (diff === 0) return '0';
  return `${diff < 0 ? '−' : '+'}${formatMilli(Math.abs(diff))}`;
}

/** "0.98 mm thinner (−39.2%)" while the actual thickness is typed (FR-ROL-007). */
export function reductionText(thicknessInMilli: number, actualMilli: number): string {
  return `${formatMilli(thicknessInMilli - actualMilli)} mm thinner (${changePercent(thicknessInMilli, actualMilli)})`;
}

export interface FinishInput {
  thicknessInMm: string;
  actualThickness: string;
  width: string;
  startedAt: Date;
  endAt: Date;
  now: Date;
}

/** The first problem with the Finish values, named for the Review button (FR-ROL-006); null when valid. */
export function firstFinishProblem(input: FinishInput): string | null {
  const inMilli = storedToMilli(input.thicknessInMm);
  if (!input.actualThickness.trim()) return 'Enter actual thickness';
  const actual = toMilli(input.actualThickness);
  if (actual === null) return 'Use a number above 0, e.g. 1.52';
  if (actual >= inMilli) return `Actual thickness must be thinner than ${formatMilli(inMilli)} mm`;
  if (!input.width.trim()) return 'Enter width after rolling';
  if (toMilli(input.width) === null) return 'Use a number above 0, e.g. 620';
  if (input.endAt.getTime() < input.startedAt.getTime()) return `End time must be after ${hhmm(input.startedAt)}`;
  if (input.endAt.getTime() > input.now.getTime() + 60_000) return "Time can't be later than now";
  return null;
}
