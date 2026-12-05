import { decimals, gaugeRange } from '../gauges/gauges-logic.ts';
import { mm, moldLabel } from '../molds/molds-logic.ts';
import { formatShortDate } from '../receiving/services/receiving-format.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';
import { formatDuration, hhmm } from '../washing/washing-math.ts';
import { factoryDate } from '../../lib/factory-time.ts';

/**
 * Pure rules for the Pipe making operator screens (docs/35 FR-PIP-002, 004, 004a, 016c, 019, 024, 027, 029, 041;
 * unit-tested in pipe-making.test.mjs). Weights stay decimal strings as the database returns them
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

/** The gauge's standard weight per pipe and tolerance, copied onto the process at Start (FR-PIP-007, 032). */
export interface Standard { stdKg: string | null; minKg: string | null; maxKg: string | null }

export interface OpenRun extends Standard {
  id: string;
  status: 'waiting' | 'in_process';
  startedAt: string | null;
  startedBy: string | null;
  strips: RunStrip[];
  /** Every bundle of this process (it may have started yesterday), oldest first. */
  bundles: Bundle[];
}

/** A strip left on the machine by a completed process, with no run yet (FR-PIP-029). */
export interface Leftover { stripId: string; code: string; leftKg: string; weightKg: string; since: string }

export interface Bundle { id: string; code: string; createdAt: string; createdBy: string; pipes: number; weightKg: string }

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

const fromYesterday = (code: string) => `${code} from yesterday · used first`;

/** A strip left on the machine by an ended process (no run), in the WaitingStrip form. */
function leftoverStrip(left: MachineDay['leftovers'][number]): WaitingStrip {
  const leftMilli = storedToMilli(left.leftKg);
  return { stripId: left.stripId, code: left.code, text: fromYesterday(left.code), kg: `${kg(leftMilli)} kg`, leftMilli, leftover: true, isOpening: false };
}

/**
 * The strips listed as waiting. A leftover with no run is listed only once the machine is `waiting` (from the next
 * factory day); on the day its process ended it shows as "Still loaded" instead, never both (PIP-039).
 */
export function waitingStrips(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date()): WaitingStrip[] {
  if (day.run?.status === 'waiting') {
    return [...day.run.strips].sort((a, b) => a.seq - b.seq).map((strip) => {
      const leftMilli = processBalance([strip]).left;
      const leftover = strip.leftoverSince !== null;
      const text = leftover ? fromYesterday(strip.code) : `${strip.code} loaded ${hhmm(new Date(strip.loadedAt))}`;
      return { stripId: strip.stripId, code: strip.code, text, kg: `${kg(leftMilli)} kg`, leftMilli, leftover, isOpening: strip.isOpening === true };
    });
  }
  if (day.run || machineState(day, now) !== 'waiting') return [];
  return day.leftovers.map(leftoverStrip);
}

/**
 * What Unload can take (FR-PIP-029, PIP-039): the waiting strips, or on a Free machine its "Still loaded" strips
 * (unload_pipe_strip takes a carry-over strip with no run). Nothing while a process runs.
 */
export function unloadStrips(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date()): WaitingStrip[] {
  const state = machineState(day, now);
  if (state === 'free') return day.leftovers.map(leftoverStrip);
  return state === 'waiting' ? waitingStrips(day, now) : [];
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
    const waiting = waitingStrips(day, now);
    return `${plural(waiting.length, 'strip')} loaded, waiting · ${kg(waiting.reduce((total, strip) => total + strip.leftMilli, 0))} kg`;
  }
  const mine = readyFor(day.machine, ready).shown;
  return `Ready strips: ${mine.length} · ${kg(sum(mine.map((strip) => strip.leftKg)))} kg (${mm(day.machine.mold.stripWidthMm)} mm)`;
}

// ---- Start and Unload (FR-PIP-041, 029) ----------------------------------------------------------------------------

/** Start shows with something loaded and no process running, for people with Start process. */
export const canShowStart = (state: MachineState, canStart: boolean) => state === 'waiting' && canStart;
/** Unload is offered until Start (FR-PIP-029), and on a Free machine with a Still loaded strip (PIP-039), with Load strip. */
export const canShowUnload = (state: MachineState, canLoad: boolean) => state !== 'running' && canLoad;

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

// ---- Add bundle (FR-PIP-007, 014, 027, 028; flow step 5) -------------------------------------------------------------

const KG = /^\d+(\.\d{1,3})?$/;
/** kg typed by the user, in grams: null unless it is a number with at most 3 decimals (0 allowed). */
export const typedKg = (value: string): number | null => (KG.test(value.trim()) ? storedToMilli(value.trim()) : null);

export function pipesError(value: string): string | null {
  if (!value.trim()) return 'Enter the pipes';
  return /^\d+$/.test(value.trim()) && Number(value) > 0 ? null : 'Pipes must be a whole number above 0';
}

export function weightError(value: string, leftMilli: number): string | null {
  if (!value.trim()) return 'Enter the weight';
  const milli = typedKg(value);
  if (milli === null || milli === 0) return 'Weight must be above 0, at most 3 decimals';
  return milli > leftMilli ? `Only ${kg(leftMilli)} kg left in the process. Load another strip first.` : null;
}

export type ToleranceState = 'within' | 'below' | 'above';

/** Weight per pipe against the process's standard (rounded to 3 decimals, as the database does); null without one. */
export function perPipeCheck(weightMilli: number, pipes: number, standard: Standard): {
  formula: string; value: string; guide: string; state: ToleranceState; message: string | null;
} | null {
  if (!standard.stdKg || pipes <= 0 || weightMilli <= 0) return null;
  const per = Math.round(weightMilli / pipes);
  const min = standard.minKg ? storedToMilli(standard.minKg) : null;
  const max = standard.maxKg ? storedToMilli(standard.maxKg) : null;
  const state: ToleranceState = min !== null && per < min ? 'below' : max !== null && per > max ? 'above' : 'within';
  const tolerance = min !== null || max !== null ? ` · tolerance ${min !== null ? kg(min) : '…'}–${max !== null ? kg(max) : '…'} kg` : '';
  return {
    formula: `Per pipe: ${kg(weightMilli)} ÷ ${pipes}`,
    value: `${kg(per)} kg`,
    guide: `Standard ${kg(storedToMilli(standard.stdKg))} kg${tolerance}`,
    state,
    message: state === 'below' ? `Below tolerance: ${kg(per)} kg per pipe, limit ${kg(min ?? 0)}`
      : state === 'above' ? `Above tolerance: ${kg(per)} kg per pipe, limit ${kg(max ?? 0)}` : null,
  };
}

/** "1,268 − 660 = 608 kg": the process after this bundle (loaded − in bundles = left). */
export function afterBundleLine(strips: readonly Pick<RunStrip, 'startKg' | 'usedKg' | 'wasteKg'>[], weightMilli: number): string {
  const { loaded, inBundles, left } = processBalance(strips);
  return `${kg(loaded)} − ${kg(inBundles + weightMilli)} = ${kg(left - weightMilli)} kg`;
}

/** The ID the next bundle gets: DDMMYY of the factory day, then the day's next number (display only). */
export function nextBundleCode(lastNo: number, now: Date = new Date()): string {
  const [year = '', month = '', day = ''] = factoryDate(now).split('-');
  return `${day}${month}${year.slice(2)}-${lastNo + 1}`;
}

export const bundleSavedNotice = (code: string, pipes: number, weightMilli: number) =>
  `Bundle ${code} saved to inventory: ${plural(pipes, 'pipe')} · ${kg(weightMilli)} kg.`;

// ---- End & complete (FR-PIP-008, 009, 011–013, 015, 029; flow steps 8, 9) ----------------------------------------------

export const REJECT_REASONS = ['Dent', 'Weld', 'Size', 'Other'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
export const NOTE_MAX = 200;

export interface CompleteForm { waste: string; rejected: string; reason: RejectReason | null; note: string; reference: string; remarks: string }
export const emptyCompleteForm = (): CompleteForm => ({ waste: '', rejected: '', reason: null, note: '', reference: '', remarks: '' });
export const formTouched = (form: CompleteForm) =>
  form.reason !== null || [form.waste, form.rejected, form.note, form.reference, form.remarks].some((value) => value.trim() !== '');

const rejectedCount = (form: CompleteForm) => (form.rejected.trim() ? Number(form.rejected.trim()) : 0);

/** The first problem, used as the button label; null when the form can be reviewed. */
export function completeProblem(form: CompleteForm, leftMilli: number): string | null {
  if (!form.waste.trim()) return 'Enter the waste weight (0 if none)';
  const waste = typedKg(form.waste);
  if (waste === null) return 'Waste: a number, at most 3 decimals';
  if (waste > leftMilli) return `Only ${kg(leftMilli)} kg left in the process`;
  if (form.rejected.trim() && !/^\d+$/.test(form.rejected.trim())) return 'Rejected pipes: a whole number';
  if (rejectedCount(form) > 0) {
    if (!form.reason) return 'Choose a reason for the rejected pipes';
    if (form.reason === 'Other' && !form.note.trim()) return 'Describe the reason';
  }
  if (form.note.trim().length > NOTE_MAX) return `Keep the note to ${NOTE_MAX} characters`;
  return null;
}

/** Waste is taken from the open strips, last loaded first; what is left stays loaded on the machine (FR-PIP-029). */
export function staysLoaded(strips: readonly RunStrip[], wasteMilli: number): { code: string; text: string; leftMilli: number }[] {
  let rest = wasteMilli;
  const lines: { code: string; text: string; leftMilli: number; seq: number }[] = [];
  for (const strip of [...strips].sort((a, b) => b.seq - a.seq)) {
    const left = processBalance([strip]).left;
    if (left <= 0) continue;
    const take = Math.min(rest, left);
    rest -= take;
    if (left - take > 0) lines.push({ code: strip.code, text: `${strip.code} ${kg(left)} − ${kg(take)} = ${kg(left - take)} kg`, leftMilli: left - take, seq: strip.seq });
  }
  return lines.sort((a, b) => a.seq - b.seq).map(({ code, text, leftMilli }) => ({ code, text, leftMilli }));
}

/** End & complete summary (step 8) and the check rows (step 9). */
export function completeSummary(machine: Pick<PipeMachine, 'name' | 'mold'>, run: OpenRun, now: Date = new Date()) {
  const started = new Date(run.startedAt ?? now);
  const took = formatDuration(now.getTime() - started.getTime());
  const balance = processBalance(run.strips);
  const pipes = run.bundles.reduce((n, b) => n + b.pipes, 0);
  const bundleKg = sum(run.bundles.map((b) => b.weightKg));
  const ordered = [...run.strips].sort((a, b) => a.seq - b.seq);
  const first = run.bundles[0]?.code ?? '';
  const last = run.bundles[run.bundles.length - 1]?.code ?? '';
  return {
    machine: [machine.name, machine.mold ? moldLabel(machine.mold) : null].filter(Boolean).join(' · '),
    running: `${hhmm(started)} → now · ${took}`,
    time: `${hhmm(started)}–${hhmm(now)} · ${took}`,
    strips: `${ordered.map((strip) => strip.code).join(', ')} · ${kg(balance.loaded)} kg`,
    stripCount: `${ordered.length} · ${kg(balance.loaded)} kg`,
    bundles: `${run.bundles.length} · ${plural(pipes, 'pipe')} · ${kg(bundleKg)} kg`,
    bundleRange: run.bundles.length === 0 ? 'None' : first === last ? first : `${first} … ${last}`,
    pipes: `${pipes} · ${kg(bundleKg)} kg`,
    left: `${kg(balance.loaded)} − ${kg(balance.inBundles)} = ${kg(balance.left)} kg`,
    leftMilli: balance.left,
    bundleCount: run.bundles.length,
    pipeCount: pipes,
  };
}

export function rejectedLine(form: CompleteForm): string {
  const n = rejectedCount(form);
  if (n === 0) return 'None';
  return `${plural(n, 'pipe')} · ${form.reason === 'Other' ? `Other: ${form.note.trim()}` : form.reason ?? ''}`;
}

export const COMPLETE_WARNING = 'Waste and rejects can’t be edited after completing. Bundles are already in inventory.';
export const completedNotice = (machine: string, bundles: number, pipes: number) =>
  `Process on ${machine} completed: ${plural(bundles, 'bundle')} · ${plural(pipes, 'pipe')} in inventory.`;

/** Cancel process (FR-PIP-008): only with no bundle; strips loaded in it go back, a leftover stays on the machine. */
export const cancelTitle = (machine: string) => `Cancel the process on ${machine}?`;
/** The dialog's buttons (PM, 3 Dec): keep it, or cancel it. */
export const CANCEL_ACTIONS = { keep: 'Keep process', cancel: 'Cancel process' } as const;
export function cancelBody(machine: string, strips: readonly RunStrip[]): string {
  const back = strips.filter((strip) => !strip.leftoverSince).map((strip) => strip.code);
  const stay = strips.filter((strip) => strip.leftoverSince).map((strip) => strip.code);
  return [back.length > 0 ? `${back.join(', ')} ${back.length === 1 ? 'goes' : 'go'} back to Ready strips.` : null,
    stay.length > 0 ? `${stay.join(', ')} ${stay.length === 1 ? 'stays' : 'stay'} loaded on ${machine}.` : null,
    'No bundle was saved.'].filter(Boolean).join(' ');
}
export const cancelledNotice = (machine: string) => `Process on ${machine} cancelled.`;

// ---- Supervision (FR-PIP-001, 002, 006, 016, 016a, 016b, 042; flow steps 12–15) ---------------------------------------

/** First and last name of people in pipe records (list_pipe_people, PROP-022). */
export interface PipePerson { userId: string; firstName: string | null; lastName: string | null }
export type People = ReadonlyMap<string, PipePerson>;

/** "Kashif" (first name), else the last name, else "—" when the name can't be read. */
export function whoName(people: People, userId: string | null | undefined): string {
  const person = userId ? people.get(userId) : undefined;
  return person?.firstName?.trim() || person?.lastName?.trim() || '—';
}

/**
 * Pipe making tabs (FR-PIP-001, revised 5 Dec; PIP-035, V3 "one process for every user"), in this order, each with its
 * view: My machines (opens by default), Ready strips (with the My machines view, beside another tab only: a role with
 * just My machines sees the cards with no tab bar), On machine and Inventory.
 */
export type PipeTab = 'machines' | 'ready' | 'on_machine' | 'inventory';
export const TAB_LABELS: Record<PipeTab, string> = { machines: 'My machines', ready: 'Ready strips', on_machine: 'On machine', inventory: 'Inventory' };

export function pipeTabs(has: (key: string) => boolean): PipeTab[] {
  const mine = has('pipe_making.my_machines');
  const onMachine = has('pipe_making.on_machine');
  const inventory = has('pipe_making.inventory');
  const tabs: PipeTab[] = [];
  if (mine) tabs.push('machines');
  if (mine && (onMachine || inventory)) tabs.push('ready');
  if (onMachine) tabs.push('on_machine');
  if (inventory) tabs.push('inventory');
  return tabs;
}

/** The picked tab while the person can see it, else their first tab (My machines when they have it). */
export function pipeTab(tabs: readonly PipeTab[], picked: PipeTab): PipeTab | null {
  return tabs.includes(picked) ? picked : tabs[0] ?? null;
}

/** Ready strips for supervision (FR-PIP-002): all of them, newest first; "No machine for {w} mm" when no active machine's mold takes the width. */
export function supervisionReady(strips: readonly ReadyStrip[], machines: readonly Pick<PipeMachine, 'isActive' | 'mold'>[]) {
  const widths = machines.filter((machine) => machine.isActive && machine.mold).map((machine) => storedToMilli(machine.mold?.stripWidthMm ?? '0'));
  return [...strips]
    .sort((a, b) => b.slitOn.localeCompare(a.slitOn) || b.code.localeCompare(a.code, undefined, { numeric: true }))
    .map((strip) => ({ strip, noMachine: widths.includes(storedToMilli(strip.widthMm)) ? null : `No machine for ${mm(strip.widthMm)} mm` }));
}

/** On machine (FR-PIP-006): running processes, longest running first. */
export function runningDays(days: readonly MachineDay[]): MachineDay[] {
  return days.filter((day) => day.run?.status === 'in_process')
    .sort((a, b) => (a.run?.startedAt ?? '').localeCompare(b.run?.startedAt ?? ''));
}

/** "M3 · 2 strips"; "Worker C · SQ-50 · since 09:12"; running time; kg loaded. */
export function onMachineRow(day: MachineDay, people: People, now: Date = new Date()) {
  const run = day.run;
  const started = new Date(run?.startedAt ?? now);
  const strips = run?.strips ?? [];
  return {
    title: `${day.machine.name} · ${plural(strips.length, 'strip')}`,
    sub: [whoName(people, run?.startedBy), day.machine.mold?.code ?? null, `since ${hhmm(started)}`].filter(Boolean).join(' · '),
    running: formatDuration(now.getTime() - started.getTime()),
    kg: kg(processBalance(strips).loaded),
  };
}

/** Process detail, the line under the setup (step 12a): "3 bundles · 128 pipes · 1,761 kg · started by Worker C". */
export function runTotalsLine(run: OpenRun, people: People): string {
  const pipes = run.bundles.reduce((n, b) => n + b.pipes, 0);
  const totals = run.bundles.length > 0
    ? `${plural(run.bundles.length, 'bundle')} · ${plural(pipes, 'pipe')} · ${kg(sum(run.bundles.map((b) => b.weightKg)))} kg`
    : 'No bundles yet';
  return `${totals} · started by ${whoName(people, run.startedBy)}`;
}

/** Bundle row with who added it: "10:40 · Kashif". */
export const bundleWhen = (bundle: Bundle, people: People) => `${hhmm(new Date(bundle.createdAt))} · ${whoName(people, bundle.createdBy)}`;

/**
 * A bundle in Inventory (FR-PIP-016) with its process. An opening bundle (docs/39 FR-OPN-007) has no process: its mold,
 * gauge and standard are its own copies, and its rows show the Opening tag instead of a machine (FR-OPN-011).
 */
export interface InventoryBundle extends Bundle {
  perPipeKg: string;
  tolerance: ToleranceState | null;
  corrected: boolean;
  isOpening: boolean;
  runId: string | null;
  runStatus: 'in_process' | 'finished' | 'cancelled' | null;
  machine: string | null;
  moldId: string | null;
  moldCode: string | null;
  moldWidthMm: string | null;
  moldLengthMm: string | null;
  gaugeId: string | null;
  gaugeName: string | null;
  standard: Standard;
}

export function matchesBundle(bundle: Pick<InventoryBundle, 'code' | 'machine'>, search: string): boolean {
  const q = search.trim().toLowerCase();
  return !q || bundle.code.toLowerCase().includes(q) || (bundle.machine ?? '').toLowerCase().includes(q);
}

/** Inventory row (step 13): tag Below / Above / Corrected; "M2 · SQ-40 · 18:30" (+ "· 9.9 kg/pipe" outside tolerance); no machine beside the Opening tag. */
export function inventoryRow(bundle: InventoryBundle) {
  const outside = bundle.tolerance === 'below' || bundle.tolerance === 'above';
  return {
    tag: bundle.tolerance === 'below' ? 'Below' : bundle.tolerance === 'above' ? 'Above' : null,
    corrected: bundle.corrected,
    sub: [bundle.isOpening ? null : bundle.machine ?? 'Opening', bundle.moldCode, hhmm(new Date(bundle.createdAt)),
      outside ? `${kg(storedToMilli(bundle.perPipeKg))} kg/pipe` : null].filter(Boolean).join(' · '),
    pipes: String(bundle.pipes),
    kg: kg(storedToMilli(bundle.weightKg)),
  };
}

/** "8 bundles · 330 pipes · 4,432 kg": the totals of these bundles. */
export const bundleTotals = (bundles: readonly InventoryBundle[]) =>
  `${plural(bundles.length, 'bundle')} · ${plural(bundles.reduce((n, b) => n + b.pipes, 0), 'pipe')} · ${kg(sum(bundles.map((b) => b.weightKg)))} kg`;

/** Inventory footer (step 13): the whole inventory. */
export const inventoryFooter = (bundles: readonly InventoryBundle[]) => `${bundleTotals(bundles)}. Tap a size to see its bundles.`;

/** One pipe size and gauge in Inventory (FR-PIP-016 revised 4 Dec; steps 13, 13a): its bundles, newest first. */
export interface InventorySize {
  key: string;
  /** "SQ-50 · 16 G" (or "SQ-50 · no gauge"). */
  title: string;
  /** The newest bundle: its process's mold size and gauge standard head the size screen. */
  latest: InventoryBundle;
  bundles: InventoryBundle[];
}

/** The size a bundle belongs to: its process's mold and gauge. */
export const sizeKey = (bundle: Pick<InventoryBundle, 'moldId' | 'gaugeId'>) => `${bundle.moldId ?? ''}:${bundle.gaugeId ?? ''}`;
const sizeTitle = (bundle: Pick<InventoryBundle, 'moldCode' | 'gaugeName'>) => `${bundle.moldCode ?? 'No mold'} · ${bundle.gaugeName ?? 'no gauge'}`;
const byText = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Step 13: one row per mold · gauge, by mold code then gauge (no gauge last). Keeps the bundles' order (newest first). */
export function inventorySizes(bundles: readonly InventoryBundle[]): InventorySize[] {
  const sizes = new Map<string, InventorySize>();
  for (const bundle of bundles) {
    const key = sizeKey(bundle);
    const size = sizes.get(key) ?? { key, title: sizeTitle(bundle), latest: bundle, bundles: [] };
    size.bundles.push(bundle);
    sizes.set(key, size);
  }
  return [...sizes.values()].sort((a, b) => {
    const [x, y] = [a.latest, b.latest];
    return byText(x.moldCode ?? '', y.moldCode ?? '') || (x.gaugeName === null ? 1 : 0) - (y.gaugeName === null ? 1 : 0)
      || byText(x.gaugeName ?? '', y.gaugeName ?? '');
  });
}

const outsideCounts = (bundles: readonly InventoryBundle[]) => ({
  above: bundles.filter((b) => b.tolerance === 'above').length,
  below: bundles.filter((b) => b.tolerance === 'below').length,
});

/** Step 13 row: "6 bundles", then "1 above" (red) and "1 below" (yellow) only when more than 0; pipes and kg. */
export function sizeRow(size: InventorySize) {
  const { above, below } = outsideCounts(size.bundles);
  return {
    count: plural(size.bundles.length, 'bundle'),
    above: above > 0 ? `${above} above` : null,
    below: below > 0 ? `${below} below` : null,
    pipes: String(size.bundles.reduce((n, b) => n + b.pipes, 0)),
    kg: kg(sum(size.bundles.map((b) => b.weightKg))),
  };
}

/** Step 13a, top card: "SQ-50 · 50 × 50 mm · 16 G"; totals; "Per pipe: standard 13.75 kg · tolerance 13.4–14.1 kg" (the newest process's copy). */
export function sizeCard(size: InventorySize) {
  const { latest } = size;
  const mold = latest.moldCode ? moldLabel({ code: latest.moldCode, widthMm: latest.moldWidthMm, lengthMm: latest.moldLengthMm }) : 'No mold';
  const { stdKg, minKg, maxKg } = latest.standard;
  const tolerance = minKg || maxKg ? ` · tolerance ${minKg ? kg(storedToMilli(minKg)) : '…'}–${maxKg ? kg(storedToMilli(maxKg)) : '…'} kg` : '';
  return {
    size: `${mold} · ${latest.gaugeName ?? 'no gauge'}`,
    totals: bundleTotals(size.bundles),
    standard: stdKg ? `Per pipe: standard ${kg(storedToMilli(stdKg))} kg${tolerance}` : null,
    footer: [maxKg ? `Red: above ${kg(storedToMilli(maxKg))} kg per pipe.` : null, minKg ? `Yellow: below ${kg(storedToMilli(minKg))}.` : null]
      .filter(Boolean).join(' ') || null,
  };
}

/** Step 13a row: "271126-5 · Above" (whole row red; Below: yellow); "M3 · 27 Nov 16:20 · 14.3 kg/pipe"; pipes; kg. */
export function sizeBundleRow(bundle: InventoryBundle) {
  const tone = bundle.tolerance === 'above' || bundle.tolerance === 'below' ? bundle.tolerance : null;
  return {
    id: tone ? `${bundle.code} · ${tone === 'above' ? 'Above' : 'Below'}` : bundle.code,
    tone,
    corrected: bundle.corrected,
    sub: [bundle.isOpening ? null : bundle.machine ?? 'Opening', dayTime(bundle.createdAt), `${kg(storedToMilli(bundle.perPipeKg))} kg/pipe`]
      .filter(Boolean).join(' · '),
    pipes: String(bundle.pipes),
    kg: kg(storedToMilli(bundle.weightKg)),
  };
}

export interface Correction { at: string; by: string; oldPipes: number; newPipes: number; oldKg: string; newKg: string; reason: string }

/** Bundle detail (step 15) with where a correction is booked: the running process's weight left, or the completed waste. */
export interface BundleDetail extends InventoryBundle {
  corrections: Correction[];
  /** Running process: weight left in it (grams). */
  leftMilli: number | null;
  /** Completed process: its waste (grams). */
  wasteMilli: number | null;
}

const dayTime = (at: string) => `${formatShortDate(factoryDate(at))} ${hhmm(new Date(at))}`;

/** History, newest first: corrections, then the original save (FR-PIP-016b). */
export function bundleHistory(bundle: BundleDetail, people: People): { title: string; sub: string }[] {
  const changes = [...bundle.corrections].sort((a, b) => b.at.localeCompare(a.at)).map((c) => {
    const parts = [c.oldPipes !== c.newPipes ? `pipes ${c.oldPipes} → ${c.newPipes}` : null,
      storedToMilli(c.oldKg) !== storedToMilli(c.newKg) ? `weight ${kg(storedToMilli(c.oldKg))} → ${kg(storedToMilli(c.newKg))} kg` : null];
    return { title: `Corrected ${parts.filter(Boolean).join(', ')}`, sub: `${dayTime(c.at)} · ${whoName(people, c.by)} · “${c.reason}”` };
  });
  const first = [...bundle.corrections].sort((a, b) => a.at.localeCompare(b.at))[0];
  const savedPipes = first ? first.oldPipes : bundle.pipes;
  const savedKg = first ? first.oldKg : bundle.weightKg;
  return [...changes, { title: `Saved ${plural(savedPipes, 'pipe')} · ${kg(storedToMilli(savedKg))} kg`, sub: `${dayTime(bundle.createdAt)} · ${whoName(people, bundle.createdBy)}` }];
}

/** "M1 · RT-4060 · 16 G · saved 18:10 by Worker A · process running". */
export function bundleHeadLine(bundle: BundleDetail, people: People): string {
  const state = bundle.runStatus === 'in_process' ? 'process running' : bundle.runStatus === 'finished' ? 'process completed' : null;
  return [bundle.machine ?? 'Opening', bundle.moldCode, bundle.gaugeName, `saved ${hhmm(new Date(bundle.createdAt))} by ${whoName(people, bundle.createdBy)}`, state]
    .filter(Boolean).join(' · ');
}

/** Correct bundle (FR-PIP-016a; step 14): the first problem, or null when it can be saved. */
export function correctionProblem(bundle: BundleDetail, pipes: string, weight: string, reason: string): string | null {
  const pipesProblem = pipesError(pipes);
  if (pipesProblem) return pipesProblem;
  const milli = typedKg(weight);
  if (milli === null || milli === 0) return 'Weight must be above 0, at most 3 decimals';
  if (Number(pipes) === bundle.pipes && milli === storedToMilli(bundle.weightKg)) return 'Change the pipes or the weight';
  const effect = correctionEffect(bundle, milli);
  if (effect.refused) return effect.refused;
  if (!reason.trim()) return 'Give a reason';
  if (reason.trim().length > NOTE_MAX) return `Keep the reason to ${NOTE_MAX} characters`;
  return null;
}

/**
 * Where the weight change goes: Left in process while running, the waste after completion (refused below 0). An opening
 * bundle has no process, so only the bundle changes (docs/39 decision 5 Dec).
 */
export function correctionEffect(bundle: BundleDetail, newMilli: number): { label: string; text: string; value: string; refused: string | null } {
  if (!bundle.runId) return { label: 'Opening stock', text: 'No process, only this bundle changes', value: '', refused: null };
  const delta = newMilli - storedToMilli(bundle.weightKg);
  const where = bundle.machine ?? 'the machine';
  if (bundle.runStatus === 'in_process' && bundle.leftMilli !== null) {
    const after = bundle.leftMilli - delta;
    return {
      label: `Left in process on ${where}`,
      text: delta === 0 ? 'Weight unchanged, so no change' : `${kg(bundle.leftMilli)} ${delta > 0 ? '−' : '+'} ${kg(Math.abs(delta))}`,
      value: `${kg(after)} kg`,
      refused: after < 0 ? `Only ${kg(bundle.leftMilli)} kg left in the process` : null,
    };
  }
  const waste = bundle.wasteMilli ?? 0;
  const after = waste - delta;
  return {
    label: 'Waste on this process',
    text: delta === 0 ? 'Weight unchanged, so no change' : `${kg(waste)} ${delta > 0 ? '−' : '+'} ${kg(Math.abs(delta))}`,
    value: `${kg(after)} kg`,
    refused: after < 0 ? `Waste would go below 0: only ${kg(waste)} kg waste on this process` : null,
  };
}

export const correctedNotice = (code: string, pipes: number, weightMilli: number) =>
  `${code} corrected: ${plural(pipes, 'pipe')} · ${kg(weightMilli)} kg.`;

/** Bundle detail rows (step 15): "M1 · RT-4060 · 16 G"; "438 kg · 14.13 kg/pipe ✓" (or "· below" / "· above"). */
export const bundleSetup = (bundle: Pick<InventoryBundle, 'machine' | 'moldCode' | 'gaugeName'>) =>
  [bundle.machine ?? 'Opening', bundle.moldCode, bundle.gaugeName].filter(Boolean).join(' · ');
export function bundleWeightLine(bundle: Pick<InventoryBundle, 'weightKg' | 'perPipeKg' | 'tolerance'>): string {
  const mark = bundle.tolerance === 'within' ? ' ✓' : bundle.tolerance ? ` · ${bundle.tolerance}` : '';
  return `${kg(storedToMilli(bundle.weightKg))} kg · ${kg(storedToMilli(bundle.perPipeKg))} kg/pipe${mark}`;
}
