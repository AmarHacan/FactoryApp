/**
 * Big Slitting balance and record-line rules (docs/26, FR-SLT-011–018, FR-SLT-022).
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

/**
 * Next suggested ID for a parent (FR-SLT-012, FR-SLT-013): coil → `{parent}-{n}`, waste → `{parent}-W{n}`,
 * where n follows the highest number already used for that parent and type (saved records and unsaved lines).
 */
export function suggestChildCode(parentCode: string, type: SlittingLineType, usedCodes: readonly string[]): string {
  const pattern = new RegExp(`^${escapeRegExp(parentCode.trim())}-${type === 'waste' ? 'W' : ''}(\\d+)$`, 'i');
  let highest = 0;
  for (const code of usedCodes) {
    const match = pattern.exec(code.trim());
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${parentCode.trim()}-${type === 'waste' ? 'W' : ''}${highest + 1}`;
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
export function validateLines(lines: readonly SlittingLine[], takenCodes: ReadonlySet<string>): LineErrors[] {
  const seen = new Map<string, number>();
  for (const line of lines) {
    const code = line.childCode.trim().toLowerCase();
    if (code) seen.set(code, (seen.get(code) ?? 0) + 1);
  }
  return lines.map((line) => {
    const errors: LineErrors = {};
    const code = line.childCode.trim();
    if (!code) errors.childCode = 'Enter a child ID';
    else if (takenCodes.has(code.toLowerCase()) || (seen.get(code.toLowerCase()) ?? 0) > 1) errors.childCode = `Child ID ${code} already exists`;
    if (toMilli(line.widthMm) === null) errors.widthMm = line.widthMm.trim() ? 'Use a number above 0' : 'Required';
    if (toMilli(line.weightKg) === null) errors.weightKg = line.weightKg.trim() ? 'Use a number above 0' : 'Required';
    return errors;
  });
}

/** The label for a disabled Review button, naming the first problem; null when the lines can be reviewed. */
export function firstSlittingProblem(lines: readonly SlittingLine[], errors: readonly LineErrors[], balance: SlittingBalance): string | null {
  if (lines.length === 0) return 'Add a record to continue';
  for (let index = 0; index < lines.length; index += 1) {
    const lineErrors = errors[index] ?? {};
    const record = `record ${index + 1}`;
    if (lineErrors.childCode) return lineErrors.childCode.startsWith('Child ID') ? lineErrors.childCode : `Enter a child ID on ${record}`;
    if (lineErrors.widthMm) return lineErrors.widthMm === 'Required' ? `Enter width on ${record}` : `Fix width on ${record}`;
    if (lineErrors.weightKg) return lineErrors.weightKg === 'Required' ? `Enter weight on ${record}` : `Fix weight on ${record}`;
  }
  if (balance.widthLeft < 0) return `Reduce width by ${formatMilli(-balance.widthLeft)} mm to continue`;
  if (balance.weightLeft < 0) return `Reduce weight by ${formatMilli(-balance.weightLeft)} kg to continue`;
  // FR-SLT-022: every waste/child record needs width > 0, so weight left with no width left can never be recorded.
  if (balance.widthLeft === 0 && balance.weightLeft > 0) return `Leave width for the waste: ${formatMilli(balance.weightLeft)} kg still to record`;
  return null;
}
