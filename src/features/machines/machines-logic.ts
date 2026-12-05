import { countText, english, type Translate } from '../../i18n/text.ts';
import { fullName, userInitials } from '../access/users-logic.ts';
import { decimals, gaugeRange, type Gauge } from '../gauges/gauges-logic.ts';
import { matchesMold, mm, moldLabel, moldSize, sortMolds, type Mold } from '../molds/molds-logic.ts';
import { formatShortDate, toIsoDate } from '../receiving/services/receiving-format.ts';
import { hhmm } from '../washing/washing-math.ts';

/**
 * Pure rules for Settings → Manage machines (docs/38 FR-PIP-021, 022, 023, 025, 026, FR-SET-003, 004, 006–011;
 * unit-tested in machines.test.mjs). mm values stay strings, as the database returns them. The database checks every
 * rule again (save_pipe_machine, set_machine_setup, assign_pipe_operator, unassign_pipe_operator).
 */

/** A person as list_pipe_machine_people returns them: names only (null when the user has no app_users row). */
export interface Person { userId: string; firstName: string | null; lastName: string | null }
export interface MachineOperator extends Person { since: string }

export interface Machine {
  id: string;
  name: string;
  note: string | null;
  isActive: boolean;
  mold: Pick<Mold, 'id' | 'code' | 'widthMm' | 'lengthMm' | 'stripWidthMm'> | null;
  gauge: Pick<Gauge, 'id' | 'name' | 'fromMm' | 'toMm'> | null;
  /** The running process (Busy), with who started it (FR-SET-008). */
  run: { startedAt: string; startedBy: Person | null } | null;
  operators: MachineOperator[];
}

/** An operator candidate (list_pipe_operator_candidates, FR-USR-012): name and username, never the email. */
export interface Candidate { userId: string; name: string; username: string; machineIds: string[]; machineNames: string[] }

export interface MachineInput { id: string | null; name: string; note: string | null; isActive: boolean }

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
export const personName = (person: Person, t: Translate = english) =>
  person.firstName === null && person.lastName === null ? t('machines.unknownUser') : fullName({ firstName: person.firstName ?? '', lastName: person.lastName ?? '' });
export const personFirstName = (person: Person, t: Translate = english) => person.firstName?.trim() || personName(person, t);
export const personInitials = (person: Person) =>
  person.firstName === null && person.lastName === null ? '?' : userInitials({ firstName: person.firstName ?? '', lastName: person.lastName ?? '' });
/** Initials from a display name ("Ali Hassan" → "AH"), for picker rows. */
export function nameInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return `${words[0]?.charAt(0) ?? ''}${words.length > 1 ? words[words.length - 1]?.charAt(0) ?? '' : ''}`.toUpperCase();
}

// ---- List (FR-PIP-021, FR-SET-003) ---------------------------------------------------------------------------------

export type MachineStatus = 'Free' | 'Busy' | 'Inactive';
export const machineStatus = (machine: Pick<Machine, 'isActive' | 'run'>): MachineStatus =>
  !machine.isActive ? 'Inactive' : machine.run ? 'Busy' : 'Free';

/** "RT-4060 40 × 60 mm · 16 G · Usman, Hamza"; "No mold · no operator"; "RT-3030 30 × 30 mm · no gauge · no operator". */
export function machineSubtitle(machine: Pick<Machine, 'mold' | 'gauge' | 'operators'>, t: Translate = english): string {
  const operators = machine.operators.length > 0
    ? [...machine.operators].sort((a, b) => byText(personName(a), personName(b))).map((op) => personFirstName(op, t)).join(', ')
    : t('machines.noOperator');
  if (!machine.mold) return `${t('machines.noMoldShort')} · ${operators}`;
  const mold = [machine.mold.code, moldSize(machine.mold)].filter(Boolean).join(' ');
  return [mold, machine.gauge ? machine.gauge.name : t('machines.noGaugeShort'), operators].join(' · ');
}

/** FR-PIP-021: active A–Z (M2 before M10), inactive last. */
export function sortMachines<T extends Pick<Machine, 'name' | 'isActive'>>(machines: readonly T[]): T[] {
  return [...machines].sort((a, b) => Number(b.isActive) - Number(a.isActive) || byText(a.name, b.name));
}

/** "5 machines · 2 busy · 1 without operator" (inactive machines aren't counted as without operator). */
export function machinesHeader(machines: readonly Pick<Machine, 'isActive' | 'run' | 'operators'>[], t: Translate = english): string {
  const busy = machines.filter((machine) => machineStatus(machine) === 'Busy').length;
  const without = machines.filter((machine) => machine.isActive && machine.operators.length === 0).length;
  return t('machines.header', { machines: countText(t, 'machines.count', machines.length), busy, without });
}

/** Search machine or operator. */
export function matchesMachine(machine: Pick<Machine, 'name' | 'operators'>, search: string): boolean {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  return machine.name.toLowerCase().includes(text) || machine.operators.some((op) => personName(op).toLowerCase().includes(text));
}

// ---- Setup screen (FR-PIP-023, 025, 026, FR-SET-006–011) ----------------------------------------------------------

export interface Locks {
  inactive: boolean;
  busy: boolean;
  /** Mold and gauge can change: Set mold & gauge, active, no process running (FR-SET-008, 010). */
  setup: boolean;
  /** Operators can change: Assign operators, active (a running process doesn't matter). */
  operators: boolean;
  /** Edit machine shows: Add / edit machines (also on an inactive machine, to turn it on). */
  edit: boolean;
}

export function machineLocks(machine: Pick<Machine, 'isActive' | 'run'>, can: { setup: boolean; assign: boolean; edit: boolean }): Locks {
  const inactive = !machine.isActive;
  const busy = !inactive && machine.run !== null;
  return { inactive, busy, setup: can.setup && !inactive && !busy, operators: can.assign && !inactive, edit: can.edit };
}

/** "Process running since 07:05 (started by Usman). Mold and gauge are locked until it ends." */
export function busyLine(run: NonNullable<Machine['run']>, t: Translate = english): string {
  const time = hhmm(new Date(run.startedAt));
  return run.startedBy
    ? t('machines.busyBy', { time, name: personFirstName(run.startedBy, t) })
    : t('machines.busy', { time });
}

export const inactiveLine = (name: string, t: Translate = english) => t('machines.inactiveLine', { name });

export const moldValue = (mold: Machine['mold'], t: Translate = english) => (mold ? moldLabel(mold) : t('machines.noMold'));
export const gaugeValue = (gauge: Machine['gauge'], t: Translate = english) => (gauge ? `${gauge.name} · ${gaugeRange(gauge)}` : t('machines.noGauge'));

/** The line under Mold: why it matters while editable, "locked while running" when busy, the width alone when read-only. */
export function moldHint(mold: Machine['mold'], state: 'edit' | 'busy' | 'view', t: Translate = english): string | null {
  if (!mold) return null;
  const width = t('machines.forStrips', { width: mm(mold.stripWidthMm) });
  if (state === 'edit') return `${width} · ${t('machines.moldHint.edit')}`;
  if (state === 'busy') return `${width} · ${t('machines.moldHint.busy')}`;
  return width;
}

/** The line under Gauge, only while it can change: "Only RT-4060’s gauges · strips this thick only". */
export const gaugeHint = (moldCode: string, t: Translate = english) => t('machines.gaugeHint', { mold: moldCode });

/** `disabled`: shown greyed and can't be picked (the Slitting planner's gauges that don't fit, FR-SPL-005). */
export interface PickOption { id: string; title: string; sub: string; disabled?: boolean }

const elsewhere = (machines: readonly string[], self: string, t: Translate) => {
  const others = machines.filter((name) => name !== self).sort(byText);
  return others.length > 0 ? t('gauges.on', { machines: others.join(', ') }) : null;
};

/** Mold dropdown (FR-PIP-025): active molds by strip width, searchable; "attached now" and the other machines on it. */
export function moldOptions(molds: readonly Mold[], machine: Pick<Machine, 'name' | 'mold'>, search: string, t: Translate = english): PickOption[] {
  return sortMolds(molds.filter((mold) => mold.isActive && matchesMold(mold, search))).map((mold) => ({
    id: mold.id,
    title: moldLabel(mold),
    sub: [t('machines.forStrips', { width: mm(mold.stripWidthMm) }), mold.id === machine.mold?.id ? t('machines.attachedNow') : null,
      elsewhere(mold.machines, machine.name, t)].filter(Boolean).join(' · '),
  }));
}

export const moldPickHeader = (molds: readonly Pick<Mold, 'isActive'>[], t: Translate = english) =>
  t('machines.moldPickHeader', { molds: countText(t, 'machines.activeMolds', molds.filter((mold) => mold.isActive).length) });

/** Gauge dropdown (FR-PIP-026): active gauges of the chosen mold only, thinnest first. */
export function gaugeOptions(gauges: readonly Gauge[], moldId: string | null, machine: Pick<Machine, 'name' | 'gauge'>,
  t: Translate = english): PickOption[] {
  if (!moldId) return [];
  return gauges.filter((gauge) => gauge.isActive && gauge.moldId === moldId)
    .sort((a, b) => Number(a.fromMm) - Number(b.fromMm) || Number(a.toMm) - Number(b.toMm) || byText(a.name, b.name))
    .map((gauge) => ({
      id: gauge.id,
      title: `${gauge.name} · ${gaugeRange(gauge)}`,
      sub: [gauge.stdKg ? t('machines.kgPerPipe', { kg: decimals(gauge.stdKg) }) : t('machines.noStandard'),
        gauge.id === machine.gauge?.id ? t('machines.attachedNow') : null, elsewhere(gauge.machines, machine.name, t)].filter(Boolean).join(' · '),
    }));
}

export const gaugePickHeader = (moldCode: string, t: Translate = english) => t('machines.gaugePickHeader', { mold: moldCode });

/** "since 28 Nov · also on M1". `others` are the operator's other machines; `day` formats the date (Chinese: 12月5日). */
export function operatorLine(since: string, others: readonly string[], t: Translate = english,
  day: (date: Date) => string = (date) => formatShortDate(toIsoDate(date))): string {
  const line = t('machines.since', { date: day(new Date(since)) });
  return others.length > 0 ? `${line} · ${t('machines.alsoOn', { machines: [...others].sort(byText).join(', ') })}` : line;
}

/** Each operator's machines by name, for "also on" (from the whole machines list). */
export function machinesByOperator(machines: readonly Pick<Machine, 'name' | 'operators'>[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const machine of machines) {
    for (const op of machine.operators) map.set(op.userId, [...(map.get(op.userId) ?? []), machine.name]);
  }
  return map;
}

/** Changes kept on the phone until Save {machine} (FR-SET-006). */
export interface Draft { moldId: string | null; gaugeId: string | null; added: Candidate[]; removed: string[] }

export const draftOf = (machine: Pick<Machine, 'mold' | 'gauge'>): Draft =>
  ({ moldId: machine.mold?.id ?? null, gaugeId: machine.gauge?.id ?? null, added: [], removed: [] });

export const setupChanged = (machine: Pick<Machine, 'mold' | 'gauge'>, draft: Draft) =>
  (machine.mold?.id ?? null) !== draft.moldId || (machine.gauge?.id ?? null) !== draft.gaugeId;

export const hasChanges = (machine: Pick<Machine, 'mold' | 'gauge'>, draft: Draft) =>
  setupChanged(machine, draft) || draft.added.length > 0 || draft.removed.length > 0;

/** Choosing a mold clears the gauge unless the mold stays the same (FR-PIP-026). */
export const chooseMold = (draft: Draft, moldId: string): Draft =>
  (moldId === draft.moldId ? draft : { ...draft, moldId, gaugeId: null });

/** "1 operator added"; "1 operator removed"; "2 operators added · 1 removed"; null when the operators didn't change. */
function operatorChanges(draft: Pick<Draft, 'added' | 'removed'>, t: Translate): string | null {
  const added = draft.added.length;
  const removed = draft.removed.length;
  const parts = [
    added > 0 ? countText(t, 'machines.opsAdded', added) : null,
    removed > 0 ? (added > 0 ? t('machines.removedOnly', { n: removed }) : countText(t, 'machines.opsRemoved', removed)) : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** "No changes"; "Save M3"; "Save M3 (1 operator added)"; "Save M3 (2 operators added · 1 removed)". */
export function setupSaveLabel(name: string, machine: Pick<Machine, 'mold' | 'gauge'>, draft: Draft, t: Translate = english): string {
  if (!hasChanges(machine, draft)) return t('machines.noChanges');
  const operators = operatorChanges(draft, t);
  return operators ? t('machines.saveWith', { name, changes: operators }) : t('molds.save', { code: name });
}

/** FR-SET-013 (SET-MM-LEAVE): leaving machine setup with unsaved changes asks first. */
export const leaveTitle = (name: string, t: Translate = english) => t('machines.leaveTitle', { name });

/** What Leave drops: "1 operator added won’t be saved."; "The mold and gauge change and 1 operator added won’t be saved." */
export function leaveBody(machine: Pick<Machine, 'mold' | 'gauge'>, draft: Draft, t: Translate = english): string {
  const lost = [setupChanged(machine, draft) ? t('machines.lost.setup') : null, operatorChanges(draft, t)].filter(Boolean).join(t('machines.lost.and'));
  return t('machines.lost.line', { lost: lost || t('machines.lost.changes') });
}

/** FR-SET-007: the save would leave the machine with nobody (only asked when someone is being removed). */
export const leavesNoOperator = (machine: Pick<Machine, 'operators'>, draft: Draft) =>
  draft.removed.length > 0 && machine.operators.length - draft.removed.length + draft.added.length === 0;

export const noOperatorTitle = (name: string, t: Translate = english) => t('machines.noOperatorTitle', { name });
export const noOperatorBody = (name: string, t: Translate = english) => t('machines.noOperatorBody', { name });

/** The toast after Save (FR-SET-011): "M3 saved: RT-4060 · 18 G." / "M3 saved: Ali Hassan added." */
export function savedNotice(name: string, parts: { setup: { mold: string; gauge: string } | null; added: string[]; removed: string[] },
  t: Translate = english): string {
  const said = [
    parts.setup ? `${parts.setup.mold} · ${parts.setup.gauge}` : null,
    parts.added.length > 0 ? t('machines.saved.added', { names: parts.added.join(', ') }) : null,
    parts.removed.length > 0 ? t('machines.saved.removed', { names: parts.removed.join(', ') }) : null,
  ].filter(Boolean);
  return t('machines.saved.line', { name, said: said.join(t('machines.saved.sep')) });
}

/**
 * The Assign operator sheet (SET-MM-OPS-PICK; FR-PIP-023, FR-USR-012): people not on a machine first, with their
 * username under the name; then the rest, with "on M4 · stays there".
 */
export function candidateGroups(candidates: readonly Candidate[], machineId: string, exclude: readonly string[], t: Translate = english) {
  const shown = candidates.filter((c) => !c.machineIds.includes(machineId) && !exclude.includes(c.userId))
    .sort((a, b) => byText(a.name, b.name));
  return {
    free: shown.filter((c) => c.machineIds.length === 0).map((c) => ({ ...c, sub: c.username })),
    elsewhere: shown.filter((c) => c.machineIds.length > 0)
      .map((c) => ({ ...c, sub: t('machines.staysThere', { machines: [...c.machineNames].sort(byText).join(', ') }) })),
  };
}

export const addOperatorsLabel = (n: number, t: Translate = english) => (n === 0 ? t('machines.chooseOperators') : countText(t, 'machines.addOperators', n));
export const nobodyLoads = (t: Translate = english) => t('machines.nobodyLoads');

// ---- Machine form (FR-PIP-022, FR-SET-004) ------------------------------------------------------------------------

export type MachineField = 'name' | 'note' | 'active' | 'form';
export const NAME_MAX = 10;
export const NOTE_MAX = 60;

export function nameError(name: string, machines: readonly Pick<Machine, 'id' | 'name'>[], selfId: string | null, t: Translate = english): string | null {
  const text = name.trim();
  if (!text) return t('gauges.error.enterName');
  if (text.length > NAME_MAX) return t('machines.error.nameLength', { max: NAME_MAX });
  const clash = machines.find((machine) => machine.id !== selfId && machine.name.trim().toLowerCase() === text.toLowerCase());
  return clash ? t('machines.error.taken', { name: clash.name }) : null;
}

export const noteError = (note: string, t: Translate = english) => (note.trim().length > NOTE_MAX ? t('machines.error.note', { max: NOTE_MAX }) : null);

/** FR-PIP-022: a busy machine can't be made inactive, in the database's words. */
export function deactivateBlocked(machine: Pick<Machine, 'name' | 'isActive' | 'run'> | undefined, active: boolean, t: Translate = english): string | null {
  return machine && machine.isActive && !active && machine.run ? t('machines.deactivateBlocked', { name: machine.name }) : null;
}

/** Where a save_pipe_machine refusal is shown. */
export function machineErrorPlace(message: string): MachineField {
  // FR-PIP-022: a running process, or strips waiting or still loaded on the machine.
  if (message.includes('process running') || message.includes('strips loaded')) return 'active';
  if (/^name|this name/i.test(message)) return 'name';
  if (/note/i.test(message)) return 'note';
  return 'form';
}

/** "Enter the name", "Save M6", or "Fix the name" / "Fix the note" / "Fix Active" after a failed try. */
export function machineSaveLabel(name: string, firstProblem: MachineField | null, t: Translate = english): string {
  if (firstProblem && firstProblem !== 'form') {
    return t(({ name: 'gauges.fix.name', note: 'machines.fix.note', active: 'gauges.fix.active' } as const)[firstProblem]);
  }
  return name.trim() ? t('molds.save', { code: name.trim() }) : t('gauges.enterName');
}

export const machineAddedNotice = (name: string, t: Translate = english) => t('machines.added', { name: name.trim() });
