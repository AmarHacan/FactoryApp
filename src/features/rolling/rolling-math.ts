/**
 * Cold rolling rules (docs/28, FR-ROL-006, 007, 010). Measurements use integer thousandths via the slitting
 * helpers so differences are exact. Rolling never weighs the coil (FR-ROL-013).
 */
import { english, type Translate } from '../../i18n/text.ts';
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
export function reductionText(thicknessInMilli: number, actualMilli: number, t: Translate = english): string {
  return t('rolling.thinner', { mm: formatMilli(thicknessInMilli - actualMilli), pct: changePercent(thicknessInMilli, actualMilli) });
}

export interface FinishInput {
  thicknessInMm: string;
  actualThickness: string;
  width: string;
  startedAt: Date;
  endAt: Date;
  now: Date;
}

/** A Finish problem: its text and what it is about (`time` marks the End time field, in any language). */
export interface FinishProblem { text: string; about: 'thickness' | 'width' | 'time' }

/** The first problem with the Finish values (FR-ROL-006); null when valid. `t`: the app language (LNG-001). */
export function finishProblem(input: FinishInput, t: Translate = english): FinishProblem | null {
  const inMilli = storedToMilli(input.thicknessInMm);
  if (!input.actualThickness.trim()) return { text: t('rolling.problem.enterActual'), about: 'thickness' };
  const actual = toMilli(input.actualThickness);
  if (actual === null) return { text: t('common.numberExample', { example: '1.52' }), about: 'thickness' };
  if (actual >= inMilli) return { text: t('rolling.problem.thinner', { mm: formatMilli(inMilli) }), about: 'thickness' };
  if (!input.width.trim()) return { text: t('rolling.problem.enterWidth'), about: 'width' };
  if (toMilli(input.width) === null) return { text: t('common.numberExample', { example: '620' }), about: 'width' };
  if (input.endAt.getTime() < input.startedAt.getTime()) return { text: t('rolling.problem.endAfter', { time: hhmm(input.startedAt) }), about: 'time' };
  if (input.endAt.getTime() > input.now.getTime() + 60_000) return { text: t('common.timeFuture'), about: 'time' };
  return null;
}

/** The first problem, named for the Review button; null when valid. */
export const firstFinishProblem = (input: FinishInput, t: Translate = english): string | null => finishProblem(input, t)?.text ?? null;
