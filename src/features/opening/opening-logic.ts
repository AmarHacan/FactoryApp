import { countText, english, type TextKey, type Translate } from '../../i18n/text.ts';

/**
 * Pure rules for Opening stock (docs/39 FR-OPN-002–004, 008; unit-tested in opening.test.mjs). open_stock_save checks
 * every line again and returns its problems per line.
 */
import { english, type Translate } from '../../i18n/text.ts';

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
  ['coils'], ['slit', 'in_tank', 'washed', 'on_mill', 'rolled'], ['strips', 'on_machine'], ['bundles'],
];

/** The stages that work with database part {part} applied (0: none). */
export const shippedStages = (part: number): StageId[] => STAGES_BY_PART.slice(0, Math.max(0, part)).flat();

/** FR-OPN-011: "From {parent} · {rest}", or {rest} alone beside the Opening tag for an opening item (no parent). */
export const fromParent = (parentCode: string, isOpening: boolean, rest: string, t: Translate = english): string =>
  (isOpening ? rest : t('opening.fromParent', { parent: parentCode, rest }));

/** The same for a coil strip on a form: "Coil · from {parent}{rest}", or "Coil · opening stock{rest}". */
export const coilFrom = (parentCode: string, isOpening: boolean, rest = '', t: Translate = english): string =>
  (isOpening ? t('opening.coilOpening', { rest }) : t('opening.coilFrom', { parent: parentCode, rest }));

export const stageById = (id: string): Stage | undefined => STAGES.find((stage) => stage.id === id);

/** A stage's words in the app language (the English ones are STAGES' own). */
export function stageText(stage: Stage, t: Translate = english): Pick<Stage, 'process' | 'title' | 'joins' | 'weightLabel'> {
  const line = (part: 'process' | 'title' | 'joins' | 'weight') => t(`opening.stage.${stage.id}.${part}` as TextKey);
  return { process: line('process'), title: line('title'), joins: line('joins'), weightLabel: line('weight') };
}

export const MAX_LINES = 50;

export interface Line {
  key: string;
  code: string;
  thicknessMm: string;
  widthMm: string;
  weightKg: string;
  /** Strip on a machine only (FR-OPN-006): the machine it is on; '' until chosen. */
  machineId: string;
  /** Pipe bundles only (FR-OPN-007): pipes in the bundle. */
  pipes: string;
}

export type LineField = 'code' | 'thickness_mm' | 'width_mm' | 'weight_kg' | 'machine_id' | 'pipes_qty' | 'mold_id' | 'gauge_id';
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

/** A new line copies the size (thickness and width, or pipes) from the line above and suggests the next ID (a machine is chosen per line). */
export function lineAfter(previous: Line | undefined, key: string): Line {
  return {
    key, code: previous ? nextId(previous.code) : '', thicknessMm: previous?.thicknessMm ?? '', widthMm: previous?.widthMm ?? '', weightKg: '',
    machineId: '', pipes: previous?.pipes ?? '',
  };
}

const DECIMAL = /^\d+(\.\d+)?$/;

/** Above 0 with at most 3 decimals. */
export function measureError(value: string, t: Translate = english): string | null {
  const text = value.trim();
  if (!text) return null;
  if (!DECIMAL.test(text)) return t('opening.error.number');
  if (Number(text) <= 0) return t('opening.error.aboveZero');
  if ((text.split('.')[1] ?? '').length > 3) return t('opening.error.decimals');
  return null;
}

const FIELD_NAMES: Record<LineField, TextKey> = {
  code: 'opening.field.code', thickness_mm: 'opening.field.thickness', width_mm: 'opening.field.width', weight_kg: 'opening.field.weight',
  machine_id: 'opening.field.machine', pipes_qty: 'opening.field.pipes', mold_id: 'opening.field.mold', gauge_id: 'opening.field.gauge',
};

/** A machine a strip can be entered on (FR-OPN-006): active, with a mold and gauge set. */
export interface OpeningMachine { id: string; name: string; moldCode: string; stripWidthMm: string; fromMm: string; toMm: string }

/**
 * The app-side check of every line (the database checks the same, that IDs are free, and that a machine has no strips
 * waiting). For a strip on a machine: the machine is required, once per save, and its mold and gauge set the width and
 * thickness.
 */
export function lineProblems(lines: readonly Line[], machines?: readonly OpeningMachine[], t: Translate = english): LineProblem[] {
  const problems: LineProblem[] = [];
  const seen = new Set<string>();
  const seenMachines = new Set<string>();
  lines.forEach((line, index) => {
    const n = index + 1;
    if (machines) {
      const machine = machines.find((item) => item.id === line.machineId);
      if (!machine) problems.push({ line: n, field: 'machine_id', message: t('opening.error.chooseMachine') });
      else if (seenMachines.has(machine.id)) problems.push({ line: n, field: 'machine_id', message: t('opening.error.machineTwice', { name: machine.name }) });
      if (machine) seenMachines.add(machine.id);
      if (machine && !measureError(line.widthMm) && line.widthMm.trim() && Number(line.widthMm) !== Number(machine.stripWidthMm)) {
        problems.push({ line: n, field: 'width_mm', message: t('opening.error.width', { name: machine.name, width: Number(machine.stripWidthMm) }) });
      }
      const thickness = Number(line.thicknessMm);
      if (machine && !measureError(line.thicknessMm) && line.thicknessMm.trim()
        && (thickness < Number(machine.fromMm) || thickness > Number(machine.toMm))) {
        problems.push({ line: n, field: 'thickness_mm', message: t('opening.error.thickness', { name: machine.name, from: Number(machine.fromMm), to: Number(machine.toMm) }) });
      }
    }
    const code = line.code.trim().toLowerCase();
    if (!code) problems.push({ line: n, field: 'code', message: t('opening.error.enterId') });
    else if (code.length > 40) problems.push({ line: n, field: 'code', message: t('opening.error.idLength') });
    else if (seen.has(code)) problems.push({ line: n, field: 'code', message: t('opening.error.used') });
    if (code) seen.add(code);
    const values: [LineField, string][] = [['thickness_mm', line.thicknessMm], ['width_mm', line.widthMm], ['weight_kg', line.weightKg]];
    for (const [field, value] of values) {
      if (!value.trim()) problems.push({ line: n, field, message: t('opening.error.enter', { field: t(FIELD_NAMES[field]) }) });
      else {
        const error = measureError(value, t);
        if (error) problems.push({ line: n, field, message: error });
      }
    }
  });
  return problems;
}

/**
 * FR-OPN-007 (PM 30 Nov, point 8): an ID the app itself gives, DDMMYY-n with a real date, dated today or later (`today` is
 * the factory day, YYYY-MM-DD). The app would give it to a later bundle, so it is refused; past dates are old tags.
 */
export function isAppBundleCode(code: string, today: string): boolean {
  const match = code.trim().match(/^(\d{2})(\d{2})(\d{2})-\d+$/);
  if (!match) return false;
  const [, dd = '', mm = '', yy = ''] = match;
  const day = new Date(Date.UTC(2000 + Number(yy), Number(mm) - 1, Number(dd)));
  if (day.getUTCDate() !== Number(dd) || day.getUTCMonth() !== Number(mm) - 1) return false;
  return `20${yy}-${mm}-${dd}` >= today;
}

export const APP_BUNDLE_CODE = 'IDs like 301126-4 are given by the app. Leave it empty to get one.';
export const appBundleCode = (t: Translate = english) => t('opening.error.appCode');

/** Pipe bundles (FR-OPN-007): the mold and gauge chosen once for all lines. */
export interface BundleSetup { moldId: string; gaugeId: string }

/**
 * The app-side check of the bundle lines (the database checks the same, and that IDs are free): mold and gauge first
 * (reported on line 1), then per line an optional ID (not the app's own form), whole pipes above 0 and the weight.
 */
export function bundleProblems(lines: readonly Line[], setup: BundleSetup, today: string, t: Translate = english): LineProblem[] {
  const problems: LineProblem[] = [];
  if (!setup.moldId) problems.push({ line: 1, field: 'mold_id', message: t('opening.error.chooseMold') });
  else if (!setup.gaugeId) problems.push({ line: 1, field: 'gauge_id', message: t('opening.error.chooseGauge') });
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    const n = index + 1;
    const code = line.code.trim().toLowerCase();
    if (code.length > 40) problems.push({ line: n, field: 'code', message: t('opening.error.idLength') });
    else if (code && isAppBundleCode(code, today)) problems.push({ line: n, field: 'code', message: appBundleCode(t) });
    else if (seen.has(code)) problems.push({ line: n, field: 'code', message: t('opening.error.used') });
    if (code) seen.add(code);
    if (!line.pipes.trim()) problems.push({ line: n, field: 'pipes_qty', message: t('opening.error.enterPipes') });
    else if (!/^\d{1,9}$/.test(line.pipes.trim()) || Number(line.pipes) <= 0) problems.push({ line: n, field: 'pipes_qty', message: t('opening.error.wholePipes') });
    if (!line.weightKg.trim()) problems.push({ line: n, field: 'weight_kg', message: t('opening.error.enterWeight') });
    else {
      const error = measureError(line.weightKg, t);
      if (error) problems.push({ line: n, field: 'weight_kg', message: error });
    }
  });
  return problems;
}

/** FR-OPN-008: "Save 3 items", or the first problem: "Enter the ID on line 3", "Fix line 2: ID already used". */
export function saveLabel(count: number, problems: readonly LineProblem[], t: Translate = english): string {
  const first = problems[0];
  if (!first) return countText(t, 'opening.save', count);
  const field = t(FIELD_NAMES[first.field]);
  // Mold and gauge are chosen once for all lines (FR-OPN-007).
  if (first.field === 'mold_id' || first.field === 'gauge_id') return t('opening.label.choose', { field });
  // The app's own problems in the app language; a database problem by its (English) words.
  const message = first.message;
  const enter = [t('opening.error.enterId'), t('opening.error.enterPipes'), t('opening.error.enterWeight'), t('opening.error.enter', { field })];
  const kind = enter.includes(message) || message.startsWith('Enter ') ? 'enter'
    : message === t('opening.error.chooseMachine') || message.startsWith('Choose ') ? 'choose'
      : message === t('opening.error.used') || message.startsWith('Already used') ? 'used' : undefined;
  if (kind === 'enter') return t('opening.label.enterOn', { field, line: first.line });
  if (kind === 'choose') return t('opening.label.chooseOn', { field, line: first.line });
  if (kind === 'used' && first.field === 'code') return t('opening.label.used', { line: first.line });
  return t('opening.label.fix', { line: first.line, message: first.message.replace(/[.。]$/, '') });
}

/** Whole kg with thousands separators ("36,248"); decimals kept when there are any. */
export function formatKg(kg: number): string {
  const rounded = Math.round(kg * 1000) / 1000;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/** "3 lines · 36,248 kg" (kg only once a weight is typed). */
export function totalLine(lines: readonly Line[], t: Translate = english): string {
  const kg = lines.reduce((sum, line) => sum + (measureError(line.weightKg) || !line.weightKg.trim() ? 0 : Number(line.weightKg)), 0);
  const count = countText(t, 'opening.lines', lines.length);
  return kg > 0 ? `${count} · ${formatKg(kg)} kg` : count;
}

export const savedNotice = (count: number, stage: Stage, t: Translate = english) =>
  t('opening.saved', { items: countText(t, 'opening.items', count), stage: stageText(stage, t).title });

/** A line counts as typed when anything but the copied size (or pipes) is filled. */
export const isTyped = (line: Line) => Boolean(line.code.trim() || line.weightKg.trim() || line.machineId);

/** The machine picker's text: "Machine 3 · RT-4060 · for 200 mm strips · 1.2–1.6 mm". */
export const machineText = (machine: OpeningMachine, t: Translate = english) =>
  `${machine.name} · ${machine.moldCode} · ${t('molds.forStrips', { width: Number(machine.stripWidthMm) })} · ${Number(machine.fromMm)}–${Number(machine.toMm)} mm`;

/** An entered item as See shows it (FR-OPN-009). Bundles carry pipes and their mold and gauge instead of a size. */
export interface SeenItem {
  thicknessMm: string; widthMm: string; weightKg: string; machineName: string | null;
  pipesQty: string; moldCode: string | null; gaugeName: string | null;
}

/**
 * See's grey line: "2.00 × 1,250 mm · 18,400 kg"; "Machine 3 · 1.50 × 200 mm · 420 kg left" for a strip on a machine;
 * "RT-4060 · 16 G · 120 pipes · 1,450 kg" for a bundle.
 */
export function itemLine(item: SeenItem, stage: Stage, t: Translate = english): string {
  const weight = formatKg(Number(item.weightKg));
  const kg = stage.id === 'on_machine' ? t('opening.kgLeft', { kg: weight }) : `${weight} kg`;
  if (stage.id === 'bundles') {
    return [item.moldCode, item.gaugeName, t(item.pipesQty === '1' ? 'opening.pipes.one' : 'opening.pipes.other', { n: item.pipesQty }), kg]
      .filter(Boolean).join(' · ');
  }
  const size = `${Number(item.thicknessMm).toFixed(2)} × ${formatKg(Number(item.widthMm))} mm`;
  return [item.machineName, size, kg].filter(Boolean).join(' · ');
}

const plain = (value: string) => (value.trim() === '' ? '' : String(Number(value)));

/** The edit form's fields, filled from a saved item (numbers as typed, without trailing zeros). */
export function lineFromItem(item: SeenItem & { code: string; machineId: string | null }): Line {
  return {
    key: 'edit', code: item.code, thicknessMm: plain(item.thicknessMm), widthMm: plain(item.widthMm), weightKg: plain(item.weightKg),
    machineId: item.machineId ?? '', pipes: plain(item.pipesQty),
  };
}

/** True when a field differs from the saved item (Save is then offered); an emptied field counts as changed. */
export const lineChanged = (line: Line, saved: Line) =>
  line.code.trim() !== saved.code.trim() || (['thicknessMm', 'widthMm', 'weightKg', 'pipes'] as const)
    .some((field) => plain(line[field]) !== plain(saved[field]));

/**
 * The edit form's own check (the database checks again): a bundle's pipes and weight, and its ID unless it is the one
 * it has (an ID the app gave stays); other stages as a line on the Add screen, without the machine (it is fixed).
 */
export function editProblems(line: Line, saved: Line, stage: Stage, today: string, t: Translate = english): LineProblem[] {
  if (stage.id === 'bundles') {
    const same = line.code.trim().toLowerCase() === saved.code.trim().toLowerCase();
    return bundleProblems([line], { moldId: 'fixed', gaugeId: 'fixed' }, today, t)
      .filter((problem) => !(same && problem.field === 'code'));
  }
  return lineProblems([line], undefined, t).filter((problem) => problem.field !== 'machine_id');
}

/** OS-…-DELETE: "Delete KKK?" and what it does. */
export const deleteTitle = (code: string, t: Translate = english) => t('delete.title', { label: code });
export const deleteBody = (stage: Stage, t: Translate = english) => t('opening.deleteBody', { stage: stageText(stage, t).title });
