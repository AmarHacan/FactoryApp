/**
 * Small slitting rules (docs/29). Same weight and tolerance rules as Big Slitting (FR-SSL-008, 009), plus strip
 * weights from widths (FR-SSL-019) and waste without width (FR-SSL-020). Integer thousandths throughout.
 */
import { english, type Translate } from '../../i18n/text.ts';
import {
  completionOutcome, formatMilli, kgToFinishMilli, storedToMilli, suggestChildCode, toMilli,
} from '../slitting/slitting-math.ts';

export { completionOutcome, formatMilli, storedToMilli, toMilli };

export type SmallLineType = 'strip' | 'waste';
export interface SmallLine {
  key: string;
  type: SmallLineType;
  code: string;
  /** Strips only; waste has no width. */
  widthMm: string;
  weightKg: string;
  /** True once the operator typed a strip weight; untyped strips are prefilled from their width. */
  typed: boolean;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Strips: {coil}{n} (CCC-A1, CCC-A2 …), after the highest number used (DEC-043, replaces DEC-042 letters).
 * A coil whose ID ends in a digit (an old numeric child such as CCC-1) gets {coil}-{n} instead (CCC-1-1, CCC-1-2;
 * SSL-002), so its strips never read as another number (CCC-11).
 * Waste: {coil}-W{n} (CCC-A-W1, CCC-1-W1), as in Big Slitting (FR-SSL-005).
 */
/**
 * Width bar on Record outputs (FR-SSL-024, SSL-004): the strips' widths against the coil width, information only.
 * Waste has no width and doesn't count; a strip with no (or no valid) width yet counts as 0. Negative left = over.
 */
export function widthBar(coilWidthMm: string, lines: readonly SmallLine[]): { used: number; total: number; left: number } {
  const used = lines.reduce((sum, line) => sum + (line.type === 'strip' ? Math.max(0, toMilli(line.widthMm) ?? 0) : 0), 0);
  const total = storedToMilli(coilWidthMm);
  return { used, total, left: total - used };
}

export function suggestOutputCode(coilCode: string, type: SmallLineType, usedCodes: readonly string[]): string {
  if (type === 'waste') return suggestChildCode(coilCode, 'waste', usedCodes);
  const coil = coilCode.trim();
  const separator = /\d$/.test(coil) ? '-' : '';
  const pattern = new RegExp(`^${escapeRegExp(coil + separator)}(\\d+)$`, 'i');
  let highest = 0;
  for (const code of usedCodes) {
    const match = pattern.exec(code.trim());
    if (match?.[1]) highest = Math.max(highest, Number(match[1]));
  }
  return `${coil}${separator}${highest + 1}`;
}

export type OutputStatusKind = 'tolerance_waste' | 'waste' | 'in_pipe_making' | 'used' | 'available';

/**
 * History and Operation status words (FR-SSL-003, 011; DEC-046): Available / In pipe making · {kg} kg left / Used /
 * Waste / Tolerance waste. Before PROP-014 is applied no strip is `in_process`, so the old words stay.
 */
export function outputStatus(output: {
  outputType: 'strip' | 'waste'; status: string; isToleranceWaste: boolean; remainingKg: string | null;
}, t: Translate = english): { kind: OutputStatusKind; label: string } {
  if (output.isToleranceWaste) return { kind: 'tolerance_waste', label: t('slitting.child.toleranceWaste') };
  if (output.outputType === 'waste') return { kind: 'waste', label: t('slitting.child.waste') };
  if (output.status === 'in_process') {
    const left = output.remainingKg === null ? null : storedToMilli(output.remainingKg);
    return { kind: 'in_pipe_making', label: left === null ? t('smallSlitting.status.inPipe') : t('smallSlitting.status.inPipeLeft', { kg: formatMilli(left) }) };
  }
  if (output.status === 'consumed') return { kind: 'used', label: t('slitting.child.used') };
  return { kind: 'available', label: t('slitting.child.available') };
}

/** "33.33%": width ÷ total width, 2 decimals (FR-SSL-019). */
export function ratioText(widthMilli: number, totalMilli: number): string {
  if (totalMilli <= 0) return '–';
  return `${(Math.round((widthMilli * 10000) / totalMilli) / 100).toFixed(2)}%`;
}

export interface Allocation {
  /** Effective weight per line in milli-kg (typed, prefilled or weighed); null when there is none yet. */
  weights: (number | null)[];
  /** True for strips whose weight was worked out from the width. */
  prefilled: boolean[];
  /** Ratio text per strip with a valid width; null for waste and strips without a width. */
  ratios: (string | null)[];
  /** Total width of strips with a valid width. */
  stripWidth: number;
  /** At least one waste line, and every waste line has a valid weight. */
  wasteWeighed: boolean;
  /** Coil weight − waste weight, once the waste is weighed. */
  shareMilli: number | null;
}

/**
 * Strip weights from widths (FR-SSL-019): once every waste line is weighed, the weight to share (coil − waste) less the
 * typed strip weights is split between the untyped strips in proportion to their widths, rounded to 0.001 kg, with the
 * rounding remainder on the last untyped strip, so strips + waste = coil weight exactly while nothing is typed over.
 */
export function allocateStripWeights(coilWeightKg: string, lines: readonly SmallLine[]): Allocation {
  const coil = storedToMilli(coilWeightKg);
  const widths = lines.map((line) => (line.type === 'strip' ? toMilli(line.widthMm) : null));
  const stripWidth = widths.reduce<number>((sum, width) => sum + (width ?? 0), 0);
  const ratios = widths.map((width) => (width === null ? null : ratioText(width, stripWidth)));
  const wasteLines = lines.filter((line) => line.type === 'waste');
  const wasteWeighed = wasteLines.length > 0 && wasteLines.every((line) => toMilli(line.weightKg) !== null);
  const wasteMilli = wasteLines.reduce((sum, line) => sum + (toMilli(line.weightKg) ?? 0), 0);
  const shareMilli = wasteWeighed ? coil - wasteMilli : null;

  const weights: (number | null)[] = lines.map((line) => (line.type === 'waste' || line.typed ? toMilli(line.weightKg) : null));
  const prefilled = lines.map(() => false);
  if (shareMilli !== null) {
    const typedMilli = lines.reduce((sum, line, index) => sum + (line.type === 'strip' && line.typed ? (weights[index] ?? 0) : 0), 0);
    const toShare = shareMilli - typedMilli;
    const open = lines.map((line, index) => index).filter((index) => lines[index]?.type === 'strip' && !lines[index]?.typed && widths[index] !== null);
    const openWidth = open.reduce((sum, index) => sum + (widths[index] ?? 0), 0);
    if (toShare > 0 && openWidth > 0) {
      let given = 0;
      open.forEach((index, position) => {
        const share = position === open.length - 1 ? toShare - given : Math.round((toShare * (widths[index] ?? 0)) / openWidth);
        given += share;
        weights[index] = share > 0 ? share : null;
        prefilled[index] = share > 0;
      });
    }
  }
  return { weights, prefilled, ratios, stripWidth, wasteWeighed, shareMilli };
}

/**
 * The first problem, named for the Review button (FR-SSL-008, 019); null when the lines can be reviewed.
 * `takenCodes` holds lower-cased codes already used in the database.
 */
export function firstSmallProblem(
  lines: readonly SmallLine[], allocation: Allocation, takenCodes: ReadonlySet<string>, coilWeightKg: string, toleranceMilli: number | undefined,
  t: Translate = english,
): string | null {
  if (lines.length === 0) return t('slitting.problem.addRecord');
  const seen = new Map<string, number>();
  for (const line of lines) {
    const code = line.code.trim().toLowerCase();
    if (code) seen.set(code, (seen.get(code) ?? 0) + 1);
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) continue;
    const record = t('slitting.problem.record', { n: index + 1 });
    const code = line.code.trim();
    const strip = line.type === 'strip';
    if (!code) return t(strip ? 'smallSlitting.problem.stripId' : 'smallSlitting.problem.wasteId', { record });
    if (takenCodes.has(code.toLowerCase()) || (seen.get(code.toLowerCase()) ?? 0) > 1) {
      return t(strip ? 'smallSlitting.problem.stripTaken' : 'smallSlitting.problem.wasteTaken', { code });
    }
    if (line.type === 'strip') {
      if (!line.widthMm.trim()) return t('slitting.problem.enterWidth', { record });
      if (toMilli(line.widthMm) === null) return t('slitting.problem.fixWidth', { record });
    } else if (line.weightKg.trim() && toMilli(line.weightKg) === null) {
      return t('slitting.problem.fixWeight', { record });
    }
  }
  if (!allocation.wasteWeighed && lines.some((line) => line.type === 'strip' && !line.typed)) return t('smallSlitting.problem.wasteWeight');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) continue;
    const record = t('slitting.problem.record', { n: index + 1 });
    if (line.type === 'waste' && !line.weightKg.trim()) return t('slitting.problem.enterWeight', { record });
    if (line.typed && line.weightKg.trim() && toMilli(line.weightKg) === null) return t('slitting.problem.fixWeight', { record });
    if (allocation.weights[index] === null) return t('slitting.problem.enterWeight', { record });
  }
  const coil = storedToMilli(coilWeightKg);
  const left = coil - allocation.weights.reduce<number>((sum, weight) => sum + (weight ?? 0), 0);
  if (left < 0) return t('slitting.problem.reduce', { kg: formatMilli(-left) });
  if (toleranceMilli !== undefined && completionOutcome(left, coil, toleranceMilli) === 'open') {
    return t('slitting.problem.recordMore', { kg: formatMilli(kgToFinishMilli(left, coil, toleranceMilli)) });
  }
  return null;
}
