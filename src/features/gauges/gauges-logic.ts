import { mm, mmError } from '../molds/molds-logic.ts';

/**
 * Pure gauge rules for Settings → Gauges (docs/37 FR-PIP-033, 034, FR-SET-002, 004; unit-tested in gauges.test.mjs).
 * mm and kg values stay strings, as the database returns them. save_pipe_gauge checks every rule again.
 */

export interface Gauge {
  id: string;
  moldId: string;
  moldCode: string;
  name: string;
  fromMm: string;
  toMm: string;
  stdKg: string | null;
  minKg: string | null;
  maxKg: string | null;
  isActive: boolean;
  /** Names of the machines that have this gauge set (FR-SET-002). */
  machines: string[];
}

export interface GaugeInput {
  id: string | null;
  moldId: string;
  name: string;
  fromMm: string;
  toMm: string;
  stdKg: string | null;
  minKg: string | null;
  maxKg: string | null;
  isActive: boolean;
}

export type GaugeField = 'mold' | 'name' | 'lower' | 'upper' | 'std' | 'min' | 'max' | 'active' | 'form';

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** A decimal with at least `min` decimals, as in the design: "1.2" → "1.20", "9.2" → "9.20", "13.755" stays. */
export function decimals(value: string, min = 2): string {
  const text = mm(value);
  if (!/^\d+(\.\d+)?$/.test(text)) return text;
  const [whole = '', fraction = ''] = text.split('.');
  return `${whole}.${fraction.padEnd(min, '0')}`;
}

export const gaugeTitle = (gauge: Pick<Gauge, 'moldCode' | 'name'>) => `${gauge.moldCode} · ${gauge.name.trim()}`;
export const gaugeRange = (gauge: Pick<Gauge, 'fromMm' | 'toMm'>) => `${decimals(gauge.fromMm)}–${decimals(gauge.toMm)} mm`;

export function machinesText(machines: readonly string[]): string {
  return machines.length > 0 ? `on ${[...machines].sort(byText).join(', ')}` : 'not on a machine';
}

/** List row line (FR-PIP-033): "1.45–1.65 mm · 13.75 kg/pipe · on M3" or "… · no standard · not on a machine". */
export function gaugeSubtitle(gauge: Pick<Gauge, 'fromMm' | 'toMm' | 'stdKg' | 'machines'>): string {
  return [gaugeRange(gauge), gauge.stdKg ? `${decimals(gauge.stdKg)} kg/pipe` : 'no standard', machinesText(gauge.machines)].join(' · ');
}

/** Preview (FR-PIP-034): "SQ-50 · 16 G · 1.45–1.65 mm · 13.75 kg/pipe (13.40–14.10)". */
export function gaugePreview(gauge: Pick<Gauge, 'moldCode' | 'name' | 'fromMm' | 'toMm' | 'stdKg' | 'minKg' | 'maxKg'>): string {
  const parts = [gaugeTitle(gauge), gaugeRange(gauge)];
  if (gauge.stdKg) {
    const low = gauge.minKg ? decimals(gauge.minKg) : null;
    const high = gauge.maxKg ? decimals(gauge.maxKg) : null;
    const tolerance = low && high ? ` (${low}–${high})` : low ? ` (from ${low})` : high ? ` (up to ${high})` : '';
    parts.push(`${decimals(gauge.stdKg)} kg/pipe${tolerance}`);
  }
  return parts.join(' · ');
}

/** FR-PIP-033: by mold, then thickness (lower, then upper limit), then name. */
export function sortGauges<T extends Pick<Gauge, 'moldCode' | 'name' | 'fromMm' | 'toMm'>>(gauges: readonly T[]): T[] {
  return [...gauges].sort((a, b) => byText(a.moldCode, b.moldCode)
    || Number(a.fromMm) - Number(b.fromMm) || Number(a.toMm) - Number(b.toMm) || byText(a.name, b.name));
}

export const gaugesHeader = (count: number) => `${count} gauge${count === 1 ? '' : 's'}`;

export function matchesGauge(gauge: Gauge, search: string): boolean {
  const text = search.trim().toLowerCase();
  return !text || gaugeTitle(gauge).toLowerCase().includes(text);
}

export function nameError(name: string, gauges: readonly Pick<Gauge, 'id' | 'moldId' | 'moldCode' | 'name'>[], moldId: string | null,
  selfId: string | null): string | null {
  const text = name.trim();
  if (!text) return 'Enter the name.';
  if (text.length > 10) return 'Use at most 10 characters.';
  const clash = gauges.find((gauge) => gauge.id !== selfId && gauge.moldId === moldId && gauge.name.trim().toLowerCase() === text.toLowerCase());
  return clash ? `“${clash.name}” is already a gauge of ${clash.moldCode}.` : null;
}

/** Thickness limits take 3 decimals (1.098; SPL-001, PROP-020). */
export const LIMIT_DECIMALS = 3;

/** Lower and upper limits: required mm (up to 3 decimals), lower ≤ upper. */
export function rangeErrors(from: string, to: string): { lower: string | null; upper: string | null } {
  const lower = mmError(from, 'the lower limit', true, LIMIT_DECIMALS);
  const upper = mmError(to, 'the upper limit', true, LIMIT_DECIMALS);
  if (lower || upper) return { lower, upper };
  return { lower: Number(from) > Number(to) ? 'Must not be above the upper limit.' : null, upper: null };
}

/** FR-PIP-034: ranges of active gauges of the same mold may not overlap; the words of save_pipe_gauge. */
export function overlapError(gauges: readonly Gauge[], input: Pick<GaugeInput, 'id' | 'moldId' | 'fromMm' | 'toMm' | 'isActive'>): string | null {
  if (!input.isActive) return null;
  const from = Number(input.fromMm);
  const to = Number(input.toMm);
  const clash = sortGauges(gauges).find((gauge) => gauge.isActive && gauge.moldId === input.moldId && gauge.id !== input.id
    && Number(gauge.fromMm) <= to && from <= Number(gauge.toMm));
  return clash ? `Overlaps ${gaugeTitle(clash)} (${gaugeRange(clash).replace(' mm', '')} mm).` : null;
}

/** A kg value: optional, above 0, at most 3 decimals. */
export function kgError(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d+(\.\d+)?$/.test(text)) return 'Enter a number in kg.';
  if (Number(text) <= 0) return 'Must be above 0.';
  if ((text.split('.')[1] ?? '').length > 3) return 'Use at most 3 decimals.';
  return null;
}

/** FR-PIP-034: tolerance only with a standard weight; low ≤ standard ≤ high. */
export function toleranceErrors(std: string, min: string, max: string): { std: string | null; min: string | null; max: string | null } {
  const errors = { std: kgError(std), min: kgError(min), max: kgError(max) };
  if (!std.trim()) {
    if (min.trim() && !errors.min) errors.min = 'Enter the standard first.';
    if (max.trim() && !errors.max) errors.max = 'Enter the standard first.';
    return errors;
  }
  if (errors.std) return errors;
  if (!errors.min && min.trim() && Number(min) > Number(std)) errors.min = 'Must not be above the standard.';
  if (!errors.max && max.trim() && Number(max) < Number(std)) errors.max = 'Must not be below the standard.';
  return errors;
}

/** FR-SET-002, the words of save_pipe_gauge: "16 G is set on M3. Change the machine's gauge first." */
export function deactivateBlocked(gauge: Pick<Gauge, 'name' | 'machines'>): string | null {
  if (gauge.machines.length === 0) return null;
  return `${gauge.name} is set on ${[...gauge.machines].sort(byText).join(', ')}. Change the machine's gauge first.`;
}

/** Edit form line: "On M3" or "Not on a machine". */
export function gaugeUseLine(gauge: Pick<Gauge, 'machines'>): string {
  const text = machinesText(gauge.machines);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Where a save_pipe_gauge refusal is shown (field errors sit under their fields). */
export function gaugeErrorPlace(message: string): GaugeField {
  if (message.includes('is set on')) return 'active';
  if (/mold/i.test(message)) return 'mold';
  if (message.startsWith('Overlaps') || message.startsWith('Upper') || message.startsWith('Lower and upper')) return 'upper';
  if (/lower limit/i.test(message)) return 'lower';
  if (/name/i.test(message)) return 'name';
  if (message.startsWith('Standard weight')) return 'std';
  if (message.startsWith('A tolerance') || message.startsWith('Tolerance lower')) return 'min';
  if (message.startsWith('Tolerance upper')) return 'max';
  return 'form';
}

/** The Save button names what to do next, as in the design: "Choose the mold", "Fix the range", "Save 20 G". */
export function saveLabel(name: string, moldChosen: boolean, firstProblem: GaugeField | null): string {
  if (!moldChosen) return 'Choose the mold';
  if (firstProblem && firstProblem !== 'form') {
    const what: Record<Exclude<GaugeField, 'form'>, string> = {
      mold: 'Fix the mold', name: 'Fix the name', lower: 'Fix the range', upper: 'Fix the range', std: 'Fix the standard weight',
      min: 'Fix the tolerance', max: 'Fix the tolerance', active: 'Fix Active',
    };
    return what[firstProblem];
  }
  return name.trim() ? `Save ${name.trim()}` : 'Enter the name';
}

export function addedNotice(moldCode: string, name: string): string {
  return `${moldCode} · ${name.trim()} added. Pick it on a machine in Settings → Manage machines.`;
}
