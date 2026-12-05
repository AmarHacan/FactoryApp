import { countText, english, type Translate } from '../../i18n/text.ts';

/**
 * Pure mold rules for Settings → Molds (docs/36 FR-PIP-030, 031, FR-SET-001, 004; unit-tested in molds.test.mjs).
 * mm values stay strings, as the database returns them. save_pipe_mold checks every rule again.
 */

export interface Mold {
  id: string;
  code: string;
  widthMm: string | null;
  lengthMm: string | null;
  stripWidthMm: string;
  isActive: boolean;
  /** Names of the machines that have this mold attached (FR-SET-001). */
  machines: string[];
  gaugeCount: number;
}

export interface MoldInput {
  id: string | null;
  code: string;
  widthMm: string | null;
  lengthMm: string | null;
  stripWidthMm: string;
  isActive: boolean;
}

export type MoldField = 'code' | 'width' | 'length' | 'strip' | 'active' | 'form';

/** "200.00" → "200", "40.50" → "40.5". Text that isn't a plain decimal comes back trimmed. */
export function mm(value: string): string {
  const text = value.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return text;
  const [whole = '', fraction = ''] = text.split('.');
  const cut = fraction.replace(/0+$/, '');
  return `${whole.replace(/^0+(?=\d)/, '')}${cut ? `.${cut}` : ''}`;
}

/** Width × length: "40 × 60 mm"; width only (round): "Ø 25 mm"; neither: null. */
export function moldSize(mold: Pick<Mold, 'widthMm' | 'lengthMm'>): string | null {
  if (!mold.widthMm) return null;
  return mold.lengthMm ? `${mm(mold.widthMm)} × ${mm(mold.lengthMm)} mm` : `Ø ${mm(mold.widthMm)} mm`;
}

/** A mold as a field value: "RT-4060 · 40 × 60 mm", or the code alone without a size (gauge form, machine setup). */
export function moldLabel(mold: Pick<Mold, 'code' | 'widthMm' | 'lengthMm'>): string {
  return [mold.code, moldSize(mold)].filter(Boolean).join(' · ');
}

/** List row line (FR-PIP-030): "40 × 60 mm · for 200 mm strips". */
export function moldSubtitle(mold: Pick<Mold, 'widthMm' | 'lengthMm' | 'stripWidthMm'>, t: Translate = english): string {
  return [moldSize(mold), t('molds.forStrips', { width: mm(mold.stripWidthMm) })].filter(Boolean).join(' · ');
}

/** Form preview (FR-PIP-031): "RT-4060 · 40 × 60 mm · for 200 mm strips". */
export function moldPreview(mold: Pick<Mold, 'code' | 'widthMm' | 'lengthMm' | 'stripWidthMm'>, t: Translate = english): string {
  return `${mold.code.trim()} · ${moldSubtitle(mold, t)}`;
}

/** The row badge: the letters before the first "-" or digit ("RT-4060" → "RT"), at most 3. */
export function moldBadge(code: string): string {
  const letters = code.trim().match(/^[A-Za-z]+/)?.[0] ?? code.trim();
  return letters.slice(0, 3).toUpperCase();
}

const byCode = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** FR-PIP-030: active first; then strip width, then code. */
export function sortMolds<T extends Pick<Mold, 'code' | 'stripWidthMm' | 'isActive'>>(molds: readonly T[]): T[] {
  return [...molds].sort((a, b) => Number(b.isActive) - Number(a.isActive)
    || Number(a.stripWidthMm) - Number(b.stripWidthMm) || byCode(a.code, b.code));
}

export function moldsHeader(count: number, t: Translate = english): string {
  return countText(t, 'molds.count', count);
}

export function matchesMold(mold: Mold, search: string): boolean {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  return mold.code.toLowerCase().includes(text) || moldSubtitle(mold).toLowerCase().includes(text);
}

/** FR-PIP-030: ready strip widths that no active mold takes, smallest first, with how many strips are ready. */
export function missingWidths(molds: readonly Pick<Mold, 'stripWidthMm' | 'isActive'>[], readyWidths: readonly string[]) {
  const taken = new Set(molds.filter((mold) => mold.isActive).map((mold) => mm(mold.stripWidthMm)));
  const counts = new Map<string, number>();
  for (const width of readyWidths) {
    const key = mm(width);
    if (!taken.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([width, count]) => ({ width, count })).sort((a, b) => Number(a.width) - Number(b.width));
}

/** "No active mold takes 150 mm strips (4 ready)." — several widths are joined with commas and "or". */
export function missingWidthLine(missing: readonly { width: string; count: number }[], t: Translate = english): string | null {
  if (missing.length === 0) return null;
  const parts = missing.map((item) => t('molds.missing.part', { width: item.width, n: item.count }));
  const list = parts.length === 1 ? parts[0] ?? '' : t('molds.missing.or', { list: parts.slice(0, -1).join(t('molds.missing.comma')), last: parts[parts.length - 1] ?? '' });
  return t('molds.missing.line', { list });
}

/** Edit form line: "On M3, M4 · 3 gauges". */
export function moldUseLine(mold: Pick<Mold, 'machines' | 'gaugeCount'>, t: Translate = english): string {
  const machines = mold.machines.length > 0 ? t('molds.use.on', { machines: [...mold.machines].sort(byCode).join(', ') }) : t('molds.use.noMachine');
  const gauges = mold.gaugeCount === 0 ? t('molds.use.noGauges') : countText(t, 'molds.use.gauges', mold.gaugeCount);
  return `${machines} · ${gauges}`;
}

/** FR-SET-001, the same words as save_pipe_mold: "RT-4060 is on M3, M4. Change their mold first." */
export function deactivateBlocked(mold: Pick<Mold, 'code' | 'machines'>, t: Translate = english): string | null {
  if (mold.machines.length === 0) return null;
  return t('molds.deactivateBlocked', { code: mold.code, machines: [...mold.machines].sort(byCode).join(', ') });
}

export function codeError(code: string, molds: readonly Pick<Mold, 'id' | 'code'>[], selfId: string | null, t: Translate = english): string | null {
  const text = code.trim();
  if (!text) return t('molds.error.enterCode');
  if (text.length > 20) return t('molds.error.codeLength');
  const clash = molds.find((mold) => mold.id !== selfId && mold.code.trim().toLowerCase() === text.toLowerCase());
  return clash ? t('molds.error.taken', { code: clash.code }) : null;
}

/** A size in mm: above 0, at most 2 decimals. Empty is fine unless `required` (`label` names it: "the strip width"). */
/** A size in mm: above 0, at most `places` decimals (molds 2; gauge thickness limits 3, PROP-020). */
export function mmError(value: string, label: string, required: boolean, places = 2, t: Translate = english): string | null {
  const text = value.trim();
  if (!text) return required ? t('molds.error.enter', { label }) : null;
  if (!/^\d+(\.\d+)?$/.test(text)) return t('molds.error.number');
  if (Number(text) <= 0) return t('molds.error.aboveZero');
  if ((text.split('.')[1] ?? '').length > places) return t('molds.error.decimals', { places });
  return null;
}

export function lengthError(width: string, length: string, t: Translate = english): string | null {
  return mmError(length, t('molds.field.length'), false, 2, t) ?? (length.trim() && !width.trim() ? t('molds.error.widthToo') : null);
}

/** Where a save_pipe_mold refusal is shown (field errors sit under their fields). */
export function moldErrorPlace(message: string): MoldField {
  if (message.includes('Change their mold first')) return 'active';
  if (/code/i.test(message)) return 'code';
  if (message.startsWith('Strip width')) return 'strip';
  if (message.startsWith('Length')) return 'length';
  if (message.startsWith('Width')) return 'width';
  return 'form';
}

/** The Save button names what to do next, as in the design: "Save RT-3060", or "Fix the code" after a failed try. */
export function saveLabel(code: string, firstProblem: MoldField | null, t: Translate = english): string {
  if (firstProblem && firstProblem !== 'form') {
    const name = t(({ code: 'molds.field.code', width: 'molds.field.width', length: 'molds.field.length', strip: 'molds.field.strip', active: 'molds.field.active' } as const)[firstProblem]);
    return t('molds.fix', { name });
  }
  return code.trim() ? t('molds.save', { code: code.trim() }) : t('molds.enterCode');
}

export function addedNotice(code: string, t: Translate = english): string {
  return t('molds.added', { code: code.trim() });
}
