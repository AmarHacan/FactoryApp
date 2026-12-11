import { english, type Translate } from '../../i18n/text.ts';

/**
 * Big Slitting balance and record-line rules (docs/26, FR-SLT-011–018, FR-SLT-023; FR-SLT-022 withdrawn in V2).
 * Quantities are handled as integer thousandths (mm × 1000, kg × 1000 = grams) so the
 * "complete at exactly 0.000 kg" rule (FR-SLT-015) never depends on floating-point rounding.
 */

export type SlittingLineType = 'coil' | 'waste';
export interface SlittingLine { key: string; type: SlittingLineType; childCode: string; widthMm: string; weightKg: string }
export interface SlittingParentLimits { coilCode: string; widthMm: string; originalWeightKg: string }
export interface ExistingChild { childCode: string; widthMm: string; weightKg: string }

/** "1250.5" → 1250500. Returns null unless the value is a positive decimal with at most 3 decimals. */
export function toMilli(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(value.trim());
  if (!match) return null;
  const milli = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
  return milli > 0 ? milli : null;
}

/** Same as toMilli but for stored values that may be "0" or have trailing zeros ("7980.000"). */
export function storedToMilli(value: string): number {
  const [integer = '0', fraction = ''] = value.trim().split('.');
  return Number(integer) * 1000 + Number(fraction.slice(0, 3).padEnd(3, '0'));
}

/** 7980000 → "7,980"; 7980500 → "7,980.5". */
export function formatMilli(milli: number): string {
  const sign = milli < 0 ? '-' : '';
  const abs = Math.abs(milli);
  const integer = Math.trunc(abs / 1000).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = String(abs % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${integer}${fraction ? `.${fraction}` : ''}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Child letters: A–Z without W, the waste marker (DEC-043, SLT-002). */
const CHILD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVXYZ';

/** 1 → A, 22 → V, 23 → X, 25 → Z, 26 → AA (like spreadsheet columns, with W never used in any position). */
export function idLetters(n: number): string {
  const base = CHILD_ALPHABET.length;
  let text = '';
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / base)) text = CHILD_ALPHABET.charAt((rest - 1) % base) + text;
  return text;
}

/** Inverse of idLetters, case-insensitive: A → 1, X → 23, AA → 26. Null when the letters contain W (outside the sequence). */
export function lettersToNumber(letters: string): number | null {
  let value = 0;
  for (const letter of letters.toUpperCase()) {
    const digit = CHILD_ALPHABET.indexOf(letter);
    if (digit < 0) return null;
    value = value * CHILD_ALPHABET.length + digit + 1;
  }
  return value;
}

/**
 * Next suggested ID for a parent (FR-SLT-012, FR-SLT-013): coil → `{parent}-{letter}` (CCC-A … CCC-V, CCC-X, CCC-Y,
 * CCC-Z, CCC-AA; DEC-043, never W), waste → `{parent}-W{n}`, continuing after the highest letter or number already
 * used for that parent and type (saved records and unsaved lines). Child IDs containing W (typed, or saved earlier)
 * are outside the sequence and ignored here; they are never renamed.
 */
export function suggestChildCode(parentCode: string, type: SlittingLineType, usedCodes: readonly string[]): string {
  const parent = parentCode.trim();
  const isWaste = type === 'waste';
  const pattern = new RegExp(`^${escapeRegExp(parent)}-${isWaste ? 'W(\\d+)' : '([A-Z]+)'}$`, 'i');
  let highest = 0;
  for (const code of usedCodes) {
    const match = pattern.exec(code.trim());
    if (match?.[1]) highest = Math.max(highest, (isWaste ? Number(match[1]) : lettersToNumber(match[1])) ?? 0);
  }
  return `${parent}-${isWaste ? `W${highest + 1}` : idLetters(highest + 1)}`;
}

export interface SlittingBalance {
  parentWidth: number; parentWeight: number;
  widthUsed: number; weightUsed: number;
  /** Width/weight in this save only (valid lines). */
  saveWidth: number; saveWeight: number;
  widthLeft: number; weightLeft: number;
}

export function computeBalance(parent: SlittingParentLimits, existing: readonly ExistingChild[], lines: readonly SlittingLine[]): SlittingBalance {
  const parentWidth = storedToMilli(parent.widthMm);
  const parentWeight = storedToMilli(parent.originalWeightKg);
  const existingWidth = existing.reduce((sum, child) => sum + storedToMilli(child.widthMm), 0);
  const existingWeight = existing.reduce((sum, child) => sum + storedToMilli(child.weightKg), 0);
  const saveWidth = lines.reduce((sum, line) => sum + (toMilli(line.widthMm) ?? 0), 0);
  const saveWeight = lines.reduce((sum, line) => sum + (toMilli(line.weightKg) ?? 0), 0);
  const widthUsed = existingWidth + saveWidth;
  const weightUsed = existingWeight + saveWeight;
  return { parentWidth, parentWeight, widthUsed, weightUsed, saveWidth, saveWeight, widthLeft: parentWidth - widthUsed, weightLeft: parentWeight - weightUsed };
}

/** Balance of a saved operation (no unsaved lines). */
export function operationBalance(operation: {
  parentCoilCode: string; parentWidthMm: string; originalWeightKg: string; children: readonly ExistingChild[];
}, lines: readonly SlittingLine[] = []): SlittingBalance {
  return computeBalance(
    { coilCode: operation.parentCoilCode, widthMm: operation.parentWidthMm, originalWeightKg: operation.originalWeightKg },
    operation.children, lines,
  );
}

export interface LineErrors { childCode?: string; widthMm?: string; weightKg?: string }

/**
 * Per-line problems (FR-SLT-011, FR-SLT-018). `takenCodes` holds lower-cased IDs already used in the
 * database or by earlier records of this operation.
 */
export function validateLines(lines: readonly SlittingLine[], takenCodes: ReadonlySet<string>, t: Translate = english): LineErrors[] {
  const seen = new Map<string, number>();
  for (const line of lines) {
    const code = line.childCode.trim().toLowerCase();
    if (code) seen.set(code, (seen.get(code) ?? 0) + 1);
  }
  return lines.map((line) => {
    const errors: LineErrors = {};
    const code = line.childCode.trim();
    if (!code) errors.childCode = t('slitting.error.childMissing');
    else if (takenCodes.has(code.toLowerCase()) || (seen.get(code.toLowerCase()) ?? 0) > 1) errors.childCode = t('slitting.error.childTaken', { code });
    if (toMilli(line.widthMm) === null) errors.widthMm = line.widthMm.trim() ? t('slitting.error.positive') : t('slitting.error.required');
    if (toMilli(line.weightKg) === null) errors.weightKg = line.weightKg.trim() ? t('slitting.error.positive') : t('slitting.error.required');
    return errors;
  });
}

/**
 * The label for a disabled Review button, naming the first problem; null when the lines can be reviewed.
 * No weight check (SLT-003, FR-SLT-032): any total can be reviewed; only an empty ID, a width or weight of 0 or less,
 * or a repeated ID blocks Review.
 */
export function firstSlittingProblem(
  lines: readonly SlittingLine[], errors: readonly LineErrors[], t: Translate = english,
): string | null {
  // `errors` come from validateLines with the same `t`, so the messages compare by their text in that language.
  const required = t('slitting.error.required');
  if (lines.length === 0) return t('slitting.problem.addRecord');
  for (let index = 0; index < lines.length; index += 1) {
    const lineErrors = errors[index] ?? {};
    const record = t('slitting.problem.record', { n: index + 1 });
    if (lineErrors.childCode) return lineErrors.childCode === t('slitting.error.childMissing') ? t('slitting.problem.childOn', { record }) : lineErrors.childCode;
    if (lineErrors.widthMm) return t(lineErrors.widthMm === required ? 'slitting.problem.enterWidth' : 'slitting.problem.fixWidth', { record });
    if (lineErrors.weightKg) return t(lineErrors.weightKg === required ? 'slitting.problem.enterWeight' : 'slitting.problem.fixWeight', { record });
  }
  // Widths (FR-SLT-023) and, since SLT-003, weights are information only: the totals never block.
  return null;
}

/**
 * Difference against the received weight (SLT-003, FR-SLT-034): slit coils and waste minus the parent, in milli-kg.
 * Positive is over, negative is under.
 */
export function weightDifference(balance: SlittingBalance): number {
  return balance.weightUsed - balance.parentWeight;
}

/** "+30 kg over (0.38%)", "−90 kg under (1.11%)", or "0 kg" (FR-SLT-034). */
export function differenceText(difference: number, parentWeight: number, t: Translate = english): string {
  if (difference === 0) return t('slitting.diff.none');
  const amounts = { kg: formatMilli(Math.abs(difference)), pct: leftPercent(Math.abs(difference), parentWeight) };
  return t(difference > 0 ? 'slitting.diff.over' : 'slitting.diff.under', amounts);
}

/**
 * A completed Big slitting with no weight check (SLT-003): the database stores no tolerance for it. Operations
 * completed before keep their stored % (0 or 1) and look as before: Tolerance waste and "Tolerance used" (FR-SLT-036).
 */
export function completedWithoutCheck(operation: { status: string; completionTolerancePct: string | null }): boolean {
  return operation.status === 'completed' && operation.completionTolerancePct === null;
}

/** The least weight (milli-kg) still to record so the weight left is within the tolerance. */
export function kgToFinishMilli(weightLeft: number, parentWeight: number, toleranceMilli: number): number {
  return Math.max(0, Math.ceil((weightLeft * 100_000 - parentWeight * toleranceMilli) / 100_000));
}

// ---- Tolerance (FR-SLT-015, 025-027; DEC-033, DEC-034) ----------------------------------------------

/** "1.000" → 1000 (percent in thousandths). Same parsing as stored weights. */
/**
 * When the tolerance migration (PROP-009) was applied to the database: 2026-11-24 23:13 PKT. It stored 0 for
 * operations completed before it, which had no tolerance.
 */
export const TOLERANCE_APPLIED_AT = '2026-11-24T18:13:00Z';

/**
 * "Tolerance used" on a completed operation (FR-SLT-029): the stored %, or "–" when none applied (nothing stored,
 * or the 0 the tolerance migration stored for operations completed before it).
 */
export function toleranceUsedLabel(completionTolerancePct: string | null, completedAt: string | null): string {
  if (completionTolerancePct === null) return '–';
  const pctMilli = pctToMilli(completionTolerancePct);
  const completedTime = completedAt === null ? Number.NaN : Date.parse(completedAt);
  if (pctMilli === 0 && (Number.isNaN(completedTime) || completedTime < Date.parse(TOLERANCE_APPLIED_AT))) return '–';
  return `${formatPctMilli(pctMilli)}%`;
}

/**
 * Wash state of a slit coil from its washing records (FR-SLT-024): in the tank while a record has no out time,
 * washed once every record has one, none without records. Washing never changes `big_slitting_children.status`.
 */
export function washStateOf(washes: readonly { outAt: string | null }[]): 'none' | 'in_washing' | 'washed' {
  if (washes.length === 0) return 'none';
  return washes.some((wash) => wash.outAt === null) ? 'in_washing' : 'washed';
}

/** Stage after slitting (FR-SLT-024): Cold rolling, when it has a record, comes after washing. */
export function coilStageOf(
  washes: readonly { outAt: string | null }[], rollings: readonly { status: string }[],
): 'none' | 'in_washing' | 'washed' | 'in_rolling' | 'rolled' {
  if (rollings.length > 0) return rollings.some((rolling) => rolling.status === 'rolling') ? 'in_rolling' : 'rolled';
  return washStateOf(washes);
}

/** The server's stage name (`coil_stage`, USR-004) as the History label's stage; small slit counts as rolled. */
export function stageFromName(name: string): ReturnType<typeof coilStageOf> {
  switch (name) {
    case 'washing': return 'in_washing';
    case 'washed': return 'washed';
    case 'rolling': return 'in_rolling';
    case 'rolled': case 'small': return 'rolled';
    default: return 'none';
  }
}

export function pctToMilli(pct: string): number {
  return storedToMilli(pct);
}

/** "1" / "1.5" for display. */
export function formatPctMilli(pctMilli: number): string {
  return formatMilli(pctMilli);
}

/**
 * Within the tolerance, compared exactly like the database: weight left × 100 ≤ parent weight × tolerance %.
 * Both sides are integers here (milli-kg × milli-%), so no rounding is involved.
 */
export function isWithinTolerance(weightLeft: number, parentWeight: number, toleranceMilli: number): boolean {
  return weightLeft >= 0 && weightLeft * 100 * 1000 <= parentWeight * toleranceMilli;
}

/** Tolerance in milli-kg for display, rounded down so the shown limit is never more than the real one. */
export function toleranceKgMilli(parentWeight: number, toleranceMilli: number): number {
  return Math.floor((parentWeight * toleranceMilli) / 100_000);
}

/** Weight left as a percentage of the parent, 2 decimals, for display only. */
export function leftPercent(weightLeft: number, parentWeight: number): string {
  return parentWeight > 0 ? ((weightLeft / parentWeight) * 100).toFixed(2) : '0.00';
}

/**
 * What a save (or the current balance) means for completion:
 * - `complete`: exactly 0 kg left;
 * - `tolerance`: above 0 and within the tolerance, so the rest becomes Tolerance waste;
 * - `open`: more than the tolerance left, so the operation stays in progress;
 * - `over`: children heavier than the parent (blocked).
 */
export type CompletionOutcome = 'complete' | 'tolerance' | 'open' | 'over';
export function completionOutcome(weightLeft: number, parentWeight: number, toleranceMilli: number): CompletionOutcome {
  if (weightLeft < 0) return 'over';
  if (weightLeft === 0) return 'complete';
  return isWithinTolerance(weightLeft, parentWeight, toleranceMilli) ? 'tolerance' : 'open';
}
