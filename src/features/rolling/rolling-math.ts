/**
 * Cold rolling rules (docs/28, FR-ROL-006, 007, 010). Measurements use integer thousandths via the slitting
 * helpers so differences are exact. The coil is weighed once, at Finish; waste = weight in − weight after rolling
 * (FR-ROL-006, 013, 018).
 */
import { english, type Translate } from '../../i18n/text.ts';
import { formatMilli, storedToMilli, toMilli } from '../slitting/slitting-math.ts';
import type { RollingRun } from './models.ts';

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

/** A rolled coil's weight now: the weight after rolling (FR-ROL-008, 017); the weight in before PROP-025 is applied. */
export const rolledWeightKg = (run: Pick<RollingRun, 'weightKg' | 'weightOutKg'>): string => run.weightOutKg ?? run.weightKg;

/** "53 kg (1.3%)" waste, one decimal of the weight in; "0%" when nothing was lost. */
export function wasteOf(weightInMilli: number, weightOutMilli: number): { kg: string; pct: string } {
  const waste = weightInMilli - weightOutMilli;
  const pct = weightInMilli > 0 && waste > 0 ? `${((waste / weightInMilli) * 100).toFixed(1)}%` : '0%';
  return { kg: formatMilli(waste), pct };
}

/** "Waste 53 kg (1.3%) · 3,931 kg in", shown under the weight while it is typed (FR-ROL-006). */
export function wasteText(weightInMilli: number, weightOutMilli: number, t: Translate = english): string {
  return t('rolling.finish.wasteLine', { ...wasteOf(weightInMilli, weightOutMilli), in: formatMilli(weightInMilli) });
}

/** The problem with the actual weight (FR-ROL-006): required, a number, not more than the weight in; null when valid. */
export function weightProblem(weightInKg: string, weight: string, t: Translate = english): string | null {
  if (!weight.trim()) return t('rolling.problem.enterWeight');
  const out = toMilli(weight);
  if (out === null) return t('common.numberExample', { example: '3878' });
  const inMilli = storedToMilli(weightInKg);
  if (out > inMilli) return t('rolling.problem.weightAbove', { kg: formatMilli(inMilli) });
  return null;
}

export interface FinishInput {
  thicknessInMm: string;
  actualThickness: string;
  width: string;
  /** The weight after washing (weight in). */
  weightInKg?: string;
  /** The actual weight typed; undefined while the database has no weight column yet (PROP-025 not applied). */
  weight?: string;
  startedAt: Date;
  endAt: Date;
  now: Date;
}

/** A Finish problem: its text and what it is about (`time` marks the End time field, in any language). */
export interface FinishProblem { text: string; about: 'thickness' | 'width' | 'weight' | 'time' }

/** The first problem with the Finish values (FR-ROL-006); null when valid. `t`: the app language (LNG-001). */
export function finishProblem(input: FinishInput, t: Translate = english): FinishProblem | null {
  const inMilli = storedToMilli(input.thicknessInMm);
  if (!input.actualThickness.trim()) return { text: t('rolling.problem.enterActual'), about: 'thickness' };
  const actual = toMilli(input.actualThickness);
  if (actual === null) return { text: t('common.numberExample', { example: '1.52' }), about: 'thickness' };
  if (actual >= inMilli) return { text: t('rolling.problem.thinner', { mm: formatMilli(inMilli) }), about: 'thickness' };
  if (!input.width.trim()) return { text: t('rolling.problem.enterWidth'), about: 'width' };
  if (toMilli(input.width) === null) return { text: t('common.numberExample', { example: '620' }), about: 'width' };
  if (input.weight !== undefined) {
    const weight = weightProblem(input.weightInKg ?? '0', input.weight, t);
    if (weight) return { text: weight, about: 'weight' };
  }
  if (input.endAt.getTime() < input.startedAt.getTime()) return { text: t('rolling.problem.endAfter', { time: hhmm(input.startedAt) }), about: 'time' };
  if (input.endAt.getTime() > input.now.getTime() + 60_000) return { text: t('common.timeFuture'), about: 'time' };
  return null;
}

/** The first problem, named for the Review button; null when valid. */
export const firstFinishProblem = (input: FinishInput, t: Translate = english): string | null => finishProblem(input, t)?.text ?? null;
