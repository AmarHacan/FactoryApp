/**
 * Analytics › Dashboard and Stock report (docs/42 FR-ANL-002–008, 011; ANL-001). Pure functions over the data the process
 * screens already load, so every figure is what that process screen calls ready (FR-ANL-007): HR coils are Receiving's
 * Available coils, big slit coils are Washing's Ready to wash, washed coils are Cold rolling's Ready to roll, rolled
 * coils are Small slitting's Available coils, ready strips are Pipe making's Ready strips (kg left), on machines is the kg
 * left on strips loaded in waiting or running processes (and strips still loaded after a process ended), and pipe
 * inventory is Pipe making › Inventory. Opening stock counts like any other stock. Kg and counts only.
 */
import { countText, dayMonth, english, type Translate } from '../../i18n/text.ts';
import { pipeMakingToday, receivingAvailable, rollingToday, type Day, type Today } from '../home/process-counts.ts';
import {
  inventorySizes, inYard, processBalance, readyFor, yardPart, type InventoryBundle, type InventorySize, type MachineDay, type ReadyStrip,
} from '../pipe-making/pipe-logic.ts';
import type { ReceivingRegisterEntry } from '../receiving/models/receiving-draft.ts';
import { formatDecimal } from '../receiving/services/receiving-format.ts';
import type { RollCandidate, RollingRun } from '../rolling/models.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';
import type { SmallCandidate } from '../small-slitting/models.ts';
import type { WashCandidate } from '../washing/models.ts';

/** What the Stock report reads: each process screen's own list. */
export interface StockInput {
  register: readonly ReceivingRegisterEntry[];
  washCandidates: readonly WashCandidate[];
  rollCandidates: readonly RollCandidate[];
  smallCandidates: readonly SmallCandidate[];
  readyStrips: readonly ReadyStrip[];
  machines: readonly MachineDay[];
  bundles: readonly InventoryBundle[];
}

/** The seven stages of FR-ANL-003, in the order the metal moves. */
export const STAGES = ['hr', 'big_slit', 'washed', 'rolled', 'strips', 'on_machines', 'pipes'] as const;
export type StageId = (typeof STAGES)[number];
export type CoilStage = 'hr' | 'big_slit' | 'washed' | 'rolled';
export type StockUnit = 'coil' | 'strip' | 'bundle';
export const STAGE_UNIT: Record<StageId, StockUnit> = {
  hr: 'coil', big_slit: 'coil', washed: 'coil', rolled: 'coil', strips: 'strip', on_machines: 'strip', pipes: 'bundle',
};
export const isStage = (value: unknown): value is StageId => STAGES.includes(value as StageId);

/** One coil or strip in a stage: its ID, size, kg and the date it entered the stage (YYYY-MM-DD or an ISO time). */
export interface StockItem { id: string; code: string; widthMm: string; thicknessMm: string; kgMilli: number; since: string; isOpening: boolean }

const milli = (value: string | null | undefined) => storedToMilli(value ?? '0');

/** The coils or ready strips of a stage, each as the process screen lists it. */
export function stageItems(stage: CoilStage | 'strips', input: StockInput): StockItem[] {
  switch (stage) {
    case 'hr': return receivingAvailable(input.register).map((coil) => ({ id: coil.id, code: coil.coilId, widthMm: coil.widthMm,
      thicknessMm: coil.thicknessMm, kgMilli: milli(coil.weightKg), since: coil.entryDate, isOpening: coil.isOpening === true }));
    case 'big_slit': return input.washCandidates.map((coil) => ({ id: coil.childId, code: coil.childCode, widthMm: coil.widthMm,
      thicknessMm: coil.thicknessMm, kgMilli: milli(coil.weightBeforeKg), since: coil.createdAt, isOpening: coil.isOpening }));
    case 'washed': return input.rollCandidates.map((coil) => ({ id: coil.childId, code: coil.childCode, widthMm: coil.widthMm,
      thicknessMm: coil.thicknessMm, kgMilli: milli(coil.weightKg), since: coil.washedAt, isOpening: coil.isOpening }));
    case 'rolled': return input.smallCandidates.map((coil) => ({ id: coil.childId, code: coil.coilCode, widthMm: coil.widthMm,
      thicknessMm: coil.thicknessMm, kgMilli: milli(coil.weightKg), since: coil.rolledAt, isOpening: coil.isOpening }));
    case 'strips': return input.readyStrips.map((strip) => ({ id: strip.id, code: strip.code, widthMm: strip.widthMm,
      thicknessMm: strip.thicknessMm, kgMilli: milli(strip.leftKg), since: strip.slitOn, isOpening: strip.isOpening === true }));
  }
}

/** A strip loaded on a machine with kg still on it. */
export interface MachineStrip { stripId: string; code: string; leftMilli: number; isOpening: boolean }
/** One machine with strips on it (the On machines stage). */
export interface MachineStock { machineId: string; name: string; mold: string | null; gauge: string | null; strips: MachineStrip[]; kgMilli: number }

/**
 * On machines (FR-ANL-003): the kg left (loaded − in bundles − waste) on each strip of a waiting or running process, and
 * on strips still loaded after their process ended. Strips with nothing left are not stock. Machines by name.
 */
export function machineStock(days: readonly MachineDay[]): MachineStock[] {
  return days.map((day) => {
    const seen = new Set<string>();
    const strips: MachineStrip[] = [];
    for (const strip of day.run?.strips ?? []) {
      seen.add(strip.stripId);
      strips.push({ stripId: strip.stripId, code: strip.code, leftMilli: processBalance([strip]).left, isOpening: strip.isOpening === true });
    }
    for (const left of day.leftovers) {
      if (!seen.has(left.stripId)) strips.push({ stripId: left.stripId, code: left.code, leftMilli: milli(left.leftKg), isOpening: false });
    }
    const kept = strips.filter((strip) => strip.leftMilli > 0);
    return { machineId: day.machine.id, name: day.machine.name, mold: day.machine.mold?.code ?? null, gauge: day.machine.gauge?.name ?? null,
      strips: kept, kgMilli: kept.reduce((n, strip) => n + strip.leftMilli, 0) };
  }).filter((machine) => machine.strips.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

export interface Stage { id: StageId; count: number; kgMilli: number }

const amount = (items: readonly { kgMilli: number }[]) => items.reduce((n, item) => n + item.kgMilli, 0);

/** The seven stage rows (FR-ANL-003). */
export function stockStages(input: StockInput): Stage[] {
  const onMachines = machineStock(input.machines).flatMap((machine) => machine.strips);
  return STAGES.map((id): Stage => {
    if (id === 'on_machines') return { id, count: onMachines.length, kgMilli: onMachines.reduce((n, strip) => n + strip.leftMilli, 0) };
    if (id === 'pipes') { const yard = yardStock(input.bundles); return { id, count: yard.bundles, kgMilli: yard.kgMilli }; }
    const items = stageItems(id, input);
    return { id, count: items.length, kgMilli: amount(items) };
  });
}

/** The total card and the Total material tile: all kg, and coils, strips and bundles counted by their unit. */
export interface StockTotal { kgMilli: number; coils: number; strips: number; bundles: number }
export function stockTotal(stages: readonly Stage[]): StockTotal {
  const by = (unit: StockUnit) => stages.filter((stage) => STAGE_UNIT[stage.id] === unit).reduce((n, stage) => n + stage.count, 0);
  return { kgMilli: stages.reduce((n, stage) => n + stage.kgMilli, 0), coils: by('coil'), strips: by('strip'), bundles: by('bundle') };
}

/** A bar's width, 0–100, of `part` against `whole` (0 when the whole is 0); a part above 0 shows at least 1%. */
export function share(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  return Math.max(1, Math.min(100, Math.round((part / whole) * 100)));
}

// ---- Size lists (FR-ANL-004, 005) ----------------------------------------------------------------------------------

/** One width × thickness in a coil or strip stage, its items oldest first. */
export interface SizeGroup { key: string; widthMm: string; thicknessMm: string; kgMilli: number; oldest: string; items: StockItem[] }

const mmKey = (value: string) => String(storedToMilli(value));

/** Groups by width × thickness, largest kg first; in each group the oldest first (FR-ANL-004). */
export function sizeGroups(items: readonly StockItem[]): SizeGroup[] {
  const groups = new Map<string, SizeGroup>();
  for (const item of items) {
    const key = `${mmKey(item.widthMm)}×${mmKey(item.thicknessMm)}`;
    const group = groups.get(key) ?? { key, widthMm: item.widthMm, thicknessMm: item.thicknessMm, kgMilli: 0, oldest: item.since, items: [] };
    group.items.push(item);
    group.kgMilli += item.kgMilli;
    if (item.since < group.oldest) group.oldest = item.since;
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.items.sort((a, b) => a.since.localeCompare(b.since) || a.code.localeCompare(b.code, undefined, { numeric: true }));
  }
  return [...groups.values()].sort((a, b) => b.kgMilli - a.kgMilli || storedToMilli(b.widthMm) - storedToMilli(a.widthMm));
}

/** A stage date as a local date: "2026-12-02" is that calendar day; a time is the moment it names. */
export function sinceDate(value: string): Date {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(value);
}

/** "1,219 × 1.6": width × thickness in mm. */
export const sizeTitle = (group: Pick<SizeGroup, 'widthMm' | 'thicknessMm'>) => `${formatDecimal(group.widthMm)} × ${formatDecimal(group.thicknessMm)}`;

/**
 * Ready strips (FR-ANL-005): the active machines whose mold and gauge take this size, as Pipe making's Ready list
 * matches them (readyFor). An empty list means no machine can take it.
 */
export function stripMachines(group: Pick<SizeGroup, 'items'>, days: readonly MachineDay[]): string[] {
  const sample = group.items[0];
  if (!sample) return [];
  const strip: ReadyStrip = { id: sample.id, code: sample.code, thicknessMm: sample.thicknessMm, widthMm: sample.widthMm, leftKg: '0',
    weightKg: '0', slitOn: sample.since, backFrom: null };
  return days.filter((day) => day.machine.isActive && readyFor(day.machine, [strip]).shown.length > 0).map((day) => day.machine.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

// ---- Pipe inventory by pipe size (FR-ANL-006, 011) -----------------------------------------------------------------

export interface PipeGauge { size: InventorySize; pipes: number; kgMilli: number; above: number; below: number }
export interface PipeSize { key: string; code: string | null; widthMm: string | null; lengthMm: string | null; bundles: number; pipes: number; kgMilli: number; bar: number; gauges: PipeGauge[] }

/**
 * Pipes in the yard (FR-ANL-007, SAL-003): Pipe making › Inventory's bundles with pipes left, counting only the pipes
 * left and their kg (yardPart), so dispatched pipes leave stock.
 */
export function yardStock(bundles: readonly InventoryBundle[]): { bundles: number; pipes: number; kgMilli: number } {
  const yard = inYard(bundles).map(yardPart);
  return { bundles: yard.length, pipes: yard.reduce((n, part) => n + part.pipes, 0), kgMilli: yard.reduce((n, part) => n + milli(part.weightKg), 0) };
}

const yardPipes = (bundles: readonly InventoryBundle[]) => bundles.reduce((n, bundle) => n + yardPart(bundle).pipes, 0);
const bundleKg = (bundles: readonly InventoryBundle[]) => bundles.reduce((n, bundle) => n + milli(yardPart(bundle).weightKg), 0);

/**
 * Pipe sizes (molds) largest kg first, each with its gauges (Pipe making › Inventory's size rows) largest kg first, and
 * a bar for its kg against the largest size (FR-ANL-011).
 */
export function pipeSizes(bundles: readonly InventoryBundle[], t: Translate = english): PipeSize[] {
  const sizes = new Map<string, PipeSize>();
  for (const size of inventorySizes(inYard(bundles), t)) {
    const key = size.latest.moldId ?? '';
    const pipe = sizes.get(key) ?? { key, code: size.latest.moldCode, widthMm: size.latest.moldWidthMm, lengthMm: size.latest.moldLengthMm,
      bundles: 0, pipes: 0, kgMilli: 0, bar: 0, gauges: [] };
    const pipes = yardPipes(size.bundles);
    const kgMilli = bundleKg(size.bundles);
    pipe.gauges.push({ size, pipes, kgMilli, above: size.bundles.filter((b) => b.tolerance === 'above').length,
      below: size.bundles.filter((b) => b.tolerance === 'below').length });
    pipe.bundles += size.bundles.length;
    pipe.pipes += pipes;
    pipe.kgMilli += kgMilli;
    sizes.set(key, pipe);
  }
  const list = [...sizes.values()].sort((a, b) => b.kgMilli - a.kgMilli || (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true }));
  const top = list[0]?.kgMilli ?? 0;
  for (const size of list) {
    size.bar = share(size.kgMilli, top);
    size.gauges.sort((a, b) => b.kgMilli - a.kgMilli);
  }
  return list;
}

/** "50×50" from the mold's size, or null when it has none. */
export const pipeSizeText = (size: Pick<PipeSize, 'widthMm' | 'lengthMm'>) =>
  (size.widthMm && size.lengthMm ? `${formatDecimal(size.widthMm)}×${formatDecimal(size.lengthMm)}` : null);

// ---- This month (FR-ANL-008 tiles 4, 5; decision 5) -----------------------------------------------------------------

/** The 1st of this month to the end of today, factory (phone) time. */
export function monthToDate(now: Date): Day {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  return { date, startMs: start.getTime(), endMs: end.getTime() };
}

/** "1–5 Dec" (or "12月1日–5日"): the month tiles' range. */
export function monthRangeText(now: Date, language: Translate['language']): string {
  if (language === 'zh') return `${now.getMonth() + 1}月1日–${now.getDate()}日`;
  const day = dayMonth('en', now);
  return now.getDate() === 1 ? day : `1–${day}`;
}

/** Pipe production this month: pipes and kg in bundles made from the 1st (corrected values; opening bundles aren't made). */
export const monthPipes = (bundles: readonly InventoryBundle[], now: Date): Today => pipeMakingToday(bundles, monthToDate(now));
/** CR production this month: coils finished on the cold rolling mill from the 1st, with their weight after rolling. */
export const monthRolled = (runs: readonly RollingRun[], now: Date): Today => rollingToday(runs, monthToDate(now));

// ---- Text ------------------------------------------------------------------------------------------------------------

/** kg as the process screens show it ("7,980.5"). */
export const kgText = (kgMilli: number) => formatMilli(kgMilli);

/** "3,120": a count with thousands grouped. */
export const countGroup = (n: number) => formatMilli(n * 1000);

/** "4 coils", "25 strips", "46 bundles". */
export function unitText(unit: StockUnit, n: number, t: Translate = english): string {
  return countText(t, unit === 'coil' ? 'analytics.coils' : unit === 'strip' ? 'pipe.strips' : 'pipe.bundles', n);
}

/** "17 coils · 29 strips · 46 bundles". */
export const totalCounts = (total: StockTotal, t: Translate = english) =>
  [unitText('coil', total.coils, t), unitText('strip', total.strips, t), unitText('bundle', total.bundles, t)].join(' · ');
