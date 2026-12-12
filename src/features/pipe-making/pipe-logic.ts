import { decimals, gaugeRange } from '../gauges/gauges-logic.ts';
import { mm, moldLabel } from '../molds/molds-logic.ts';
import { formatShortDate } from '../receiving/services/receiving-format.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';
import { formatDuration, hhmm } from '../washing/washing-math.ts';
import { factoryDate } from '../../lib/factory-time.ts';
import { countText, english, type TextKey, type Translate } from '../../i18n/text.ts';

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

/** "{n} bundles" etc. in the app language (LNG-001); every text helper below takes `t`, English by default. */
const bundlesText = (t: Translate, n: number) => countText(t, 'pipe.bundles', n);
const pipesText = (t: Translate, n: number) => countText(t, 'pipe.pipes', n);
const stripsText = (t: Translate, n: number) => countText(t, 'pipe.strips', n);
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
export function statusLabel(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date(), t: Translate = english): { text: string; amber: boolean } {
  const state = machineState(day, now);
  if (state === 'free') return { text: t('pipe.status.free'), amber: false };
  if (state === 'waiting') return { text: t('pipe.status.waiting'), amber: false };
  const started = new Date(day.run?.startedAt ?? now);
  return factoryDate(started) < factoryDate(now)
    ? { text: t('pipe.status.sinceYesterday', { time: hhmm(started) }), amber: true }
    : { text: t('pipe.status.running', { time: hhmm(started) }), amber: false };
}

/** "SQ-50 · 50 × 50 mm · 16 G 1.45–1.65 mm"; no gauge: the mold alone. */
export function setupLine(machine: Pick<PipeMachine, 'mold' | 'gauge'>, t: Translate = english): string {
  if (!machine.mold) return t('pipe.noMold');
  return [moldLabel(machine.mold), machine.gauge ? `${machine.gauge.name} ${gaugeRange(machine.gauge)}` : null].filter(Boolean).join(' · ');
}

export const noMoldLine = (name: string, t: Translate = english) => t('pipe.noMoldOn', { name });
/** Names of the "no machine" message in the text files. */
export const NO_MACHINE_TITLE: TextKey = 'pipe.noMachine.title';
export const NO_MACHINE_BODY: TextKey = 'pipe.noMachine.body';

/** "Today: 4 bundles · 180 pipes · 2,481 kg" or "Today: no process yet"; while running "No bundles yet" / "2 bundles · …". */
export function todayLine(day: Pick<MachineDay, 'run' | 'leftovers' | 'bundlesToday'>, now: Date = new Date(), t: Translate = english): string {
  const bundles = day.bundlesToday;
  const totals = totalsText(bundles, t);
  if (machineState(day, now) === 'running') return bundles.length > 0 ? totals : t('pipe.today.noBundles');
  return bundles.length > 0 ? t('pipe.today.line', { totals }) : t('pipe.today.none');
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
export function leftLine(strips: readonly Pick<RunStrip, 'startKg' | 'usedKg' | 'wasteKg'>[], t: Translate = english): { text: string; left: string } {
  const { loaded, inBundles, left } = processBalance(strips);
  return { text: t('pipe.leftInProcess', { loaded: kg(loaded), used: kg(inBundles) }), left: `${kg(left)} kg` };
}

/** A strip on a machine that hasn't started (FR-PIP-029, 041): what Start would use, in load order. */
export interface WaitingStrip { stripId: string; code: string; text: string; kg: string; leftMilli: number; leftover: boolean; isOpening: boolean }

const fromYesterday = (code: string, t: Translate) => t('pipe.fromYesterday', { code });

/** A strip left on the machine by an ended process (no run), in the WaitingStrip form. */
function leftoverStrip(left: MachineDay['leftovers'][number], t: Translate): WaitingStrip {
  const leftMilli = storedToMilli(left.leftKg);
  return { stripId: left.stripId, code: left.code, text: fromYesterday(left.code, t), kg: `${kg(leftMilli)} kg`, leftMilli, leftover: true, isOpening: false };
}

/**
 * The strips listed as waiting. A leftover with no run is listed only once the machine is `waiting` (from the next
 * factory day); on the day its process ended it shows as "Still loaded" instead, never both (PIP-039).
 */
export function waitingStrips(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date(), t: Translate = english): WaitingStrip[] {
  if (day.run?.status === 'waiting') {
    return [...day.run.strips].sort((a, b) => a.seq - b.seq).map((strip) => {
      const leftMilli = processBalance([strip]).left;
      const leftover = strip.leftoverSince !== null;
      const text = leftover ? fromYesterday(strip.code, t) : t('pipe.loadedAt', { code: strip.code, time: hhmm(new Date(strip.loadedAt)) });
      return { stripId: strip.stripId, code: strip.code, text, kg: `${kg(leftMilli)} kg`, leftMilli, leftover, isOpening: strip.isOpening === true };
    });
  }
  if (day.run || machineState(day, now) !== 'waiting') return [];
  return day.leftovers.map((left) => leftoverStrip(left, t));
}

/**
 * What Unload can take (FR-PIP-029, PIP-039): the waiting strips, or on a Free machine its "Still loaded" strips
 * (unload_pipe_strip takes a carry-over strip with no run). Nothing while a process runs.
 */
export function unloadStrips(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date(), t: Translate = english): WaitingStrip[] {
  const state = machineState(day, now);
  if (state === 'free') return day.leftovers.map((left) => leftoverStrip(left, t));
  return state === 'waiting' ? waitingStrips(day, now, t) : [];
}

/** Free machine right after End & complete: "Still loaded: DDD-B1 · used first next process" (step 10). */
export function stillLoadedLines(day: Pick<MachineDay, 'run' | 'leftovers'>, now: Date = new Date(), t: Translate = english): { text: string; kg: string }[] {
  if (machineState(day, now) !== 'free') return [];
  return day.leftovers.map((left) => ({ text: t('pipe.stillLoaded', { code: left.code }), kg: `${kg(storedToMilli(left.leftKg))} kg` }));
}

/** My machines card, second line (FR-PIP-016c). */
export function cardLoadLine(day: MachineDay, ready: readonly ReadyStrip[], now: Date = new Date(), t: Translate = english): string | null {
  if (!day.machine.mold) return noMoldLine(day.machine.name, t);
  const state = machineState(day, now);
  if (state === 'running') {
    const strips = day.run?.strips ?? [];
    return t('pipe.card.running', { strips: stripsText(t, strips.length), kg: kg(processBalance(strips).left) });
  }
  if (state === 'waiting') {
    const waiting = waitingStrips(day, now, t);
    return t('pipe.card.waiting', { strips: stripsText(t, waiting.length), kg: kg(waiting.reduce((total, strip) => total + strip.leftMilli, 0)) });
  }
  const mine = readyFor(day.machine, ready).shown;
  return t('pipe.card.ready', { n: mine.length, kg: kg(sum(mine.map((strip) => strip.leftKg))), mm: mm(day.machine.mold.stripWidthMm) });
}

// ---- Start and Unload (FR-PIP-041, 029) ----------------------------------------------------------------------------

/** Start shows with something loaded and no process running, for people with Start process. */
export const canShowStart = (state: MachineState, canStart: boolean) => state === 'waiting' && canStart;
/** Unload is offered until Start (FR-PIP-029), and on a Free machine with a Still loaded strip (PIP-039), with Load strip. */
export const canShowUnload = (state: MachineState, canLoad: boolean) => state !== 'running' && canLoad;

export const startedNotice = (machine: string, startedAt: string, strips: readonly string[], t: Translate = english) =>
  t('pipe.started', { machine, time: hhmm(new Date(startedAt)), strips: strips.join(', ') });

export const unloadTitle = (strip: string, t: Translate = english) => t('pipe.unload.title', { strip });
export function unloadBody(machine: string, strip: Pick<WaitingStrip, 'kg'>, last: boolean, t: Translate = english): string {
  const back = t('pipe.unload.back', { kg: strip.kg });
  return last ? back + t('pipe.unload.last', { machine }) : back;
}
export const unloadedNotice = (machine: string, strip: Pick<WaitingStrip, 'code' | 'kg'>, t: Translate = english) =>
  t('pipe.unloaded', { code: strip.code, machine, kg: strip.kg });

/** Load toast (FR-PIP-004, 004a; steps 3, 6): waiting "… Tap Start when bundling begins."; running "(strip 2)". */
export const loadedNotice = (strip: string, machine: string, status: 'waiting' | 'in_process', seq: number, t: Translate = english) =>
  t(status === 'in_process' ? 'pipe.loaded.running' : 'pipe.loaded.waiting', { strip, machine, seq });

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
export function readyHeader(machine: Pick<PipeMachine, 'mold' | 'gauge'>, count: number, hidden: number, t: Translate = english): string {
  return [t('pipe.ready.count', { n: count }), machine.mold ? `${mm(machine.mold.stripWidthMm)} mm` : null,
    machine.gauge ? gaugeRange(machine.gauge) : null, hidden > 0 ? t('pipe.ready.hidden', { n: hidden }) : null, t('pipe.ready.oldest')]
    .filter(Boolean).join(' · ');
}

/** Row: "Slit 20 Nov" or "Back from M3 · 73 of 1,326 kg" (nothing for an opening strip: the tag shows); size and kg left. */
export function readyRow(strip: ReadyStrip, t: Translate = english): { sub: string; size: string; kg: string } {
  const left = storedToMilli(strip.leftKg);
  const sub = strip.backFrom || left < storedToMilli(strip.weightKg)
    ? t('pipe.ready.of', {
      prefix: strip.backFrom ? t('pipe.ready.backFrom', { machine: strip.backFrom }) : t('pipe.ready.partly'),
      left: kg(left), total: kg(storedToMilli(strip.weightKg)),
    })
    : strip.isOpening ? '' : t('slitting.slitDate', { date: formatShortDate(strip.slitOn, t.language) });
  return { sub, size: `${decimals(strip.thicknessMm)} × ${mm(strip.widthMm)}`, kg: kg(left) };
}

export const noReadyLine = (machine: string, t: Translate = english) => t('pipe.noReady', { machine });

/** Bundles today row: ID, time, pipes, kg (newest first). */
export const bundleRow = (bundle: Bundle) => ({ code: bundle.code, time: hhmm(new Date(bundle.createdAt)), pipes: String(bundle.pipes), kg: kg(storedToMilli(bundle.weightKg)) });

// ---- Add bundle (FR-PIP-007, 014, 027, 028; flow step 5) -------------------------------------------------------------

const KG = /^\d+(\.\d{1,3})?$/;
/** kg typed by the user, in grams: null unless it is a number with at most 3 decimals (0 allowed). */
export const typedKg = (value: string): number | null => (KG.test(value.trim()) ? storedToMilli(value.trim()) : null);

export function pipesError(value: string, t: Translate = english): string | null {
  if (!value.trim()) return t('pipe.error.pipesEnter');
  return /^\d+$/.test(value.trim()) && Number(value) > 0 ? null : t('pipe.error.pipesWhole');
}

export function weightError(value: string, leftMilli: number, t: Translate = english): string | null {
  if (!value.trim()) return t('pipe.error.weightEnter');
  const milli = typedKg(value);
  if (milli === null || milli === 0) return t('pipe.error.weight');
  return milli > leftMilli ? t('pipe.error.onlyLeft', { kg: kg(leftMilli) }) : null;
}

export type ToleranceState = 'within' | 'below' | 'above';

/** Weight per pipe against the process's standard (rounded to 3 decimals, as the database does); null without one. */
export function perPipeCheck(weightMilli: number, pipes: number, standard: Standard, t: Translate = english): {
  formula: string; value: string; guide: string; state: ToleranceState; message: string | null;
} | null {
  if (!standard.stdKg || pipes <= 0 || weightMilli <= 0) return null;
  const per = Math.round(weightMilli / pipes);
  const min = standard.minKg ? storedToMilli(standard.minKg) : null;
  const max = standard.maxKg ? storedToMilli(standard.maxKg) : null;
  const state: ToleranceState = min !== null && per < min ? 'below' : max !== null && per > max ? 'above' : 'within';
  const tolerance = toleranceText(min, max, t);
  return {
    formula: t('pipe.perPipe.formula', { kg: kg(weightMilli), pipes }),
    value: `${kg(per)} kg`,
    guide: t('pipe.perPipe.guide', { kg: kg(storedToMilli(standard.stdKg)), tolerance }),
    state,
    message: state === 'below' ? t('pipe.perPipe.below', { kg: kg(per), limit: kg(min ?? 0) })
      : state === 'above' ? t('pipe.perPipe.above', { kg: kg(per), limit: kg(max ?? 0) }) : null,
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

export const bundleSavedNotice = (code: string, pipes: number, weightMilli: number, t: Translate = english) =>
  t('pipe.bundleSaved', { code, pipes: pipesText(t, pipes), kg: kg(weightMilli) });

// ---- End & complete (FR-PIP-008, 009, 011–013, 015, 029; flow steps 8, 9) ----------------------------------------------

export const REJECT_REASONS = ['Dent', 'Weld', 'Size', 'Other'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
/** A reason's words on screen; the saved value stays the English name. */
export const reasonText = (reason: RejectReason, t: Translate = english) => t(`pipe.reason.${reason}`);
export const NOTE_MAX = 200;

export interface CompleteForm { waste: string; rejected: string; reason: RejectReason | null; note: string; reference: string; remarks: string }
export const emptyCompleteForm = (): CompleteForm => ({ waste: '', rejected: '', reason: null, note: '', reference: '', remarks: '' });
export const formTouched = (form: CompleteForm) =>
  form.reason !== null || [form.waste, form.rejected, form.note, form.reference, form.remarks].some((value) => value.trim() !== '');

const rejectedCount = (form: CompleteForm) => (form.rejected.trim() ? Number(form.rejected.trim()) : 0);

/** The first problem, used as the button label; null when the form can be reviewed. */
export function completeProblem(form: CompleteForm, leftMilli: number, t: Translate = english): string | null {
  if (!form.waste.trim()) return t('pipe.complete.enterWaste');
  const waste = typedKg(form.waste);
  if (waste === null) return t('pipe.complete.wasteNumber');
  if (waste > leftMilli) return t('pipe.complete.onlyLeft', { kg: kg(leftMilli) });
  if (form.rejected.trim() && !/^\d+$/.test(form.rejected.trim())) return t('pipe.complete.rejectedWhole');
  if (rejectedCount(form) > 0) {
    if (!form.reason) return t('pipe.complete.reason');
    if (form.reason === 'Other' && !form.note.trim()) return t('pipe.complete.describe');
  }
  if (form.note.trim().length > NOTE_MAX) return t('pipe.complete.noteMax', { n: NOTE_MAX });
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
export function completeSummary(machine: Pick<PipeMachine, 'name' | 'mold'>, run: OpenRun, now: Date = new Date(), t: Translate = english) {
  const started = new Date(run.startedAt ?? now);
  const took = formatDuration(now.getTime() - started.getTime(), t);
  const balance = processBalance(run.strips);
  const pipes = run.bundles.reduce((n, b) => n + b.pipes, 0);
  const bundleKg = sum(run.bundles.map((b) => b.weightKg));
  const ordered = [...run.strips].sort((a, b) => a.seq - b.seq);
  const first = run.bundles[0]?.code ?? '';
  const last = run.bundles[run.bundles.length - 1]?.code ?? '';
  return {
    machine: [machine.name, machine.mold ? moldLabel(machine.mold) : null].filter(Boolean).join(' · '),
    running: t('pipe.summary.running', { start: hhmm(started), took }),
    time: `${hhmm(started)}–${hhmm(now)} · ${took}`,
    strips: `${ordered.map((strip) => strip.code).join(', ')} · ${kg(balance.loaded)} kg`,
    stripCount: `${ordered.length} · ${kg(balance.loaded)} kg`,
    bundles: `${run.bundles.length} · ${pipesText(t, pipes)} · ${kg(bundleKg)} kg`,
    bundleRange: run.bundles.length === 0 ? t('pipe.none') : first === last ? first : `${first} … ${last}`,
    pipes: `${pipes} · ${kg(bundleKg)} kg`,
    left: `${kg(balance.loaded)} − ${kg(balance.inBundles)} = ${kg(balance.left)} kg`,
    leftMilli: balance.left,
    bundleCount: run.bundles.length,
    pipeCount: pipes,
  };
}

export function rejectedLine(form: CompleteForm, t: Translate = english): string {
  const n = rejectedCount(form);
  if (n === 0) return t('pipe.none');
  return `${pipesText(t, n)} · ${form.reason === 'Other' ? t('pipe.rejected.other', { note: form.note.trim() }) : form.reason ? reasonText(form.reason, t) : ''}`;
}

/** Name of the End & complete warning in the text files. */
export const COMPLETE_WARNING: TextKey = 'pipe.complete.warning';
export const completedNotice = (machine: string, bundles: number, pipes: number, t: Translate = english) =>
  t('pipe.completed', { machine, bundles: bundlesText(t, bundles), pipes: pipesText(t, pipes) });

/** Cancel process (FR-PIP-008): only with no bundle; strips loaded in it go back, a leftover stays on the machine. */
export const cancelTitle = (machine: string, t: Translate = english) => t('pipe.cancel.title', { machine });
/** The dialog's buttons (PM, 3 Dec): keep it, or cancel it — names in the text files. */
export const CANCEL_ACTIONS: { keep: TextKey; cancel: TextKey } = { keep: 'pipe.cancel.keep', cancel: 'pipe.cancel.cancel' };
export function cancelBody(machine: string, strips: readonly RunStrip[], t: Translate = english): string {
  const back = strips.filter((strip) => !strip.leftoverSince).map((strip) => strip.code);
  const stay = strips.filter((strip) => strip.leftoverSince).map((strip) => strip.code);
  return [back.length > 0 ? t(back.length === 1 ? 'pipe.cancel.backOne' : 'pipe.cancel.backMany', { strips: back.join(', ') }) : null,
    stay.length > 0 ? t(stay.length === 1 ? 'pipe.cancel.stayOne' : 'pipe.cancel.stayMany', { strips: stay.join(', '), machine }) : null,
    t('pipe.cancel.noBundle')].filter(Boolean).join(' ');
}
export const cancelledNotice = (machine: string, t: Translate = english) => t('pipe.cancelled', { machine });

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
/** Tab names in the text files. */
export const TAB_LABELS: Record<PipeTab, TextKey> = { machines: 'pipe.tab.machines', ready: 'pipe.tab.ready', on_machine: 'pipe.tab.onMachine', inventory: 'common.inventory' };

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
export function supervisionReady(strips: readonly ReadyStrip[], machines: readonly Pick<PipeMachine, 'isActive' | 'mold'>[], t: Translate = english) {
  const widths = machines.filter((machine) => machine.isActive && machine.mold).map((machine) => storedToMilli(machine.mold?.stripWidthMm ?? '0'));
  return [...strips]
    .sort((a, b) => b.slitOn.localeCompare(a.slitOn) || b.code.localeCompare(a.code, undefined, { numeric: true }))
    .map((strip) => ({ strip, noMachine: widths.includes(storedToMilli(strip.widthMm)) ? null : t('pipe.noMachineFor', { mm: mm(strip.widthMm) }) }));
}

/** On machine (FR-PIP-006): running processes, longest running first. */
export function runningDays(days: readonly MachineDay[]): MachineDay[] {
  return days.filter((day) => day.run?.status === 'in_process')
    .sort((a, b) => (a.run?.startedAt ?? '').localeCompare(b.run?.startedAt ?? ''));
}

/** "M3 · 2 strips"; "Worker C · SQ-50 · since 09:12"; running time; kg loaded. */
export function onMachineRow(day: MachineDay, people: People, now: Date = new Date(), t: Translate = english) {
  const run = day.run;
  const started = new Date(run?.startedAt ?? now);
  const strips = run?.strips ?? [];
  return {
    title: t('pipe.onMachine.title', { machine: day.machine.name, strips: stripsText(t, strips.length) }),
    sub: [whoName(people, run?.startedBy), day.machine.mold?.code ?? null, t('common.since', { time: hhmm(started) })].filter(Boolean).join(' · '),
    running: formatDuration(now.getTime() - started.getTime(), t),
    kg: kg(processBalance(strips).loaded),
  };
}

/** Process detail, the line under the setup (step 12a): "3 bundles · 128 pipes · 1,761 kg · started by Worker C". */
export function runTotalsLine(run: OpenRun, people: People, t: Translate = english): string {
  const totals = run.bundles.length > 0 ? totalsText(run.bundles, t) : t('pipe.today.noBundles');
  return t('pipe.run.startedBy', { totals, name: whoName(people, run.startedBy) });
}

/** Bundle row with who added it: "10:40 · Kashif". */
export const bundleWhen = (bundle: Bundle, people: People) => `${hhmm(new Date(bundle.createdAt))} · ${whoName(people, bundle.createdBy)}`;

/**
 * A bundle in Inventory (FR-PIP-016) with its process. An opening bundle (docs/39 FR-OPN-007) has no process: its mold,
 * gauge and standard are its own copies, and its rows show the Opening tag instead of a machine (FR-OPN-011).
 */
export interface InventoryBundle extends Bundle {
  perPipeKg: string;
  /** The factory day the bundle counts on in reports and Home (ANL-009); null for opening stock. */
  bundleDay?: string | null;
  /** Pipes still in the yard after dispatch (SAL-003, FR-DSP-011); = pipes before PROP-030 is applied. */
  pipesLeft: number;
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

/**
 * What of a bundle is still in the yard (SAL-003, FR-DSP-011): its pipes left and their kg (per pipe × left; the bundle's
 * own weight while nothing of it is dispatched). Inventory counts this; a bundle with none left leaves Inventory.
 */
export function yardPart(bundle: Pick<InventoryBundle, 'pipes' | 'pipesLeft' | 'weightKg' | 'perPipeKg'>): { pipes: number; weightKg: string } {
  // Before PROP-030 is applied a bundle has no pipes left: all of it is in the yard.
  if (!(bundle.pipesLeft < bundle.pipes)) return { pipes: bundle.pipes, weightKg: bundle.weightKg };
  return { pipes: bundle.pipesLeft, weightKg: ((storedToMilli(bundle.perPipeKg) * bundle.pipesLeft) / 1000).toFixed(3) };
}
export const inYard = <T extends Pick<InventoryBundle, 'pipesLeft'>>(bundles: readonly T[]): T[] => bundles.filter((bundle) => !(bundle.pipesLeft <= 0));

/** Inventory row (step 13): tag Below / Above / Corrected; "M2 · SQ-40 · 18:30" (+ "· 9.9 kg/pipe" outside tolerance); no machine beside the Opening tag. */
export function inventoryRow(bundle: InventoryBundle, t: Translate = english) {
  const outside = bundle.tolerance === 'below' || bundle.tolerance === 'above';
  return {
    tag: bundle.tolerance === 'below' ? t('pipe.tol.below') : bundle.tolerance === 'above' ? t('pipe.tol.above') : null,
    corrected: bundle.corrected,
    sub: [bundle.isOpening ? null : bundle.machine ?? t('opening.tag'), bundle.moldCode, hhmm(new Date(bundle.createdAt)),
      outside ? t('pipe.perPipeKg', { kg: kg(storedToMilli(bundle.perPipeKg)) }) : null].filter(Boolean).join(' · '),
    pipes: String(yardPart(bundle).pipes),
    kg: kg(storedToMilli(yardPart(bundle).weightKg)),
  };
}

/** "8 bundles · 330 pipes · 4,432 kg": the totals of these bundles. */
export const bundleTotals = (bundles: readonly InventoryBundle[], t: Translate = english) => totalsText(bundles.map(yardPart), t);

/** "{n} bundles · {n} pipes · {kg} kg" for any list of bundles. */
function totalsText(bundles: readonly Pick<Bundle, 'pipes' | 'weightKg'>[], t: Translate): string {
  return t('pipe.totals', {
    bundles: bundlesText(t, bundles.length), pipes: pipesText(t, bundles.reduce((n, b) => n + b.pipes, 0)), kg: kg(sum(bundles.map((b) => b.weightKg))),
  });
}

/** Inventory footer (step 13): the whole inventory. */
export const inventoryFooter = (bundles: readonly InventoryBundle[], t: Translate = english) => t('pipe.inventory.footer', { totals: bundleTotals(bundles, t) });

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
const sizeTitle = (bundle: Pick<InventoryBundle, 'moldCode' | 'gaugeName'>, t: Translate) => `${bundle.moldCode ?? t('pipe.noMold')} · ${bundle.gaugeName ?? t('pipe.noGauge')}`;
const byText = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Step 13: one row per mold · gauge, by mold code then gauge (no gauge last). Keeps the bundles' order (newest first). */
export function inventorySizes(bundles: readonly InventoryBundle[], t: Translate = english): InventorySize[] {
  const sizes = new Map<string, InventorySize>();
  for (const bundle of bundles) {
    const key = sizeKey(bundle);
    const size = sizes.get(key) ?? { key, title: sizeTitle(bundle, t), latest: bundle, bundles: [] };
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
export function sizeRow(size: InventorySize, t: Translate = english) {
  const { above, below } = outsideCounts(size.bundles);
  return {
    count: bundlesText(t, size.bundles.length),
    above: above > 0 ? t('pipe.size.above', { n: above }) : null,
    below: below > 0 ? t('pipe.size.below', { n: below }) : null,
    pipes: String(size.bundles.reduce((n, b) => n + yardPart(b).pipes, 0)),
    kg: kg(sum(size.bundles.map((b) => yardPart(b).weightKg))),
  };
}

/**
 * Sales locks on a size (docs/41 FR-SAL-023): "all free", "72 locked · 120 free", or when corrections left fewer pipes
 * than are locked, "72 locked · 4 short of locks" (the locks stay). Null while the locks are not known (before PROP-029).
 */
export function sizeLockText(pipes: number, locked: number | undefined, t: Translate = english): { text: string; gap: boolean } | null {
  if (locked === undefined) return null;
  if (locked <= 0) return { text: t('pipe.size.allFree'), gap: false };
  if (locked > pipes) return { text: t('pipe.size.lockGap', { locked, gap: locked - pipes }), gap: true };
  return { text: t('pipe.size.locks', { locked, free: pipes - locked }), gap: false };
}

/** Step 13a, top card: "SQ-50 · 50 × 50 mm · 16 G"; totals; "Per pipe: standard 13.75 kg · tolerance 13.4–14.1 kg" (the newest process's copy). */
export function sizeCard(size: InventorySize, t: Translate = english) {
  const { latest } = size;
  const mold = latest.moldCode ? moldLabel({ code: latest.moldCode, widthMm: latest.moldWidthMm, lengthMm: latest.moldLengthMm }) : t('pipe.noMold');
  const { stdKg, minKg, maxKg } = latest.standard;
  const tolerance = toleranceText(minKg ? storedToMilli(minKg) : null, maxKg ? storedToMilli(maxKg) : null, t);
  return {
    size: `${mold} · ${latest.gaugeName ?? t('pipe.noGauge')}`,
    totals: bundleTotals(size.bundles, t),
    standard: stdKg ? t('pipe.size.standard', { kg: kg(storedToMilli(stdKg)), tolerance }) : null,
    footer: [maxKg ? t('pipe.size.red', { kg: kg(storedToMilli(maxKg)) }) : null, minKg ? t('pipe.size.yellow', { kg: kg(storedToMilli(minKg)) }) : null]
      .filter(Boolean).join(' ') || null,
  };
}

/** Step 13a row: "271126-5 · Above" (whole row red; Below: yellow); "M3 · 27 Nov 16:20 · 14.3 kg/pipe"; pipes; kg. */
export function sizeBundleRow(bundle: InventoryBundle, t: Translate = english) {
  const tone = bundle.tolerance === 'above' || bundle.tolerance === 'below' ? bundle.tolerance : null;
  return {
    id: tone ? `${bundle.code} · ${t(tone === 'above' ? 'pipe.tol.above' : 'pipe.tol.below')}` : bundle.code,
    tone,
    corrected: bundle.corrected,
    sub: [bundle.isOpening ? null : bundle.machine ?? t('opening.tag'), dayTime(bundle.createdAt, t), t('pipe.perPipeKg', { kg: kg(storedToMilli(bundle.perPipeKg)) })]
      .filter(Boolean).join(' · '),
    pipes: String(yardPart(bundle).pipes),
    kg: kg(storedToMilli(yardPart(bundle).weightKg)),
  };
}

/** fromEdit: made by an edit (EDT-001, FR-EDT-008); older corrections keep "Corrected" in the history. */
export interface Correction { at: string; by: string; oldPipes: number; newPipes: number; oldKg: string; newKg: string; reason: string; fromEdit?: boolean }

/** Bundle detail (step 15) with where a correction is booked: the running process's weight left, or the completed waste. */
export interface BundleDetail extends InventoryBundle {
  corrections: Correction[];
  /** Running process: weight left in it (grams). */
  leftMilli: number | null;
  /** Completed process: its waste (grams). */
  wasteMilli: number | null;
}

const dayTime = (at: string, t: Translate) => `${formatShortDate(factoryDate(at), t.language)} ${hhmm(new Date(at))}`;

/** " · tolerance 13.4–14.1 kg", or '' without limits. */
function toleranceText(min: number | null, max: number | null, t: Translate): string {
  return min !== null || max !== null ? t('pipe.perPipe.tolerance', { min: min !== null ? kg(min) : '…', max: max !== null ? kg(max) : '…' }) : '';
}

/** History, newest first: corrections, then the original save (FR-PIP-016b). */
export function bundleHistory(bundle: BundleDetail, people: People, t: Translate = english): { title: string; sub: string }[] {
  const changes = [...bundle.corrections].sort((a, b) => b.at.localeCompare(a.at)).map((c) => {
    const parts = [c.oldPipes !== c.newPipes ? t('pipe.hist.pipes', { from: c.oldPipes, to: c.newPipes }) : null,
      storedToMilli(c.oldKg) !== storedToMilli(c.newKg) ? t('pipe.hist.weight', { from: kg(storedToMilli(c.oldKg)), to: kg(storedToMilli(c.newKg)) }) : null];
    return {
      title: t(c.fromEdit ? 'pipe.hist.edited' : 'pipe.hist.corrected', { parts: parts.filter(Boolean).join(', ') }),
      sub: t('pipe.hist.sub', { time: dayTime(c.at, t), who: whoName(people, c.by), reason: c.reason }),
    };
  });
  const first = [...bundle.corrections].sort((a, b) => a.at.localeCompare(b.at))[0];
  const savedPipes = first ? first.oldPipes : bundle.pipes;
  const savedKg = first ? first.oldKg : bundle.weightKg;
  return [...changes, {
    title: t('pipe.hist.saved', { pipes: pipesText(t, savedPipes), kg: kg(storedToMilli(savedKg)) }),
    sub: `${dayTime(bundle.createdAt, t)} · ${whoName(people, bundle.createdBy)}`,
  }];
}

/** "M1 · RT-4060 · 16 G · saved 18:10 by Worker A · process running". */
export function bundleHeadLine(bundle: BundleDetail, people: People, t: Translate = english): string {
  const state = bundle.runStatus === 'in_process' ? t('pipe.head.running') : bundle.runStatus === 'finished' ? t('pipe.head.completed') : null;
  return [bundle.machine ?? t('opening.tag'), bundle.moldCode, bundle.gaugeName,
    t('pipe.head.saved', { time: hhmm(new Date(bundle.createdAt)), who: whoName(people, bundle.createdBy) }), state]
    .filter(Boolean).join(' · ');
}

/** Correct bundle (FR-PIP-016a; step 14): the first problem, or null when it can be saved. */
export function correctionProblem(bundle: BundleDetail, pipes: string, weight: string, reason: string, t: Translate = english): string | null {
  const pipesProblem = pipesError(pipes, t);
  if (pipesProblem) return pipesProblem;
  const milli = typedKg(weight);
  if (milli === null || milli === 0) return t('pipe.error.weight');
  if (Number(pipes) === bundle.pipes && milli === storedToMilli(bundle.weightKg)) return t('pipe.correct.change');
  const effect = correctionEffect(bundle, milli, t);
  if (effect.refused) return effect.refused;
  if (!reason.trim()) return t('pipe.correct.reason');
  if (reason.trim().length > NOTE_MAX) return t('pipe.correct.reasonMax', { n: NOTE_MAX });
  return null;
}

/**
 * Where the weight change goes: Left in process while running, the waste after completion (refused below 0). An opening
 * bundle has no process, so only the bundle changes (docs/39 decision 5 Dec).
 */
export function correctionEffect(bundle: BundleDetail, newMilli: number, t: Translate = english): { label: string; text: string; value: string; refused: string | null } {
  if (!bundle.runId) return { label: t('opening.tagLabel'), text: t('pipe.effect.opening'), value: '', refused: null };
  const delta = newMilli - storedToMilli(bundle.weightKg);
  const where = bundle.machine ?? t('pipe.effect.theMachine');
  if (bundle.runStatus === 'in_process' && bundle.leftMilli !== null) {
    const after = bundle.leftMilli - delta;
    return {
      label: t('pipe.effect.left', { where }),
      text: delta === 0 ? t('pipe.effect.unchanged') : `${kg(bundle.leftMilli)} ${delta > 0 ? '−' : '+'} ${kg(Math.abs(delta))}`,
      value: `${kg(after)} kg`,
      refused: after < 0 ? t('pipe.complete.onlyLeft', { kg: kg(bundle.leftMilli) }) : null,
    };
  }
  const waste = bundle.wasteMilli ?? 0;
  const after = waste - delta;
  return {
    label: t('pipe.effect.waste'),
    text: delta === 0 ? t('pipe.effect.unchanged') : `${kg(waste)} ${delta > 0 ? '−' : '+'} ${kg(Math.abs(delta))}`,
    value: `${kg(after)} kg`,
    refused: after < 0 ? t('pipe.effect.wasteBelow', { kg: kg(waste) }) : null,
  };
}

export const correctedNotice = (code: string, pipes: number, weightMilli: number, t: Translate = english) =>
  t('pipe.corrected', { code, pipes: pipesText(t, pipes), kg: kg(weightMilli) });

/** Bundle detail rows (step 15): "M1 · RT-4060 · 16 G"; "438 kg · 14.13 kg/pipe ✓" (or "· below" / "· above"). */
export const bundleSetup = (bundle: Pick<InventoryBundle, 'machine' | 'moldCode' | 'gaugeName'>, t: Translate = english) =>
  [bundle.machine ?? t('opening.tag'), bundle.moldCode, bundle.gaugeName].filter(Boolean).join(' · ');
export function bundleWeightLine(bundle: Pick<InventoryBundle, 'weightKg' | 'perPipeKg' | 'tolerance'>, t: Translate = english): string {
  const mark = bundle.tolerance === 'within' ? ' ✓'
    : bundle.tolerance ? ` · ${t(bundle.tolerance === 'above' ? 'pipe.tol.aboveLower' : 'pipe.tol.belowLower')}` : '';
  return `${kg(storedToMilli(bundle.weightKg))} kg · ${t('pipe.perPipeKg', { kg: kg(storedToMilli(bundle.perPipeKg)) })}${mark}`;
}
