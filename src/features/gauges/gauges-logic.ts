import { countText, english, type Translate } from '../../i18n/text.ts';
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

export function machinesText(machines: readonly string[], t: Translate = english): string {
  return machines.length > 0 ? t('gauges.on', { machines: [...machines].sort(byText).join(', ') }) : t('gauges.notOn');
}

/** List row line (FR-PIP-033): "1.45–1.65 mm · 13.75 kg/pipe · on M3" or "… · no standard · not on a machine". */
export function gaugeSubtitle(gauge: Pick<Gauge, 'fromMm' | 'toMm' | 'stdKg' | 'machines'>, t: Translate = english): string {
  return [gaugeRange(gauge), gauge.stdKg ? t('gauges.perPipe', { kg: decimals(gauge.stdKg) }) : t('gauges.noStandard'),
    machinesText(gauge.machines, t)].join(' · ');
}

/** Preview (FR-PIP-034): "SQ-50 · 16 G · 1.45–1.65 mm · 13.75 kg/pipe (13.40–14.10)". */
export function gaugePreview(gauge: Pick<Gauge, 'moldCode' | 'name' | 'fromMm' | 'toMm' | 'stdKg' | 'minKg' | 'maxKg'>, t: Translate = english): string {
  const parts = [gaugeTitle(gauge), gaugeRange(gauge)];
  if (gauge.stdKg) {
    const low = gauge.minKg ? decimals(gauge.minKg) : null;
    const high = gauge.maxKg ? decimals(gauge.maxKg) : null;
    const tolerance = low && high ? ` (${low}–${high})` : low ? t('gauges.tolFrom', { low }) : high ? t('gauges.tolUpTo', { high }) : '';
    parts.push(`${t('gauges.perPipe', { kg: decimals(gauge.stdKg) })}${tolerance}`);
  }
  return parts.join(' · ');
}

/** FR-PIP-033: by mold, then thickness (lower, then upper limit), then name. */
export function sortGauges<T extends Pick<Gauge, 'moldCode' | 'name' | 'fromMm' | 'toMm'>>(gauges: readonly T[]): T[] {
  return [...gauges].sort((a, b) => byText(a.moldCode, b.moldCode)
    || Number(a.fromMm) - Number(b.fromMm) || Number(a.toMm) - Number(b.toMm) || byText(a.name, b.name));
}

export const gaugesHeader = (count: number, t: Translate = english) => countText(t, 'gauges.count', count);

export function matchesGauge(gauge: Gauge, search: string): boolean {
  const text = search.trim().toLowerCase();
  return !text || gaugeTitle(gauge).toLowerCase().includes(text);
}

export function nameError(name: string, gauges: readonly Pick<Gauge, 'id' | 'moldId' | 'moldCode' | 'name'>[], moldId: string | null,
  selfId: string | null, t: Translate = english): string | null {
  const text = name.trim();
  if (!text) return t('gauges.error.enterName');
  if (text.length > 10) return t('gauges.error.nameLength');
  const clash = gauges.find((gauge) => gauge.id !== selfId && gauge.moldId === moldId && gauge.name.trim().toLowerCase() === text.toLowerCase());
  return clash ? t('gauges.error.taken', { name: clash.name, mold: clash.moldCode }) : null;
}

/** Thickness limits take 3 decimals (1.098; SPL-001, PROP-020). */
export const LIMIT_DECIMALS = 3;

/** Lower and upper limits: required mm (up to 3 decimals), lower ≤ upper. */
export function rangeErrors(from: string, to: string, t: Translate = english): { lower: string | null; upper: string | null } {
  const lower = mmError(from, t('gauges.field.lower'), true, LIMIT_DECIMALS, t);
  const upper = mmError(to, t('gauges.field.upper'), true, LIMIT_DECIMALS, t);
  if (lower || upper) return { lower, upper };
  return { lower: Number(from) > Number(to) ? t('gauges.error.aboveUpper') : null, upper: null };
}

/** FR-PIP-034: ranges of active gauges of the same mold may not overlap; the words of save_pipe_gauge. */
export function overlapError(gauges: readonly Gauge[], input: Pick<GaugeInput, 'id' | 'moldId' | 'fromMm' | 'toMm' | 'isActive'>,
  t: Translate = english): string | null {
  if (!input.isActive) return null;
  const from = Number(input.fromMm);
  const to = Number(input.toMm);
  const clash = sortGauges(gauges).find((gauge) => gauge.isActive && gauge.moldId === input.moldId && gauge.id !== input.id
    && Number(gauge.fromMm) <= to && from <= Number(gauge.toMm));
  return clash ? t('gauges.error.overlaps', { gauge: gaugeTitle(clash), range: gaugeRange(clash).replace(' mm', '') }) : null;
}

/** A kg value: optional, above 0, at most 3 decimals. */
export function kgError(value: string, t: Translate = english): string | null {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d+(\.\d+)?$/.test(text)) return t('gauges.error.kg');
  if (Number(text) <= 0) return t('molds.error.aboveZero');
  if ((text.split('.')[1] ?? '').length > 3) return t('molds.error.decimals', { places: 3 });
  return null;
}

/** FR-PIP-034: tolerance only with a standard weight; low ≤ standard ≤ high. */
export function toleranceErrors(std: string, min: string, max: string, t: Translate = english): { std: string | null; min: string | null; max: string | null } {
  const errors = { std: kgError(std, t), min: kgError(min, t), max: kgError(max, t) };
  if (!std.trim()) {
    if (min.trim() && !errors.min) errors.min = t('gauges.error.standardFirst');
    if (max.trim() && !errors.max) errors.max = t('gauges.error.standardFirst');
    return errors;
  }
  if (errors.std) return errors;
  if (!errors.min && min.trim() && Number(min) > Number(std)) errors.min = t('gauges.error.aboveStandard');
  if (!errors.max && max.trim() && Number(max) < Number(std)) errors.max = t('gauges.error.belowStandard');
  return errors;
}

/** FR-SET-002, the words of save_pipe_gauge: "16 G is set on M3. Change the machine's gauge first." */
export function deactivateBlocked(gauge: Pick<Gauge, 'name' | 'machines'>, t: Translate = english): string | null {
  if (gauge.machines.length === 0) return null;
  return t('gauges.deactivateBlocked', { name: gauge.name, machines: [...gauge.machines].sort(byText).join(', ') });
}

/** Edit form line: "On M3" or "Not on a machine". */
export function gaugeUseLine(gauge: Pick<Gauge, 'machines'>, t: Translate = english): string {
  return gauge.machines.length > 0 ? t('gauges.useOn', { machines: [...gauge.machines].sort(byText).join(', ') }) : t('gauges.useNone');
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
export function saveLabel(name: string, moldChosen: boolean, firstProblem: GaugeField | null, t: Translate = english): string {
  if (!moldChosen) return t('gauges.chooseMold');
  if (firstProblem && firstProblem !== 'form') {
    const what = {
      mold: 'gauges.fix.mold', name: 'gauges.fix.name', lower: 'gauges.fix.range', upper: 'gauges.fix.range', std: 'gauges.fix.std',
      min: 'gauges.fix.tolerance', max: 'gauges.fix.tolerance', active: 'gauges.fix.active',
    } as const;
    return t(what[firstProblem]);
  }
  return name.trim() ? t('molds.save', { code: name.trim() }) : t('gauges.enterName');
}

export function addedNotice(moldCode: string, name: string, t: Translate = english): string {
  return t('gauges.added', { mold: moldCode, name: name.trim() });
}
