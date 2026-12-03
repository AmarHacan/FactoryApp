import { canAnyView, type Access } from '../access/access-logic.ts';
import { ACCESS_CATALOG } from '../access/catalog.ts';
import { decimals, gaugeRange } from '../gauges/gauges-logic.ts';
import { mm, moldLabel } from '../molds/molds-logic.ts';
import { formatShortDate } from '../receiving/services/receiving-format.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';
import { hhmm } from '../washing/washing-math.ts';
import { factoryDate } from '../../lib/factory-time.ts';

/**
 * Pure rules for the Pipe making operator screens (docs/35 FR-PIP-002, 004, 004a, 016c, 019, 024, 027, 029, 041;
 * FR-USR-010 landing; unit-tested in pipe-making.test.mjs). Weights stay decimal strings as the database returns them
 * and are summed in grams (slitting-math), so "loaded − in bundles = left" is exact. The database checks every rule
 * again (load_pipe_strip, start_pipe_run, unload_pipe_strip, remove_pipe_strip; PROP-021).
 */

export interface PipeMachine {
  id: string;
  name: string;
  isActive: boolean;
  mold: { id: string; code: string; widthMm: string | null; lengthMm: string | null; stripWidthMm: string } | null;
  gauge: { id: string; name: string; fromMm: string; toMm: string } | null;
}

/** A strip in the machine's open run (not removed, not closed). */
export interface RunStrip {
  id: string;
  stripId: string;
  code: string;
  seq: number;
  startKg: string;
  usedKg: string;
  wasteKg: string;
  loadedAt: string;
  /** Still loaded from an earlier process (FR-PIP-029): when that process ended. */
  leftoverSince: string | null;
  /** Opening stock (docs/39 FR-OPN-011): shows the Opening tag. */
  isOpening?: boolean;
}

export interface OpenRun {
  id: string;
  status: 'waiting' | 'in_process';
  startedAt: string | null;
  strips: RunStrip[];
}

/** A strip left on the machine by a completed process, with no run yet (FR-PIP-029). */
export interface Leftover { stripId: string; code: string; leftKg: string; weightKg: string; since: string }

export interface Bundle { id: string; code: string; createdAt: string; pipes: number; weightKg: string }

/** One assigned machine with everything its card and screen show. */
export interface MachineDay {
  machine: PipeMachine;
  run: OpenRun | null;
  leftovers: Leftover[];
  /** Bundles saved on this machine today (factory day), newest first. */
  bundlesToday: Bundle[];
}

export interface ReadyStrip {
  id: string;
  code: string;
  thicknessMm: string;
  widthMm: string;
  leftKg: string;
  weightKg: string;
  /** The Small slitting date (YYYY-MM-DD). */
  slitOn: string;
  /** Unloaded or partly used: the machine it came back from (FR-PIP-029). */
  backFrom: string | null;
  /** Opening stock (docs/39 FR-OPN-011): no Small slitting date; the Opening tag shows instead. */
  isOpening?: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const kg = (milli: number) => formatMilli(milli);
const sum = (values: readonly string[]) => values.reduce((total, value) => total + storedToMilli(value), 0);

// ---- Landing (FR-USR-010, FR-PIP-016c; readings a and b, 1 Dec) ---------------------------------------------------

/**
 * True when the user lands on My machines instead of Home: not Admin, Pipe making is the only process they can view
 * (Molds, Gauges and Manage machines count as other processes), and they have Load strip. Used at sign-in and when
 * the app opens with a saved session, since both open Home.
 */
export function landsOnMyMachines(access: Access): boolean {
  if (access.isAdmin || !access.keys.has('pipe_making.load_strip')) return false;
  return ACCESS_CATALOG.every((process) => process.id === 'pipe_making' || !canAnyView(access, process.id));
}

// ---- Machine card -------------------------------------------------------------------------------------------------

export type MachineState = 'free' | 'waiting' | 'running';

/** Leftover from today's completion is "Still loaded" on a free machine (step 10); from an earlier day it waits (10a). */
export function machineState(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date()): MachineState {
  if (day.run) return day.run.status === 'in_process' ? 'running' : 'waiting';
  const today = factoryDate(now);
  return day.leftovers.some((left) => factoryDate(left.since) < today) ? 'waiting' : 'free';
}

/** "Free", "Loaded, waiting", "Running since 09:12"; "Since yesterday 22:40" (amber) after midnight (FR-PIP-010). */
export function statusLabel(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date()): { text: string; amber: boolean } {
  const state = machineState(day, now);
  if (state === 'free') return { text: 'Free', amber: false };
  if (state === 'waiting') return { text: 'Loaded, waiting', amber: false };
  const started = new Date(day.run?.startedAt ?? now);
  return factoryDate(started) < factoryDate(now)
    ? { text: `Since yesterday ${hhmm(started)}`, amber: true }
    : { text: `Running since ${hhmm(started)}`, amber: false };
}

/** "SQ-50 · 50 × 50 mm · 16 G 1.45–1.65 mm"; no gauge: the mold alone. */
export function setupLine(machine: Pick<PipeMachine, 'mold' | 'gauge'>): string {
  if (!machine.mold) return 'No mold';
  return [moldLabel(machine.mold), machine.gauge ? `${machine.gauge.name} ${gaugeRange(machine.gauge)}` : null].filter(Boolean).join(' · ');
}

export const noMoldLine = (name: string) => `No mold on ${name}. Ask your supervisor.`;
export const NO_MACHINE_TITLE = 'No machine assigned';
export const NO_MACHINE_BODY = 'Ask your supervisor to assign you to a machine. Then your machine and its ready strips appear here.';

/** "Today: 4 bundles · 180 pipes · 2,481 kg" or "Today: no process yet"; while running "No bundles yet" / "2 bundles · …". */
export function todayLine(day: Pick<MachineDay, 'run' | 'leftovers' | 'bundlesToday'>, now: Date = new Date()): string {
  const bundles = day.bundlesToday;
  const totals = `${plural(bundles.length, 'bundle')} · ${plural(bundles.reduce((n, b) => n + b.pipes, 0), 'pipe')} · ${kg(sum(bundles.map((b) => b.weightKg)))} kg`;
  if (machineState(day, now) === 'running') return bundles.length > 0 ? totals : 'No bundles yet';
  return bundles.length > 0 ? `Today: ${totals}` : 'Today: no process yet';
}

// ---- Weights (FR-PIP-027: one formula form everywhere) --------------------------------------------------------------

export interface Balance { loaded: number; inBundles: number; left: number }

/** Strips loaded − in bundles (− waste) = left, in grams. */
export function processBalance(strips: readonly Pick<RunStrip, 'startKg' | 'usedKg' | 'wasteKg'>[]): Balance {
  const loaded = sum(strips.map((strip) => strip.startKg));
  const inBundles = sum(strips.map((strip) => strip.usedKg));
  return { loaded, inBundles, left: loaded - inBundles - sum(strips.map((strip) => strip.wasteKg)) };
}

/** Running card, one line per strip: "CCC-A1 1,268 − 1,211 = 57" with the kg left ("used up" at 0). */
export function stripLine(strip: Pick<RunStrip, 'code' | 'startKg' | 'usedKg' | 'wasteKg'>): { text: string; left: string; usedUp: boolean } {
  const { loaded, inBundles, left } = processBalance([strip]);
  return { text: `${strip.code} ${kg(loaded)} − ${kg(inBundles)} = ${kg(left)}`, left: `${kg(left)} kg`, usedUp: left === 0 };
}

/** "Left in process: 2,594 − 1,211" with "1,383 kg". */
export function leftLine(strips: readonly Pick<RunStrip, 'startKg' | 'usedKg' | 'wasteKg'>[]): { text: string; left: string } {
  const { loaded, inBundles, left } = processBalance(strips);
  return { text: `Left in process: ${kg(loaded)} − ${kg(inBundles)}`, left: `${kg(left)} kg` };
}

/** A strip on a machine that hasn't started (FR-PIP-029, 041): what Start would use, in load order. */
export interface WaitingStrip { stripId: string; code: string; text: string; kg: string; leftMilli: number; leftover: boolean; isOpening: boolean }

export function waitingStrips(day: Pick<MachineDay, 'run' | 'leftovers'>): WaitingStrip[] {
  const fromYesterday = (code: string) => `${code} from yesterday · used first`;
  if (day.run?.status === 'waiting') {
    return [...day.run.strips].sort((a, b) => a.seq - b.seq).map((strip) => {
      const leftMilli = processBalance([strip]).left;
      const leftover = strip.leftoverSince !== null;
      const text = leftover ? fromYesterday(strip.code) : `${strip.code} loaded ${hhmm(new Date(strip.loadedAt))}`;
      return { stripId: strip.stripId, code: strip.code, text, kg: `${kg(leftMilli)} kg`, leftMilli, leftover, isOpening: strip.isOpening === true };
    });
  }
  if (day.run) return [];
  return day.leftovers.map((left) => {
    const leftMilli = storedToMilli(left.leftKg);
    return { stripId: left.stripId, code: left.code, text: fromYesterday(left.code), kg: `${kg(leftMilli)} kg`, leftMilli, leftover: true, isOpening: false };
  });
}

/** Free machine right after End & complete: "Still loaded: DDD-B1 · used first next process" (step 10). */
export function stillLoadedLines(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date()): { text: string; kg: string }[] {
  if (machineState(day, now) !== 'free') return [];
  return day.leftovers.map((left) => ({ text: `Still loaded: ${left.code} · used first next process`, kg: `${kg(storedToMilli(left.leftKg))} kg` }));
}

/** My machines card, second line (FR-PIP-016c). */
export function cardLoadLine(day: MachineDay, ready: readonly ReadyStrip[], now: Date = new Date()): string | null {
  if (!day.machine.mold) return noMoldLine(day.machine.name);
  const state = machineState(day, now);
  if (state === 'running') {
    const strips = day.run?.strips ?? [];
    return `${plural(strips.length, 'strip')} loaded · ${kg(processBalance(strips).left)} kg left in process`;
  }
  if (state === 'waiting') {
    const waiting = waitingStrips(day);
    return `${plural(waiting.length, 'strip')} loaded, waiting · ${kg(waiting.reduce((total, strip) => total + strip.leftMilli, 0))} kg`;
  }
  const mine = readyFor(day.machine, ready).shown;
  return `Ready strips: ${mine.length} · ${kg(sum(mine.map((strip) => strip.leftKg)))} kg (${mm(day.machine.mold.stripWidthMm)} mm)`;
}

// ---- Start and Unload (FR-PIP-041, 029) ----------------------------------------------------------------------------

/** Start shows with something loaded and no process running, for people with Start process. */
export const canShowStart = (state: MachineState, canStart: boolean) => state === 'waiting' && canStart;
/** Unload is offered until Start (FR-PIP-029), with Load strip. */
export const canShowUnload = (state: MachineState, canLoad: boolean) => state === 'waiting' && canLoad;

export const startedNotice = (machine: string, startedAt: string, strips: readonly string[]) =>
  `Process started on ${machine} at ${hhmm(new Date(startedAt))} with ${strips.join(', ')}.`;

export const unloadTitle = (strip: string) => `Unload ${strip}?`;
export function unloadBody(machine: string, strip: Pick<WaitingStrip, 'kg'>, last: boolean): string {
  const back = `${strip.kg} goes back to Ready strips. Any machine whose mold and gauge fit can load it.`;
  return last ? `${back} ${machine} is then free, and its mold and gauge can be changed.` : back;
}
export const unloadedNotice = (machine: string, strip: Pick<WaitingStrip, 'code' | 'kg'>) =>
  `${strip.code} unloaded from ${machine}: ${strip.kg} back in Ready strips.`;

/** Load toast (FR-PIP-004, 004a; steps 3, 6): waiting "… Tap Start when bundling begins."; running "(strip 2)". */
export const loadedNotice = (strip: string, machine: string, status: 'waiting' | 'in_process', seq: number) =>
  status === 'in_process' ? `${strip} loaded on ${machine} (strip ${seq}).` : `${strip} loaded on ${machine}. Tap Start when bundling begins.`;

// ---- Ready strips (FR-PIP-002, 019) --------------------------------------------------------------------------------

const sameMm = (a: string, b: string) => storedToMilli(a) === storedToMilli(b);
const within = (value: string, from: string, to: string) => {
  const v = storedToMilli(value);
  return v >= storedToMilli(from) && v <= storedToMilli(to);
};

/** Strips this machine can take: the mold's strip width and, with a gauge, its thickness range; oldest slit first. */
export function readyFor(machine: Pick<PipeMachine, 'mold' | 'gauge'>, strips: readonly ReadyStrip[]): { shown: ReadyStrip[]; hidden: number } {
  if (!machine.mold) return { shown: [], hidden: strips.length };
  const mold = machine.mold;
  const shown = strips
    .filter((strip) => sameMm(strip.widthMm, mold.stripWidthMm)
      && (!machine.gauge || within(strip.thicknessMm, machine.gauge.fromMm, machine.gauge.toMm)))
    .sort((a, b) => a.slitOn.localeCompare(b.slitOn) || a.code.localeCompare(b.code, undefined, { numeric: true }));
  return { shown, hidden: strips.length - shown.length };
}

export const matchesStrip = (strip: Pick<ReadyStrip, 'code'>, search: string) =>
  strip.code.toLowerCase().includes(search.trim().toLowerCase());

/** "Ready · 2 · 200 mm · 1.45–1.65 mm · 2 hidden · oldest first". */
export function readyHeader(machine: Pick<PipeMachine, 'mold' | 'gauge'>, count: number, hidden: number): string {
  return [`Ready · ${count}`, machine.mold ? `${mm(machine.mold.stripWidthMm)} mm` : null,
    machine.gauge ? gaugeRange(machine.gauge) : null, hidden > 0 ? `${hidden} hidden` : null, 'oldest first'].filter(Boolean).join(' · ');
}

/** Row: "Slit 20 Nov" or "Back from M3 · 73 of 1,326 kg" (nothing for an opening strip: the tag shows); size and kg left. */
export function readyRow(strip: ReadyStrip): { sub: string; size: string; kg: string } {
  const left = storedToMilli(strip.leftKg);
  const sub = strip.backFrom || left < storedToMilli(strip.weightKg)
    ? `${strip.backFrom ? `Back from ${strip.backFrom}` : 'Partly used'} · ${kg(left)} of ${kg(storedToMilli(strip.weightKg))} kg`
    : strip.isOpening ? '' : `Slit ${formatShortDate(strip.slitOn)}`;
  return { sub, size: `${decimals(strip.thicknessMm)} × ${mm(strip.widthMm)}`, kg: kg(left) };
}

export const noReadyLine = (machine: string) => `No more strips ready for ${machine} today.`;

/** Bundles today row: ID, time, pipes, kg (newest first). */
export const bundleRow = (bundle: Bundle) => ({ code: bundle.code, time: hhmm(new Date(bundle.createdAt)), pipes: String(bundle.pipes), kg: kg(storedToMilli(bundle.weightKg)) });
