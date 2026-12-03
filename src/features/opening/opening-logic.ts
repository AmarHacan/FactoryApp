/**
 * Pure rules for Opening stock (docs/39 FR-OPN-002–004, 008; unit-tested in opening.test.mjs). open_stock_save checks
 * every line again and returns its problems per line.
 */

export type StageId = 'coils' | 'slit' | 'in_tank' | 'washed' | 'on_mill' | 'rolled' | 'strips' | 'on_machine' | 'bundles';

export interface Stage {
  id: StageId;
  /** The process group on the stage list. */
  process: string;
  title: string;
  /** Where its items show up: "Receiving › Available". */
  joins: string;
  /** The weight field, named for the stage (FR-OPN-004). */
  weightLabel: string;
}

/** FR-OPN-003: the nine stages in factory order. */
export const STAGES: readonly Stage[] = [
  { id: 'coils', process: 'Receiving', title: 'Coils not slit yet', joins: 'Receiving › Available', weightLabel: 'Weight now' },
  { id: 'slit', process: 'Big slitting', title: 'Slit coils, not washed', joins: 'Washing › Ready to wash', weightLabel: 'Weight now' },
  { id: 'in_tank', process: 'Washing', title: 'In the tank now', joins: 'Washing › In washing', weightLabel: 'Before wash' },
  { id: 'washed', process: 'Washing', title: 'Washed, not rolled', joins: 'Cold rolling › Ready to roll', weightLabel: 'After wash' },
  { id: 'on_mill', process: 'Cold rolling', title: 'On the mill now', joins: 'Cold rolling › In rolling', weightLabel: 'Before rolling' },
  { id: 'rolled', process: 'Cold rolling', title: 'Rolled, not small slit', joins: 'Small slitting › Available coils', weightLabel: 'After rolling' },
  { id: 'strips', process: 'Small slitting', title: 'Strips, not piped', joins: 'Pipe making › Ready strips', weightLabel: 'Weight now' },
  { id: 'on_machine', process: 'Pipe making', title: 'Strip on a machine (part used)', joins: 'Pipe making › On machine', weightLabel: 'Weight left' },
  { id: 'bundles', process: 'Pipe making', title: 'Pipe bundles', joins: 'Pipe making › Inventory', weightLabel: 'Weight' },
];

/**
 * The stages each database part adds (PROP-016 parts 1, 2, ...). Owner 30 Nov: "move step by step for this so we complete
 * incremental working ota in chunks"; a stage is listed only once its screens ship and its part is applied (PM: no row
 * opens an unbuilt screen).
 */
export const STAGES_BY_PART: readonly (readonly StageId[])[] = [
  ['coils'], ['slit', 'in_tank', 'washed', 'on_mill', 'rolled'], ['strips', 'on_machine'],
];

/** The stages that work with database part {part} applied (0: none). */
export const shippedStages = (part: number): StageId[] => STAGES_BY_PART.slice(0, Math.max(0, part)).flat();

/** FR-OPN-011: "From {parent} · {rest}", or {rest} alone beside the Opening tag for an opening item (no parent). */
export const fromParent = (parentCode: string, isOpening: boolean, rest: string): string =>
  (isOpening ? rest : `From ${parentCode} · ${rest}`);

/** The same for a coil strip on a form: "Coil · from {parent}{rest}", or "Coil · opening stock{rest}". */
export const coilFrom = (parentCode: string, isOpening: boolean, rest = ''): string =>
  `Coil · ${isOpening ? 'opening stock' : `from ${parentCode}`}${rest}`;

export const stageById = (id: string): Stage | undefined => STAGES.find((stage) => stage.id === id);

export const MAX_LINES = 50;

export interface Line {
  key: string;
  code: string;
  thicknessMm: string;
  widthMm: string;
  weightKg: string;
  /** Strip on a machine only (FR-OPN-006): the machine it is on; '' until chosen. */
  machineId: string;
}

export type LineField = 'code' | 'thickness_mm' | 'width_mm' | 'weight_kg' | 'machine_id';
export interface LineProblem { line: number; field: LineField; message: string }

/**
 * Add line (FR-OPN-004): the next ID when the last one ends in a number or a dash-letter.
 * GGG-A3 → GGG-A4, KKK-9 → KKK-10, CCC-A → CCC-B, CCC-Z → CCC-AA; otherwise none.
 */
export function nextId(code: string): string {
  const text = code.trim();
  const number = text.match(/^(.*?)(\d+)$/);
  if (number) {
    const [, head = '', digits = ''] = number;
    const next = String(Number(digits) + 1);
    return head + (next.length < digits.length ? next.padStart(digits.length, '0') : next);
  }
  const letters = text.match(/^(.*-)([A-Za-z]+)$/);
  if (!letters) return '';
  const [, head = '', tail = ''] = letters;
  const upper = tail === tail.toUpperCase();
  const chars = tail.toUpperCase().split('');
  let i = chars.length - 1;
  while (i >= 0 && chars[i] === 'Z') { chars[i] = 'A'; i -= 1; }
  if (i < 0) chars.unshift('A'); else chars[i] = String.fromCharCode((chars[i] ?? 'A').charCodeAt(0) + 1);
  const next = chars.join('');
  return head + (upper ? next : next.toLowerCase());
}

/** A new line copies thickness and width from the line above and suggests the next ID (a machine is chosen per line). */
export function lineAfter(previous: Line | undefined, key: string): Line {
  return {
    key, code: previous ? nextId(previous.code) : '', thicknessMm: previous?.thicknessMm ?? '', widthMm: previous?.widthMm ?? '', weightKg: '',
    machineId: '',
  };
}

const DECIMAL = /^\d+(\.\d+)?$/;

/** Above 0 with at most 3 decimals. */
export function measureError(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  if (!DECIMAL.test(text)) return 'Enter a number.';
  if (Number(text) <= 0) return 'More than 0.';
  if ((text.split('.')[1] ?? '').length > 3) return 'At most 3 decimals.';
  return null;
}

const FIELD_NAMES: Record<LineField, string> = {
  code: 'the ID', thickness_mm: 'the thickness', width_mm: 'the width', weight_kg: 'the weight', machine_id: 'the machine',
};

/** A machine a strip can be entered on (FR-OPN-006): active, with a mold and gauge set. */
export interface OpeningMachine { id: string; name: string; moldCode: string; stripWidthMm: string; fromMm: string; toMm: string }

/**
 * The app-side check of every line (the database checks the same, that IDs are free, and that a machine has no strips
 * waiting). For a strip on a machine: the machine is required, once per save, and its mold and gauge set the width and
 * thickness.
 */
export function lineProblems(lines: readonly Line[], machines?: readonly OpeningMachine[]): LineProblem[] {
  const problems: LineProblem[] = [];
  const seen = new Set<string>();
  const seenMachines = new Set<string>();
  lines.forEach((line, index) => {
    const n = index + 1;
    if (machines) {
      const machine = machines.find((item) => item.id === line.machineId);
      if (!machine) problems.push({ line: n, field: 'machine_id', message: 'Choose the machine.' });
      else if (seenMachines.has(machine.id)) problems.push({ line: n, field: 'machine_id', message: `${machine.name} is on another line.` });
      if (machine) seenMachines.add(machine.id);
      if (machine && !measureError(line.widthMm) && line.widthMm.trim() && Number(line.widthMm) !== Number(machine.stripWidthMm)) {
        problems.push({ line: n, field: 'width_mm', message: `${machine.name} takes ${Number(machine.stripWidthMm)} mm strips.` });
      }
      const thickness = Number(line.thicknessMm);
      if (machine && !measureError(line.thicknessMm) && line.thicknessMm.trim()
        && (thickness < Number(machine.fromMm) || thickness > Number(machine.toMm))) {
        problems.push({ line: n, field: 'thickness_mm', message: `${machine.name} takes ${Number(machine.fromMm)} to ${Number(machine.toMm)} mm strips.` });
      }
    }
    const code = line.code.trim().toLowerCase();
    if (!code) problems.push({ line: n, field: 'code', message: 'Enter the ID.' });
    else if (code.length > 40) problems.push({ line: n, field: 'code', message: 'Use at most 40 characters.' });
    else if (seen.has(code)) problems.push({ line: n, field: 'code', message: 'Already used. Check the tag.' });
    if (code) seen.add(code);
    const values: [LineField, string][] = [['thickness_mm', line.thicknessMm], ['width_mm', line.widthMm], ['weight_kg', line.weightKg]];
    for (const [field, value] of values) {
      if (!value.trim()) problems.push({ line: n, field, message: `Enter ${FIELD_NAMES[field]}.` });
      else {
        const error = measureError(value);
        if (error) problems.push({ line: n, field, message: error });
      }
    }
  });
  return problems;
}

/** FR-OPN-008: "Save 3 items", or the first problem: "Enter the ID on line 3", "Fix line 2: ID already used". */
export function saveLabel(count: number, problems: readonly LineProblem[]): string {
  const first = problems[0];
  if (!first) return `Save ${count} item${count === 1 ? '' : 's'}`;
  if (first.message.startsWith('Enter ')) return `Enter ${FIELD_NAMES[first.field]} on line ${first.line}`;
  if (first.message.startsWith('Choose ')) return `Choose ${FIELD_NAMES[first.field]} on line ${first.line}`;
  if (first.field === 'code' && first.message.startsWith('Already used')) return `Fix line ${first.line}: ID already used`;
  return `Fix line ${first.line}: ${first.message.replace(/\.$/, '')}`;
}

/** Whole kg with thousands separators ("36,248"); decimals kept when there are any. */
export function formatKg(kg: number): string {
  const rounded = Math.round(kg * 1000) / 1000;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/** "3 lines · 36,248 kg" (kg only once a weight is typed). */
export function totalLine(lines: readonly Line[]): string {
  const kg = lines.reduce((sum, line) => sum + (measureError(line.weightKg) || !line.weightKg.trim() ? 0 : Number(line.weightKg)), 0);
  const count = `${lines.length} line${lines.length === 1 ? '' : 's'}`;
  return kg > 0 ? `${count} · ${formatKg(kg)} kg` : count;
}

export const savedNotice = (count: number, stage: Stage) =>
  `${count} item${count === 1 ? '' : 's'} saved in ${stage.title}. They are live now.`;

/** A line counts as typed when anything but the copied size is filled. */
export const isTyped = (line: Line) => Boolean(line.code.trim() || line.weightKg.trim() || line.machineId);

/** The machine picker's text: "Machine 3 · RT-4060 · for 200 mm strips · 1.2–1.6 mm". */
export const machineText = (machine: OpeningMachine) =>
  `${machine.name} · ${machine.moldCode} · for ${Number(machine.stripWidthMm)} mm strips · ${Number(machine.fromMm)}–${Number(machine.toMm)} mm`;

/** An entered item as See shows it (FR-OPN-009). */
export interface SeenItem { thicknessMm: string; widthMm: string; weightKg: string; machineName: string | null }

/** See's grey line: "2.00 × 1,250 mm · 18,400 kg", or "Machine 3 · 1.50 × 200 mm · 420 kg left" for a strip on a machine. */
export function itemLine(item: SeenItem, stage: Stage): string {
  const size = `${Number(item.thicknessMm).toFixed(2)} × ${formatKg(Number(item.widthMm))} mm`;
  const kg = `${formatKg(Number(item.weightKg))} kg${stage.id === 'on_machine' ? ' left' : ''}`;
  return [item.machineName, size, kg].filter(Boolean).join(' · ');
}

/** The edit form's fields, filled from a saved item (numbers as typed, without trailing zeros). */
export function lineFromItem(item: SeenItem & { code: string; machineId: string | null }): Line {
  const plain = (value: string) => (value.trim() === '' ? '' : String(Number(value)));
  return {
    key: 'edit', code: item.code, thicknessMm: plain(item.thicknessMm), widthMm: plain(item.widthMm), weightKg: plain(item.weightKg),
    machineId: item.machineId ?? '',
  };
}

/** True when a field differs from the saved item (Save is then offered). */
export const lineChanged = (line: Line, saved: Line) =>
  line.code.trim() !== saved.code.trim() || (['thicknessMm', 'widthMm', 'weightKg'] as const)
    .some((field) => Number(line[field]) !== Number(saved[field]) || line[field].trim() === '');

/** OS-…-DELETE: "Delete KKK?" and what it does. */
export const deleteTitle = (code: string) => `Delete ${code}?`;
export const deleteBody = (stage: Stage) => `It is removed from ${stage.title}. This can’t be undone.`;
