import { decimals } from '../gauges/gauges-logic.ts';
import { mm } from '../molds/molds-logic.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';

/**
 * Slitting planner (docs/40 FR-SPL-003–011, 014; unit-tested in planner.test.mjs with the chart, acceptance 1–8).
 * Pure and read-only: it plans a coil into strips from the active molds and gauges and stores nothing.
 * Units: widths in hundredths of a mm (strip widths are numeric(10,2)); thickness in thousandths (numeric(6,3));
 * weights in grams, rounded to 10 g (the 2 decimals shown), so what is shown is what is checked.
 */

/** Weight per 20 ft pipe (6.1 m), steel 7.85: strip (mm) × thickness (mm) × 7.85 × 6.1 ÷ 1000 kg (FR-SPL-005). */
export const PIPE_LENGTH_M = 6.1;
export const DENSITY = 7.85;
export const SCRAP_START = { min: 5, max: 15 };
export const TOLERANCE_MAX = 10;
export const PLAN_COUNT = 3;

export interface Size { id: string; code: string; stripWidthMm: string }
export interface SizeGauge { id: string; moldId: string; name: string; fromMm: string; toMm: string; minKg: string | null; maxKg: string | null }

const hundredths = (value: string) => Math.round(storedToMilli(value) / 10);
const grams10 = (grams: number) => Math.round(grams / 10) * 10;

/** Weight in grams (to 10 g) of a strip width at a thickness. */
export function stripWeight(widthMm: string, thicknessMm: string): number {
  // mm × mm × 7.85 × 6.1 ÷ 1000 kg is the same number of grams without the ÷ 1000.
  return grams10((storedToMilli(widthMm) / 1000) * (storedToMilli(thicknessMm) / 1000) * DENSITY * PIPE_LENGTH_M);
}

/** "5.20" (kg, 2 decimals). */
export const kg2 = (grams: number) => (grams / 1000).toFixed(2);
/** The working line: "97×1.12×6.1×7.85÷1000 = 5.20". */
export const working = (widthMm: string, thicknessMm: string) =>
  `${mm(widthMm)}×${mm(thicknessMm)}×${PIPE_LENGTH_M}×${DENSITY}÷1000 = ${kg2(stripWeight(widthMm, thicknessMm))}`;

export type GaugeFit = 'fits' | 'too thin' | 'too thick' | 'no weight range set';

/** FR-SPL-005: thickness within the gauge limits (inclusive) and the 20 ft weight within its weight range. */
export function gaugeFit(width: string, gauge: SizeGauge, thickness: string): GaugeFit {
  if (!gauge.minKg || !gauge.maxKg) return 'no weight range set';
  const t = storedToMilli(thickness);
  if (t < storedToMilli(gauge.fromMm)) return 'too thin';
  if (t > storedToMilli(gauge.toMm)) return 'too thick';
  const w = stripWeight(width, thickness);
  if (w < storedToMilli(gauge.minKg)) return 'too thin';
  if (w > storedToMilli(gauge.maxKg)) return 'too thick';
  return 'fits';
}

/** The weight range of another size widened by ±p% (FR-SPL-014), in grams to 10 g. */
export function widenedRange(gauge: Pick<SizeGauge, 'minKg' | 'maxKg'>, percent: number): { lo: number; hi: number } | null {
  if (!gauge.minKg || !gauge.maxKg) return null;
  return { lo: grams10(storedToMilli(gauge.minKg) * (1 - percent / 100)), hi: grams10(storedToMilli(gauge.maxKg) * (1 + percent / 100)) };
}

/**
 * FR-SPL-014, the one place the tolerance rule lives (owner 1 Dec: "the tolerance is on weight"; reading (a)): at 0%
 * another size fits as the needed one does (FR-SPL-005); above 0% it is checked only on its widened 20 ft weight
 * range at the measured thickness, without the gauge's thickness limits. Returns null when it doesn't fit, else
 * whether it fits only because of the tolerance.
 */
export function otherFit(width: string, gauge: SizeGauge, thickness: string, percent: number): { inTolerance: boolean } | null {
  const plain = gaugeFit(width, gauge, thickness) === 'fits';
  if (percent <= 0) return plain ? { inTolerance: false } : null;
  const range = widenedRange(gauge, percent);
  const w = stripWeight(width, thickness);
  if (!range || w < range.lo || w > range.hi) return null;
  return { inTolerance: !plain };
}

// ---- Form (FR-SPL-004, 014) ----------------------------------------------------------------------------------------

export interface PlannerForm { width: string; thickness: string; sizeId: string | null; gaugeId: string | null; scrapMin: string; scrapMax: string; tolerance: string }
export const emptyForm = (): PlannerForm => ({
  width: '', thickness: '', sizeId: null, gaugeId: null, scrapMin: String(SCRAP_START.min), scrapMax: String(SCRAP_START.max), tolerance: '0',
});

const decimal = (value: string, places: number) => new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(value.trim());
/** A measured thickness the planner can use: above 0, up to 3 decimals. */
export const thicknessOk = (value: string) => decimal(value, 3) && Number(value) > 0;

/** The first missing or wrong field, as the Show plans label; null when plans can be shown. */
export function formProblem(form: PlannerForm, needed: { size: Size; gauge: SizeGauge } | null): string | null {
  if (!form.width.trim()) return 'Enter the coil width';
  if (!decimal(form.width, 2) || Number(form.width) <= 0) return 'Coil width: a number above 0';
  if (!form.thickness.trim()) return 'Enter the coil thickness';
  if (!thicknessOk(form.thickness)) return 'Thickness: above 0, up to 3 decimals';
  if (!form.sizeId) return 'Choose the pipe size you need';
  if (!form.gaugeId || !needed) return 'Choose the gauge';
  if (gaugeFit(needed.size.stripWidthMm, needed.gauge, form.thickness) !== 'fits') return `Gauge ${needed.gauge.name} doesn’t take ${mm(form.thickness)} mm`;
  if (!/^\d+$/.test(form.scrapMin.trim()) || !/^\d+$/.test(form.scrapMax.trim())) return 'Scrap min and max: whole mm';
  if (Number(form.scrapMax) <= Number(form.scrapMin)) return 'Scrap max must be more than scrap min.';
  if (!decimal(form.tolerance, 1) || Number(form.tolerance) > TOLERANCE_MAX) return `Tolerance: 0 to ${TOLERANCE_MAX}, one decimal`;
  return null;
}

/** "25x25", or the width alone when the size is only named after it ("Strip 149 mm"). */
const isWidthName = (size: Size) => size.code.trim().toLowerCase() === `strip ${mm(size.stripWidthMm)} mm`;
export const sizeLabel = (size: Size) => (isWidthName(size) ? `${mm(size.stripWidthMm)} mm` : size.code);

/** Gauge list rows (SP-PLAN-PIPE): "1.098–1.141 mm · 5.1–5.3 kg", then "5.20 kg ✓" or why it can't be picked. */
export function gaugeRows(size: Size, gauges: readonly SizeGauge[], thickness: string) {
  const t = thicknessOk(thickness) ? thickness : null;
  return sortByThickness(gauges).map((gauge) => {
    const fit = t ? gaugeFit(size.stripWidthMm, gauge, t) : null;
    return {
      gauge,
      limits: `${decimals(gauge.fromMm)}–${decimals(gauge.toMm)} mm${gauge.minKg && gauge.maxKg ? ` · ${mm(gauge.minKg)}–${mm(gauge.maxKg)} kg` : ''}`,
      status: fit === null ? null : fit === 'fits' ? `${kg2(stripWeight(size.stripWidthMm, thickness))} kg ✓` : fit,
      pickable: fit === null || fit === 'fits',
    };
  });
}

/** The gauge whose limits take the thickness, picked for the user ("fits 1.12"). */
export const fittingGauge = (size: Size, gauges: readonly SizeGauge[], thickness: string) =>
  gauges.find((gauge) => gaugeFit(size.stripWidthMm, gauge, thickness) === 'fits') ?? null;

export const gaugeValue = (gauge: SizeGauge, thickness: string) => `${gauge.name} · ${decimals(gauge.fromMm)}–${decimals(gauge.toMm)} mm${thickness.trim() ? ` · fits ${mm(thickness)}` : ''}`;
export const noGaugeLine = (size: Size, thickness: string) => `No gauge of ${mm(size.stripWidthMm)} mm takes ${mm(thickness)} mm.`;
export const NO_SIZES = 'No sizes yet. Add them in Settings › Molds and Gauges.';

export function toleranceHint(percent: number, needed: Size, example: { size: Size; gauge: SizeGauge } | null): string {
  const range = example ? widenedRange(example.gauge, percent) : null;
  const sample = example && range
    ? `, e.g. ${sizeLabel(example.size)} · ${example.gauge.name}: ${decimals(example.gauge.minKg ?? '')}–${decimals(example.gauge.maxKg ?? '')} → ${kg2(range.lo)}–${kg2(range.hi)} kg`
    : '';
  return `Widens the 20 ft weight range of the other sizes by ±${formatMilli(Math.round(percent * 1000))}%${sample}. ${sizeLabel(needed)} keeps its own range. 0 = range as set.`;
}

function sortByThickness(gauges: readonly SizeGauge[]) {
  return [...gauges].sort((a, b) => storedToMilli(b.fromMm) - storedToMilli(a.fromMm));
}

// ---- Plans (FR-SPL-006–008) -------------------------------------------------------------------------------------------

export interface Line { size: Size; gauge: SizeGauge; count: number; needed: boolean; inTolerance: boolean }
export interface Plan { lines: Line[]; scrap: number; neededCount: number; usedHundredths: number; leastScrap: boolean }
export interface Candidate { size: Size; gauge: SizeGauge; inTolerance: boolean; width: number }

export interface PlanResult {
  plans: Plan[];
  /** Counts of the needed strip whose best fill still leaves more than scrap max. */
  leftOut: { neededCount: number; fill: { width: number; count: number }[]; scrap: number }[];
  notUsed: { thin: { size: Size; nearest: SizeGauge }[]; thick: { size: Size; nearest: SizeGauge }[] };
}

/** Other sizes that fit the thickness, one gauge each (the plain fit first), narrowest first (the design's line order). */
export function candidates(sizes: readonly Size[], gauges: readonly SizeGauge[], neededSizeId: string, thickness: string, percent: number): Candidate[] {
  const found: Candidate[] = [];
  for (const size of sizes) {
    if (size.id === neededSizeId) continue;
    const fits = gauges.filter((gauge) => gauge.moldId === size.id)
      .map((gauge) => ({ gauge, fit: otherFit(size.stripWidthMm, gauge, thickness, percent) }))
      .filter((item): item is { gauge: SizeGauge; fit: { inTolerance: boolean } } => item.fit !== null)
      .sort((a, b) => Number(a.fit.inTolerance) - Number(b.fit.inTolerance));
    const best = fits[0];
    if (best) found.push({ size, gauge: best.gauge, inTolerance: best.fit.inTolerance, width: hundredths(size.stripWidthMm) });
  }
  return found.sort((a, b) => a.width - b.width);
}

/** Sizes with no gauge for this thickness, as too thin / too thick, with their nearest gauge (FR-SPL-008). */
export function notUsed(sizes: readonly Size[], gauges: readonly SizeGauge[], used: ReadonlySet<string>, neededSizeId: string, thickness: string) {
  const t = storedToMilli(thickness);
  const thin: { size: Size; nearest: SizeGauge }[] = [];
  const thick: { size: Size; nearest: SizeGauge }[] = [];
  for (const size of sizes) {
    if (size.id === neededSizeId || used.has(size.id)) continue;
    const own = gauges.filter((gauge) => gauge.moldId === size.id && gauge.minKg && gauge.maxKg);
    const distance = (gauge: SizeGauge) => Math.max(storedToMilli(gauge.fromMm) - t, t - storedToMilli(gauge.toMm), 0);
    const nearest = [...own].sort((a, b) => distance(a) - distance(b))[0];
    if (!nearest) continue;
    (gaugeFit(size.stripWidthMm, nearest, thickness) === 'too thick' ? thick : thin).push({ size, nearest });
  }
  const byWidth = (a: { size: Size }, b: { size: Size }) => hundredths(a.size.stripWidthMm) - hundredths(b.size.stripWidthMm);
  return { thin: thin.sort(byWidth), thick: thick.sort(byWidth) };
}

/**
 * Every exact width the other sizes can make (up to `limit`), each with the fewest different sizes and its counts.
 * Sizes are taken one at a time, so "different sizes" adds up exactly.
 */
function fills(others: readonly Candidate[], limit: number): Map<number, number[]> {
  let best = new Map<number, number[]>([[0, others.map(() => 0)]]);
  const distinct = (counts: number[]) => counts.filter((n) => n > 0).length;
  others.forEach((other, index) => {
    const next = new Map(best);
    for (const [sum, counts] of best) {
      for (let k = 1; sum + k * other.width <= limit; k += 1) {
        const total = sum + k * other.width;
        const option = counts.map((n, i) => (i === index ? k : n));
        const held = next.get(total);
        if (!held || distinct(option) < distinct(held)) next.set(total, option);
      }
    }
    best = next;
  });
  return best;
}

/**
 * FR-SPL-006, 007: usable width = coil − scrap min. For each count of the needed strip, most first, the rest is filled
 * with the other sizes to leave the least scrap (on equal scrap, fewer different sizes). Plans with scrap from min to
 * max are offered, best first by needed count, then scrap; up to PLAN_COUNT. The least-scrap plan is tagged.
 */
export function planCoil(input: {
  width: string; thickness: string; neededSize: Size; neededGauge: SizeGauge; sizes: readonly Size[]; gauges: readonly SizeGauge[];
  scrapMin: number; scrapMax: number; percent: number;
}): PlanResult {
  const coil = hundredths(input.width);
  const usable = coil - input.scrapMin * 100;
  const neededWidth = hundredths(input.neededSize.stripWidthMm);
  const others = candidates(input.sizes, input.gauges, input.neededSize.id, input.thickness, input.percent);
  const reach = fills(others, Math.max(0, usable));
  const sums = [...reach.keys()].sort((a, b) => b - a);

  const found: Plan[] = [];
  const leftOut: PlanResult['leftOut'] = [];
  for (let n = Math.floor(usable / neededWidth); n >= 1; n -= 1) {
    const room = usable - n * neededWidth;
    const sum = sums.find((value) => value <= room) ?? 0;
    const counts = reach.get(sum) ?? [];
    const scrap = coil - n * neededWidth - sum;
    if (scrap > input.scrapMax * 100) {
      leftOut.push({ neededCount: n, scrap, fill: others.map((other, i) => ({ width: other.width, count: counts[i] ?? 0 })).filter((f) => f.count > 0) });
      continue;
    }
    const lines: Line[] = [{ size: input.neededSize, gauge: input.neededGauge, count: n, needed: true, inTolerance: false },
      ...others.map((other, i) => ({ size: other.size, gauge: other.gauge, count: counts[i] ?? 0, needed: false, inTolerance: other.inTolerance }))
        .filter((line) => line.count > 0)];
    found.push({ lines, scrap, neededCount: n, usedHundredths: coil - scrap, leastScrap: false });
  }
  const plans = found.sort((a, b) => b.neededCount - a.neededCount || a.scrap - b.scrap).slice(0, PLAN_COUNT);
  const least = plans.reduce<Plan | null>((acc, plan) => (!acc || plan.scrap < acc.scrap ? plan : acc), null);
  if (least) least.leastScrap = true;
  const used = new Set(others.map((other) => other.size.id));
  return { plans, leftOut, notUsed: notUsed(input.sizes, input.gauges, used, input.neededSize.id, input.thickness) };
}

// ---- Result text (FR-SPL-007, 008, 014) -------------------------------------------------------------------------------

const mmText = (hundredthsValue: number) => formatMilli(hundredthsValue * 10);
const pct = (percent: number) => formatMilli(Math.round(percent * 1000));

export function resultsHeader(neededSize: Size, neededGauge: SizeGauge, scrapMin: number, scrapMax: number, percent: number): string {
  const name = isWidthName(neededSize) ? `${mm(neededSize.stripWidthMm)} mm` : `${neededSize.code} · ${mm(neededSize.stripWidthMm)} mm`;
  return `Needed: ${name} · ${neededGauge.name}${percent > 0 ? ` · others ±${pct(percent)}%` : ''} · scrap ${scrapMin}–${scrapMax} mm`;
}

export const planTitle = (index: number) => (index === 0 ? 'Best plan' : `Option ${index + 1}`);
export const scrapLine = (plan: Plan, coilWidth: string) =>
  `Scrap ${mmText(plan.scrap)} mm · ${((plan.scrap / hundredths(coilWidth)) * 100).toFixed(1)}%`;
export function usedLine(plan: Plan, coilWidth: string): string {
  const strips = plan.lines.reduce((n, line) => n + line.count, 0);
  return `Used ${mmText(plan.usedHundredths)} of ${mmText(hundredths(coilWidth))} mm · ${strips} strips`;
}

/** The cut bar (to scale): one block per strip, then the scrap. */
export function cutBlocks(plan: Plan, coilWidth: string): { label: string; share: number; scrap: boolean }[] {
  const coil = hundredths(coilWidth);
  const blocks = plan.lines.flatMap((line) => Array.from({ length: line.count }, () => ({
    label: mm(line.size.stripWidthMm), share: hundredths(line.size.stripWidthMm) / coil, scrap: false })));
  return [...blocks, { label: '', share: plan.scrap / coil, scrap: true }];
}

/** One plan line: title, weight line and its three lines of working. */
export function lineText(line: Line, thickness: string, percent: number) {
  const width = line.size.stripWidthMm;
  const title = [`${line.count} × ${mm(width)} mm strip`, isWidthName(line.size) ? null : line.size.code, line.gauge.name].filter(Boolean).join(' · ');
  const weight = `${kg2(stripWeight(width, thickness))} kg / 20 ft ✓`;
  const range = `${decimals(line.gauge.minKg ?? '')}–${decimals(line.gauge.maxKg ?? '')}`;
  if (line.needed || percent <= 0) {
    return {
      title,
      weight: `${weight} ${range}${line.needed && percent > 0 ? ' · no tolerance' : ''}`,
      working: [`Actual ${working(width, thickness)}`, `Min ${working(width, line.gauge.fromMm)}`, `Max ${working(width, line.gauge.toMm)}`],
    };
  }
  const wide = widenedRange(line.gauge, percent);
  return {
    title,
    weight: `${weight} standard ${range} · with ±${pct(percent)}% ${kg2(wide?.lo ?? 0)}–${kg2(wide?.hi ?? 0)}`,
    working: [`Weight ${working(width, thickness)} kg`, `Min ${decimals(line.gauge.minKg ?? '')} −${pct(percent)}% = ${kg2(wide?.lo ?? 0)} kg`,
      `Max ${decimals(line.gauge.maxKg ?? '')} +${pct(percent)}% = ${kg2(wide?.hi ?? 0)} kg`],
  };
}

/** "12 × 97 leaves 55 mm · 10 × 97 + 3 × 77 leaves 18 mm · other counts leave 21–75 mm." */
export function leftOutLine(result: PlanResult, neededSize: Size): string | null {
  if (result.leftOut.length === 0) return null;
  const w = mm(neededSize.stripWidthMm);
  const text = (item: PlanResult['leftOut'][number]) =>
    `${[`${item.neededCount} × ${w}`, ...item.fill.map((f) => `${f.count} × ${mmText(f.width)}`)].join(' + ')} leaves ${mmText(item.scrap)} mm`;
  const most = result.leftOut[0];
  const least = [...result.leftOut].sort((a, b) => a.scrap - b.scrap)[0];
  const named = [most, least].filter((item, i, all): item is NonNullable<typeof item> => Boolean(item) && all.indexOf(item) === i);
  const rest = result.leftOut.filter((item) => !named.includes(item)).map((item) => item.scrap);
  const restText = rest.length > 0
    ? `other counts leave ${mmText(Math.min(...rest))}${rest.length > 1 && Math.max(...rest) !== Math.min(...rest) ? `–${mmText(Math.max(...rest))}` : ''} mm`
    : null;
  return `${[...named.map(text), restText].filter(Boolean).join(' · ')}.`;
}

/** "Too thin: 113, 123, 173, 177, 225 mm" with "Nearest gauge starts at 1.133–1.159 mm". */
export function notUsedLines(result: PlanResult, thickness: string): { title: string; sub: string }[] {
  const widths = (items: { size: Size }[]) => `${items.map((item) => mm(item.size.stripWidthMm)).join(', ')} mm`;
  const span = (values: string[]) => {
    const sorted = [...values].sort((a, b) => storedToMilli(a) - storedToMilli(b));
    const lo = decimals(sorted[0] ?? '0');
    const hi = decimals(sorted[sorted.length - 1] ?? '0');
    return lo === hi ? `${lo} mm` : `${lo}–${hi} mm`;
  };
  const out: { title: string; sub: string }[] = [];
  const t = mm(thickness);
  if (result.notUsed.thin.length > 0) {
    out.push({ title: `Too thin: ${widths(result.notUsed.thin)}`,
      sub: `Nearest gauge starts at ${span(result.notUsed.thin.map((item) => item.nearest.fromMm))}; at ${t} the pipe would be under its weight` });
  }
  if (result.notUsed.thick.length > 0) {
    out.push({ title: `Too thick: ${widths(result.notUsed.thick)}`,
      sub: `Nearest gauge ends at ${span(result.notUsed.thick.map((item) => item.nearest.toMm))}; ${t} would be over its weight` });
  }
  return out;
}

export const noPlanLine = (scrapMin: number, scrapMax: number) => `No plan leaves ${scrapMin}–${scrapMax} mm scrap for this coil.`;
