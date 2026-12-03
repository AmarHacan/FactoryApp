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
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const UNKNOWN = 'Unknown user';
export const personName = (person: Person) =>
  person.firstName === null && person.lastName === null ? UNKNOWN : fullName({ firstName: person.firstName ?? '', lastName: person.lastName ?? '' });
export const personFirstName = (person: Person) => person.firstName?.trim() || personName(person);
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
export function machineSubtitle(machine: Pick<Machine, 'mold' | 'gauge' | 'operators'>): string {
  const operators = machine.operators.length > 0
    ? [...machine.operators].sort((a, b) => byText(personName(a), personName(b))).map(personFirstName).join(', ')
    : 'no operator';
  if (!machine.mold) return `No mold · ${operators}`;
  const mold = [machine.mold.code, moldSize(machine.mold)].filter(Boolean).join(' ');
  return [mold, machine.gauge ? machine.gauge.name : 'no gauge', operators].join(' · ');
}

/** FR-PIP-021: active A–Z (M2 before M10), inactive last. */
export function sortMachines<T extends Pick<Machine, 'name' | 'isActive'>>(machines: readonly T[]): T[] {
  return [...machines].sort((a, b) => Number(b.isActive) - Number(a.isActive) || byText(a.name, b.name));
}

/** "5 machines · 2 busy · 1 without operator" (inactive machines aren't counted as without operator). */
export function machinesHeader(machines: readonly Pick<Machine, 'isActive' | 'run' | 'operators'>[]): string {
  const busy = machines.filter((machine) => machineStatus(machine) === 'Busy').length;
  const without = machines.filter((machine) => machine.isActive && machine.operators.length === 0).length;
  return `${plural(machines.length, 'machine')} · ${busy} busy · ${without} without operator`;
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
export function busyLine(run: NonNullable<Machine['run']>): string {
  const by = run.startedBy ? ` (started by ${personFirstName(run.startedBy)})` : '';
  return `Process running since ${hhmm(new Date(run.startedAt))}${by}. Mold and gauge are locked until it ends.`;
}

export const inactiveLine = (name: string) => `${name} is inactive. Turn it on in Edit machine to set it up or use it.`;

export const moldValue = (mold: Machine['mold']) => (mold ? moldLabel(mold) : 'No mold');
export const gaugeValue = (gauge: Machine['gauge']) => (gauge ? `${gauge.name} · ${gaugeRange(gauge)}` : 'No gauge');

/** The line under Mold: why it matters while editable, "locked while running" when busy, the width alone when read-only. */
export function moldHint(mold: Machine['mold'], state: 'edit' | 'busy' | 'view'): string | null {
  if (!mold) return null;
  const width = `For ${mm(mold.stripWidthMm)} mm strips`;
  if (state === 'edit') return `${width} · changing it clears the gauge`;
  if (state === 'busy') return `${width} · locked while running`;
  return width;
}

/** The line under Gauge, only while it can change: "Only RT-4060’s gauges · strips this thick only". */
export const gaugeHint = (moldCode: string) => `Only ${moldCode}’s gauges · strips this thick only`;

/** `disabled`: shown greyed and can't be picked (the Slitting planner's gauges that don't fit, FR-SPL-005). */
export interface PickOption { id: string; title: string; sub: string; disabled?: boolean }

const elsewhere = (machines: readonly string[], self: string) => {
  const others = machines.filter((name) => name !== self).sort(byText);
  return others.length > 0 ? `on ${others.join(', ')}` : null;
};

/** Mold dropdown (FR-PIP-025): active molds by strip width, searchable; "attached now" and the other machines on it. */
export function moldOptions(molds: readonly Mold[], machine: Pick<Machine, 'name' | 'mold'>, search: string): PickOption[] {
  return sortMolds(molds.filter((mold) => mold.isActive && matchesMold(mold, search))).map((mold) => ({
    id: mold.id,
    title: moldLabel(mold),
    sub: [`For ${mm(mold.stripWidthMm)} mm strips`, mold.id === machine.mold?.id ? 'attached now' : null, elsewhere(mold.machines, machine.name)]
      .filter(Boolean).join(' · '),
  }));
}

export const moldPickHeader = (molds: readonly Pick<Mold, 'isActive'>[]) =>
  `${plural(molds.filter((mold) => mold.isActive).length, 'active mold')} · by strip width`;

/** Gauge dropdown (FR-PIP-026): active gauges of the chosen mold only, thinnest first. */
export function gaugeOptions(gauges: readonly Gauge[], moldId: string | null, machine: Pick<Machine, 'name' | 'gauge'>): PickOption[] {
  if (!moldId) return [];
  return gauges.filter((gauge) => gauge.isActive && gauge.moldId === moldId)
    .sort((a, b) => Number(a.fromMm) - Number(b.fromMm) || Number(a.toMm) - Number(b.toMm) || byText(a.name, b.name))
    .map((gauge) => ({
      id: gauge.id,
      title: `${gauge.name} · ${gaugeRange(gauge)}`,
      sub: [gauge.stdKg ? `${decimals(gauge.stdKg)} kg per pipe` : 'No standard weight',
        gauge.id === machine.gauge?.id ? 'attached now' : null, elsewhere(gauge.machines, machine.name)].filter(Boolean).join(' · '),
    }));
}

export const gaugePickHeader = (moldCode: string) => `Gauges of ${moldCode} · thinnest first`;

/** "since 28 Nov · also on M1". `others` are the operator's other machines. */
export function operatorLine(since: string, others: readonly string[]): string {
  const line = `since ${formatShortDate(toIsoDate(new Date(since)))}`;
  return others.length > 0 ? `${line} · also on ${[...others].sort(byText).join(', ')}` : line;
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
function operatorChanges(draft: Pick<Draft, 'added' | 'removed'>): string | null {
  const added = draft.added.length;
  const removed = draft.removed.length;
  const parts = [
    added > 0 ? `${plural(added, 'operator')} added` : null,
    removed > 0 ? (added > 0 ? `${removed} removed` : `${plural(removed, 'operator')} removed`) : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** "No changes"; "Save M3"; "Save M3 (1 operator added)"; "Save M3 (2 operators added · 1 removed)". */
export function setupSaveLabel(name: string, machine: Pick<Machine, 'mold' | 'gauge'>, draft: Draft): string {
  if (!hasChanges(machine, draft)) return 'No changes';
  const operators = operatorChanges(draft);
  return operators ? `Save ${name} (${operators})` : `Save ${name}`;
}

/** FR-SET-013 (SET-MM-LEAVE): leaving machine setup with unsaved changes asks first. */
export const leaveTitle = (name: string) => `Leave ${name} without saving?`;

/** What Leave drops: "1 operator added won’t be saved."; "The mold and gauge change and 1 operator added won’t be saved." */
export function leaveBody(machine: Pick<Machine, 'mold' | 'gauge'>, draft: Draft): string {
  const lost = [setupChanged(machine, draft) ? 'The mold and gauge change' : null, operatorChanges(draft)].filter(Boolean).join(' and ');
  return `${lost || 'Your changes'} won’t be saved.`;
}

/** FR-SET-007: the save would leave the machine with nobody (only asked when someone is being removed). */
export const leavesNoOperator = (machine: Pick<Machine, 'operators'>, draft: Draft) =>
  draft.removed.length > 0 && machine.operators.length - draft.removed.length + draft.added.length === 0;

export const noOperatorTitle = (name: string) => `Leave ${name} with no operator?`;
export const noOperatorBody = (name: string) => `Nobody will see ${name} in My machines until you assign someone.`;

/** The toast after Save (FR-SET-011): "M3 saved: RT-4060 · 18 G." / "M3 saved: Ali Hassan added." */
export function savedNotice(name: string, parts: { setup: { mold: string; gauge: string } | null; added: string[]; removed: string[] }): string {
  const said = [
    parts.setup ? `${parts.setup.mold} · ${parts.setup.gauge}` : null,
    parts.added.length > 0 ? `${parts.added.join(', ')} added` : null,
    parts.removed.length > 0 ? `${parts.removed.join(', ')} removed` : null,
  ].filter(Boolean);
  return `${name} saved: ${said.join('; ')}.`;
}

/**
 * The Assign operator sheet (SET-MM-OPS-PICK; FR-PIP-023, FR-USR-012): people not on a machine first, with their
 * username under the name; then the rest, with "on M4 · stays there".
 */
export function candidateGroups(candidates: readonly Candidate[], machineId: string, exclude: readonly string[]) {
  const shown = candidates.filter((c) => !c.machineIds.includes(machineId) && !exclude.includes(c.userId))
    .sort((a, b) => byText(a.name, b.name));
  return {
    free: shown.filter((c) => c.machineIds.length === 0).map((c) => ({ ...c, sub: c.username })),
    elsewhere: shown.filter((c) => c.machineIds.length > 0)
      .map((c) => ({ ...c, sub: `on ${[...c.machineNames].sort(byText).join(', ')} · stays there` })),
  };
}

export const addOperatorsLabel = (n: number) => (n === 0 ? 'Choose operators' : `Add ${plural(n, 'operator')}`);
export const NOBODY_LOADS =
  'Nobody can load strips yet. In Settings → Users or Roles, tick Pipe making › Load strip for the operators.';

// ---- Machine form (FR-PIP-022, FR-SET-004) ------------------------------------------------------------------------

export type MachineField = 'name' | 'note' | 'active' | 'form';
export const NAME_MAX = 10;
export const NOTE_MAX = 60;

export function nameError(name: string, machines: readonly Pick<Machine, 'id' | 'name'>[], selfId: string | null): string | null {
  const text = name.trim();
  if (!text) return 'Enter the name.';
  if (text.length > NAME_MAX) return `Use at most ${NAME_MAX} characters.`;
  const clash = machines.find((machine) => machine.id !== selfId && machine.name.trim().toLowerCase() === text.toLowerCase());
  return clash ? `“${clash.name}” is already a machine.` : null;
}

export const noteError = (note: string) => (note.trim().length > NOTE_MAX ? `Keep the note to ${NOTE_MAX} characters.` : null);

/** FR-PIP-022: a busy machine can't be made inactive, in the database's words. */
export function deactivateBlocked(machine: Pick<Machine, 'name' | 'isActive' | 'run'> | undefined, active: boolean): string | null {
  return machine && machine.isActive && !active && machine.run ? `${machine.name} has a process running. Finish or cancel it first.` : null;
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
export function machineSaveLabel(name: string, firstProblem: MachineField | null): string {
  if (firstProblem && firstProblem !== 'form') return `Fix ${{ name: 'the name', note: 'the note', active: 'Active' }[firstProblem]}`;
  return name.trim() ? `Save ${name.trim()}` : 'Enter the name';
}

export const machineAddedNotice = (name: string) => `${name.trim()} added. Set its mold, gauge and operators next.`;
