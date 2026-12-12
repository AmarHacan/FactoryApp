/**
 * Tab counts and today's output for each process, shared by the process screens and Home so the two can't differ
 * (FR-APP-003, FR-APP-004, FR-APP-011). Pure functions over the data the process screens already load.
 */
import { countText, english, type Translate } from '../../i18n/text.ts';
import type { ReceivingRegisterEntry } from '../receiving/models/receiving-draft.ts';
import type { RollCandidate, RollingRun } from '../rolling/models.ts';
import { rolledWeightKg } from '../rolling/rolling-math.ts';
import type { BigSlittingOperation, ParentCoil } from '../slitting/models.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';
import type { SmallCandidate, SmallOperation, SmallOutput } from '../small-slitting/models.ts';
import type { WashCandidate, WashingRun, WashingRunCoil } from '../washing/models.ts';

export { formatMilli };

/** The phone's calendar day: its local date (yyyy-mm-dd) and the UTC instants that bound it (FR-APP-004). */
export interface Day { date: string; startMs: number; endMs: number }

export function localDay(now: Date): Day {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  return { date, startMs: start.getTime(), endMs: end.getTime() };
}

const within = (iso: string | null | undefined, day: Day) => {
  if (!iso) return false;
  const at = Date.parse(iso);
  return at >= day.startMs && at < day.endMs;
};

/** Output saved today: a count and its weight in milli-kg. */
export interface Today { count: number; kgMilli: number }
const total = <T>(items: T[], kg: (item: T) => string | null): Today =>
  ({ count: items.length, kgMilli: items.reduce((sum, item) => sum + storedToMilli(kg(item) ?? '0'), 0) });

// 1 HR coil receiving -----------------------------------------------------------------------------------------------
/** Available tab: parent coils that are available (FR-REC-017). */
export const receivingAvailable = (entries: readonly ReceivingRegisterEntry[]) => entries.filter((entry) => entry.status === 'available');
/** Coils received today, by entry date (FR-APP-004). */
export const receivingToday = (entries: readonly ReceivingRegisterEntry[], day: Day): Today =>
  total(entries.filter((entry) => entry.entryDate === day.date), (entry) => entry.weightKg);

// 2 Big slitting -------------------------------------------------------------------------------------------------------
/** Available coils tab: not-finished operations (legacy) and parent coils ready to slit. */
export function bigSlittingAvailable(operations: readonly BigSlittingOperation[], readyParents: readonly ParentCoil[]) {
  return { inProgress: operations.filter((operation) => operation.status === 'in_progress'), ready: [...readyParents] };
}
/** Child coils of slittings dated today (waste not counted). Reports follow the record date (ANL-009, FR-ANL-031). */
export const bigSlittingToday = (operations: readonly BigSlittingOperation[], day: Day): Today =>
  total(operations.filter((operation) => operation.operationDate === day.date).flatMap((operation) => operation.children)
    .filter((child) => child.childType === 'coil'), (child) => child.weightKg);

// 3 Washing ------------------------------------------------------------------------------------------------------------
export interface WashItem { run: WashingRun; coil: WashingRunCoil }
/** Ready to wash, In washing (oldest first) and Inventory (washed, not yet rolled; latest wash per coil, newest first). */
export function washingTabs(runs: readonly WashingRun[], candidates: readonly WashCandidate[]) {
  const inTank: WashItem[] = runs.filter((run) => run.status === 'in_washing')
    .flatMap((run) => run.coils.filter((coil) => coil.outAt === null).map((coil) => ({ run, coil })))
    .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));
  const latest = new Map<string, WashItem>();
  for (const run of runs) {
    for (const coil of run.coils) {
      if (coil.outAt === null || coil.childStatus !== 'available' || coil.rolled) continue;
      const seen = latest.get(coil.childId);
      if (!seen || (seen.coil.outAt ?? '') < coil.outAt) latest.set(coil.childId, { run, coil });
    }
  }
  const washed = [...latest.values()].sort((a, b) => (b.coil.outAt ?? '').localeCompare(a.coil.outAt ?? ''));
  return { ready: [...candidates], inTank, washed };
}
/** Coils washed today (their washed time, which an edit can change; ANL-009), with their washed weight. */
export const washingToday = (runs: readonly WashingRun[], day: Day): Today =>
  total(runs.flatMap((run) => run.coils).filter((coil) => coil.weightAfterKg !== null && within(coil.outAt, day)),
    (coil) => coil.weightAfterKg);

// 4 Cold rolling -------------------------------------------------------------------------------------------------------
/** Ready to roll, In rolling (oldest first) and Inventory (rolled, not yet small slit; newest first). */
export function rollingTabs(runs: readonly RollingRun[], candidates: readonly RollCandidate[]) {
  return {
    ready: [...candidates],
    onMill: runs.filter((run) => run.status === 'rolling').sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    rolled: runs.filter((run) => run.status === 'finished' && run.childStatus === 'available')
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '')),
  };
}
/** Coils finished today, with their weight after rolling (FR-ROL-008; the weight in before PROP-025 is applied). */
export const rollingToday = (runs: readonly RollingRun[], day: Day): Today =>
  total(runs.filter((run) => run.status === 'finished' && within(run.finishedAt, day)), rolledWeightKg);

// 5 Small slitting -----------------------------------------------------------------------------------------------------
export interface StripStock { operation: SmallOperation; strip: SmallOutput }
/** Available coils tab is the candidate list; Inventory = strips still available. */
export const smallSlittingStock = (operations: readonly SmallOperation[]): StripStock[] =>
  operations.flatMap((operation) => operation.outputs
    .filter((output) => output.outputType === 'strip' && output.status === 'available')
    .map((strip) => ({ operation, strip })));
export const smallSlittingAvailable = (candidates: readonly SmallCandidate[]) => [...candidates];
/** Strips of small slittings dated today (waste not counted; ANL-009). */
export const smallSlittingToday = (operations: readonly SmallOperation[], day: Day): Today =>
  total(operations.filter((operation) => operation.operationDate === day.date).flatMap((operation) => operation.outputs)
    .filter((output) => output.outputType === 'strip'), (output) => output.weightKg);

// 6 Pipe making ------------------------------------------------------------------------------------------------------
/**
 * Pipes and kg of bundles of today's bundle day (rejected pipes are never in a bundle; FR-APP-004; ANL-009). Corrections are
 * in the values. Opening bundles are stock entered, not production (docs/39 FR-OPN-011), so they don't count. A bundle read
 * without its day (an older query) falls back to its save time.
 */
export function pipeMakingToday(bundles: readonly { createdAt: string; bundleDay?: string | null; pipes: number; weightKg: string; isOpening?: boolean }[], day: Day): Today {
  const today = bundles.filter((bundle) => !bundle.isOpening && (bundle.bundleDay ? bundle.bundleDay === day.date : within(bundle.createdAt, day)));
  return { count: today.reduce((n, bundle) => n + bundle.pipes, 0), kgMilli: today.reduce((n, bundle) => n + storedToMilli(bundle.weightKg), 0) };
}

// Waste saved today (HOM-002; FR-ANL-017, view only) ---------------------------------------------------------------
// Only the processes that already record waste; kg in milli-kg, by the record's own date (ANL-009, FR-ANL-031), deleted
// rows left out (the process screens' own queries already drop them). Washing and Receiving record none.
const sumKg = <T>(items: T[], kg: (item: T) => string | null) => items.reduce((sum, item) => sum + storedToMilli(kg(item) ?? '0'), 0);

/** Big slitting: waste children of slittings dated today (tolerance waste included). */
export const bigSlittingWaste = (operations: readonly BigSlittingOperation[], day: Day): number =>
  sumKg(operations.filter((operation) => operation.operationDate === day.date).flatMap((operation) => operation.children)
    .filter((child) => child.childType === 'waste'), (child) => child.weightKg);

/** Cold rolling: the waste of coils finished today (weight in − weight out, saved at finish). */
export const rollingWaste = (runs: readonly RollingRun[], day: Day): number =>
  sumKg(runs.filter((run) => run.status === 'finished' && within(run.finishedAt, day)), (run) => run.wasteKg);

/** Small slitting: waste outputs of small slittings dated today (tolerance waste included). */
export const smallSlittingWaste = (operations: readonly SmallOperation[], day: Day): number =>
  sumKg(operations.filter((operation) => operation.operationDate === day.date).flatMap((operation) => operation.outputs)
    .filter((output) => output.outputType === 'waste'), (output) => output.weightKg);

/**
 * Pipe making: the waste of processes completed today. Completing sets pipe_runs.waste_weight_kg and spreads the same kg
 * over its pipe_run_strips.waste_kg, and a later bundle correction changes both, so the run's figure counts it once.
 */
export const pipeMakingWaste = (runs: readonly { finishedAt: string | null; wasteKg: string | null }[], day: Day): number =>
  sumKg(runs.filter((run) => within(run.finishedAt, day)), (run) => run.wasteKg);

// Home text (FR-APP-003, FR-APP-004) ------------------------------------------------------------------------------------
export type NowCounts =
  | { process: 'receiving'; available: number }
  | { process: 'big-slitting'; toSlit: number; notFinished: number }
  | { process: 'washing'; ready: number; inProcess: number }
  | { process: 'rolling'; ready: number; inProcess: number }
  | { process: 'small-slitting'; toSlit: number }
  | { process: 'pipe-making'; ready: number; running: number };

/** `idle`: the "Nothing waiting" part (no dot), in any language. */
export interface NowPart { text: string; amber: boolean; idle?: boolean }

/**
 * The now line: parts with 0 are left out; with nothing left it reads "Nothing waiting" (shown without a dot,
 * `idle`). `t`: the app language (LNG-001); English by default.
 */
export function formatNow(counts: NowCounts, t: Translate = english): NowPart[] {
  const part = (n: number, text: string, amber = false): NowPart[] => (n > 0 ? [{ text, amber }] : []);
  let parts: NowPart[];
  switch (counts.process) {
    case 'receiving': parts = part(counts.available, countText(t, 'home.now.available', counts.available)); break;
    case 'big-slitting':
      parts = counts.notFinished > 0
        ? [...part(counts.toSlit, t('home.now.toSlit', { n: counts.toSlit })), ...part(counts.notFinished, t('home.now.notFinished', { n: counts.notFinished }), true)]
        : part(counts.toSlit, countText(t, 'home.now.coilsToSlit', counts.toSlit));
      break;
    case 'washing': parts = [...part(counts.ready, t('home.now.ready', { n: counts.ready })), ...part(counts.inProcess, t('home.now.inWashing', { n: counts.inProcess }))]; break;
    case 'rolling': parts = [...part(counts.ready, t('home.now.ready', { n: counts.ready })), ...part(counts.inProcess, t('home.now.inRolling', { n: counts.inProcess }))]; break;
    case 'small-slitting': parts = part(counts.toSlit, countText(t, 'home.now.coilsToSlit', counts.toSlit)); break;
    case 'pipe-making': parts = [...part(counts.ready, t('home.now.ready', { n: counts.ready })), ...part(counts.running, t('home.now.running', { n: counts.running }))]; break;
  }
  return parts.length > 0 ? parts : [{ text: t('home.now.nothing'), amber: false, idle: true }];
}

/** The today column: "{n} coils" over "{kg} kg", or "–" over "none yet". `t`: the app language (LNG-001). */
export function formatToday(today: Today, unit: 'coil' | 'strip' | 'pipe', t: Translate = english): { main: string; sub: string } {
  if (today.count === 0) return { main: '–', sub: t('home.today.none') };
  return { main: countText(t, `home.today.${unit}`, today.count), sub: `${formatMilli(today.kgMilli)} kg` };
}

/** The muted line under today's figure: "{kg} kg waste", or null when no waste was saved today (HOM-002). */
export const formatWaste = (wasteMilli: number, t: Translate = english): string | null =>
  (wasteMilli > 0 ? t('home.today.waste', { kg: formatMilli(wasteMilli) }) : null);
