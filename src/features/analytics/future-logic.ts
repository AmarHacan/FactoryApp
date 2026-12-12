/**
 * Future inventory (docs/42 FR-ANL-025–030, ANL-008) and Sales › Inventory Live (FR-ANL-033–035). The server works out,
 * for each ready strip and strip on a machine, the pipe sizes × gauges it fits and how many whole pipes its kg makes
 * (analytics_future_inventory, PROP-055); these pure functions group that answer for the screens. Live is the pipes in
 * the yard per size × gauge with Free (sales_inventory_live). Read only.
 */
import { countText, english, type Translate } from '../../i18n/text.ts';
import { formatDecimal } from '../receiving/services/receiving-format.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';
import { share } from './stock-logic.ts';

type Num = number | string | null | undefined;
const milli = (value: Num) => (value === null || value === undefined ? 0 : storedToMilli(String(value)));
const str = (value: Num) => (value === null || value === undefined ? null : String(value));
const byCode = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '', undefined, { numeric: true, sensitivity: 'base' });

// ---- The server's answers --------------------------------------------------------------------------------------------

export type FutureReason = 'no_size' | 'no_gauge' | 'no_weight';
export interface RawFit { mold_id: string; gauge_id: string; pipes: number; left_kg: Num }
export interface RawFutureStrip {
  id: string; code: string; thickness_mm: Num; width_mm: Num; kg: Num; machine: string | null; fits: RawFit[];
  reason: FutureReason | null; mold_id: string | null; gauge_id: string | null;
}
export interface RawFuture {
  strips?: RawFutureStrip[];
  molds?: { id: string; code: string; width_mm: Num; length_mm: Num; strip_width_mm: Num }[];
  gauges?: { id: string; mold_id: string; name: string; from_mm: Num; to_mm: Num; std_kg: Num }[];
}

export interface FutureMold { id: string; code: string; widthMm: string | null; lengthMm: string | null; stripWidthMm: string }
export interface FutureGauge { id: string; moldId: string; name: string; fromMm: string; toMm: string; stdKg: string | null }
export interface FutureFit { moldId: string; gaugeId: string; pipes: number; leftMilli: number }
export interface FutureStrip {
  id: string; code: string; thicknessMm: string; widthMm: string; kgMilli: number; machine: string | null; fits: FutureFit[];
  reason: FutureReason | null; moldId: string | null; gaugeId: string | null;
}
export interface Future { strips: FutureStrip[]; molds: Map<string, FutureMold>; gauges: Map<string, FutureGauge> }

export function parseFuture(raw: RawFuture | null | undefined): Future {
  return {
    strips: (raw?.strips ?? []).map((s) => ({
      id: s.id, code: s.code, thicknessMm: str(s.thickness_mm) ?? '0', widthMm: str(s.width_mm) ?? '0', kgMilli: milli(s.kg),
      machine: s.machine ?? null, reason: s.reason ?? null, moldId: s.mold_id ?? null, gaugeId: s.gauge_id ?? null,
      fits: (s.fits ?? []).map((f) => ({ moldId: f.mold_id, gaugeId: f.gauge_id, pipes: Number(f.pipes), leftMilli: milli(f.left_kg) })),
    })),
    molds: new Map((raw?.molds ?? []).map((m) => [m.id, { id: m.id, code: m.code, widthMm: str(m.width_mm), lengthMm: str(m.length_mm),
      stripWidthMm: str(m.strip_width_mm) ?? '0' }])),
    gauges: new Map((raw?.gauges ?? []).map((g) => [g.id, { id: g.id, moldId: g.mold_id, name: g.name, fromMm: str(g.from_mm) ?? '0',
      toMm: str(g.to_mm) ?? '0', stdKg: str(g.std_kg) }])),
  };
}

// ---- Sizes (FI-SIZES, FR-ANL-026) ------------------------------------------------------------------------------------

/** One strip in a size × gauge line, with what it makes there. */
export interface LineStrip { strip: FutureStrip; pipes: number; leftMilli: number }
/** One size × gauge: its strips, pipes, kg, kg left over, the machines its strips are on, and the other sizes they fit. */
export interface FutureLine {
  key: string; mold: FutureMold; gauge: FutureGauge; pipes: number; kgMilli: number; leftMilli: number; strips: LineStrip[];
  machines: string[]; alsoFits: { key: string; mold: FutureMold; gauge: FutureGauge; pipes: number }[];
}
export interface FutureSize { mold: FutureMold; pipes: number; kgMilli: number; bar: number; lines: FutureLine[] }

export const lineKey = (moldId: string, gaugeId: string) => `${moldId}:${gaugeId}`;

/** Size × gauge lines, unsorted, with their strips oldest code first. */
function futureLines(future: Future): Map<string, FutureLine> {
  const lines = new Map<string, FutureLine>();
  for (const strip of future.strips) {
    for (const fit of strip.fits) {
      const mold = future.molds.get(fit.moldId);
      const gauge = future.gauges.get(fit.gaugeId);
      if (!mold || !gauge) continue;
      const key = lineKey(fit.moldId, fit.gaugeId);
      const line = lines.get(key) ?? { key, mold, gauge, pipes: 0, kgMilli: 0, leftMilli: 0, strips: [], machines: [], alsoFits: [] };
      line.strips.push({ strip, pipes: fit.pipes, leftMilli: fit.leftMilli });
      line.pipes += fit.pipes;
      line.kgMilli += strip.kgMilli;
      line.leftMilli += fit.leftMilli;
      if (strip.machine && !line.machines.includes(strip.machine)) line.machines.push(strip.machine);
      lines.set(key, line);
    }
  }
  for (const line of lines.values()) {
    line.strips.sort((a, b) => byCode(a.strip.code, b.strip.code));
    line.machines.sort(byCode);
    // The other size × gauge lines these strips also fit ("or RD-32").
    const others = new Set(line.strips.flatMap(({ strip }) => strip.fits.map((fit) => lineKey(fit.moldId, fit.gaugeId))));
    others.delete(line.key);
    line.alsoFits = [...others].map((key) => lines.get(key)).filter((other): other is FutureLine => Boolean(other))
      .map((other) => ({ key: other.key, mold: other.mold, gauge: other.gauge, pipes: other.pipes }))
      .sort((a, b) => byCode(a.mold.code, b.mold.code));
  }
  return lines;
}

/** Sizes most pipes first, each with its gauge lines most pipes first, and a bar against the size with the most pipes. */
export function futureSizes(future: Future): FutureSize[] {
  const sizes = new Map<string, FutureSize>();
  for (const line of futureLines(future).values()) {
    const size = sizes.get(line.mold.id) ?? { mold: line.mold, pipes: 0, kgMilli: 0, bar: 0, lines: [] };
    size.lines.push(line);
    size.pipes += line.pipes;
    size.kgMilli += line.kgMilli;
    sizes.set(line.mold.id, size);
  }
  const list = [...sizes.values()].sort((a, b) => b.pipes - a.pipes || byCode(a.mold.code, b.mold.code));
  const top = list[0]?.pipes ?? 0;
  for (const size of list) {
    size.bar = share(size.pipes, top);
    size.lines.sort((a, b) => b.pipes - a.pipes || byCode(a.gauge.name, b.gauge.name));
  }
  return list;
}

/** One size × gauge line (FI-STRIPS), or null when it has no strips any more. */
export const futureLine = (future: Future, moldId: string, gaugeId: string): FutureLine | null =>
  futureLines(future).get(lineKey(moldId, gaugeId)) ?? null;

/**
 * The summary (FR-ANL-025, 026): every strip and its kg counted once, the sizes it can make, and about how many pipes. A
 * strip that fits several sizes counts once, at the size that makes the most pipes from it ("one stock, either size").
 */
export function futureSummary(future: Future): { strips: number; kgMilli: number; sizes: number; pipes: number } {
  return {
    strips: future.strips.length,
    kgMilli: future.strips.reduce((n, strip) => n + strip.kgMilli, 0),
    sizes: new Set(future.strips.flatMap((strip) => strip.fits.map((fit) => fit.moldId))).size,
    pipes: future.strips.reduce((n, strip) => n + Math.max(0, ...strip.fits.map((fit) => fit.pipes)), 0),
  };
}

// ---- Can't make pipes yet (FI-NOSIZE, FR-ANL-029) ---------------------------------------------------------------------

export interface BlockedGroup { key: string; widthMm: string; thicknessMm: string; reason: FutureReason; mold: string | null; gauge: string | null; strips: number; kgMilli: number }

/** Strips with no fit, by width × thickness and reason, most kg first. */
export function blockedGroups(future: Future): BlockedGroup[] {
  const groups = new Map<string, BlockedGroup>();
  for (const strip of future.strips) {
    if (strip.fits.length > 0 || !strip.reason) continue;
    const mold = strip.moldId ? future.molds.get(strip.moldId)?.code ?? null : null;
    const gauge = strip.gaugeId ? future.gauges.get(strip.gaugeId)?.name ?? null : null;
    const key = [storedToMilli(strip.widthMm), storedToMilli(strip.thicknessMm), strip.reason, strip.moldId, strip.gaugeId].join('|');
    const group = groups.get(key) ?? { key, widthMm: strip.widthMm, thicknessMm: strip.thicknessMm, reason: strip.reason, mold, gauge, strips: 0, kgMilli: 0 };
    group.strips += 1;
    group.kgMilli += strip.kgMilli;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.kgMilli - a.kgMilli || storedToMilli(b.widthMm) - storedToMilli(a.widthMm));
}

/** "No pipe size for 250 mm", "SQ-40: no gauge for 1.4 mm", "SQ-30 · 20 G: no standard weight. Set it in Settings › Gauges". */
export function blockedReason(group: Pick<BlockedGroup, 'reason' | 'widthMm' | 'thicknessMm' | 'mold' | 'gauge'>, t: Translate = english): string {
  if (group.reason === 'no_weight') return t('future.why.noWeight', { mold: group.mold ?? '—', gauge: group.gauge ?? '—' });
  if (group.reason === 'no_gauge') return t('future.why.noGauge', { mold: group.mold ?? '—', mm: formatDecimal(group.thicknessMm) });
  return t('future.why.noSize', { mm: formatDecimal(group.widthMm) });
}

// ---- Text ------------------------------------------------------------------------------------------------------------

export const count = (n: number) => formatMilli(n * 1000);

/** "25×25": the mold's width × length (or its width alone), or null. */
export const moldSize = (mold: Pick<FutureMold, 'widthMm' | 'lengthMm'>) =>
  (mold.widthMm && mold.lengthMm ? `${formatDecimal(mold.widthMm)}×${formatDecimal(mold.lengthMm)}` : mold.widthMm ? formatDecimal(mold.widthMm) : null);

/** "1.00 × 97 mm": strip thickness × width. */
export const stripSize = (strip: Pick<FutureStrip, 'thicknessMm' | 'widthMm'>) => `${formatDecimal(strip.thicknessMm)} × ${formatDecimal(strip.widthMm)} mm`;

/** The gauge line's sub-text: "5 strips" or "on M2 · 2 strips" (the screen adds "or RD-32"). */
export function lineSub(line: Pick<FutureLine, 'strips' | 'machines'>, t: Translate = english): string {
  const strips = countText(t, 'pipe.strips', line.strips.length);
  return line.machines.length > 0 ? `${t('future.onMachine', { machine: line.machines.join(', ') })} · ${strips}` : strips;
}

/** The sum for one strip (FR-ANL-028): "800 kg ÷ 5.2 = 153 · 4.4 kg left". */
export function stripSum(row: LineStrip, gauge: Pick<FutureGauge, 'stdKg'>, t: Translate = english): string {
  return t('future.sum', { kg: formatMilli(row.strip.kgMilli), std: formatMilli(milli(gauge.stdKg)), pipes: count(row.pipes),
    left: formatMilli(row.leftMilli) });
}

/** "0.95–1.05 mm": a gauge's thickness range. */
export const gaugeRange = (gauge: Pick<FutureGauge, 'fromMm' | 'toMm'>) => `${formatDecimal(gauge.fromMm)}–${formatDecimal(gauge.toMm)} mm`;

// ---- Live (SI-LIVE, FR-ANL-034) --------------------------------------------------------------------------------------

export interface RawLiveBundle { id: string; code: string; day: string | null; pipes: number; kg: Num; is_opening: boolean }
export interface RawLiveSize {
  mold_id: string | null; mold_code: string | null; mold_width_mm: Num; mold_length_mm: Num; gauge_id: string | null;
  gauge_name: string | null; pipes: number; free: number; kg: Num; bundles: RawLiveBundle[];
}
export interface LiveBundle { id: string; code: string; day: string | null; pipes: number; kgMilli: number; isOpening: boolean }
export interface LiveGauge { key: string; name: string | null; pipes: number; free: number; kgMilli: number; bundles: LiveBundle[] }
export interface LiveSize { key: string; code: string | null; widthMm: string | null; lengthMm: string | null; pipes: number; free: number; bundles: number; gauges: LiveGauge[] }

/** Sizes most pipes first, gauges most pipes first; a gauge keeps its bundles newest first (the server's order). */
export function liveSizes(raw: { sizes?: RawLiveSize[] } | null | undefined): LiveSize[] {
  const sizes = new Map<string, LiveSize>();
  for (const row of raw?.sizes ?? []) {
    const key = row.mold_id ?? '';
    const size = sizes.get(key) ?? { key, code: row.mold_code, widthMm: str(row.mold_width_mm), lengthMm: str(row.mold_length_mm), pipes: 0, free: 0, bundles: 0, gauges: [] };
    const bundles = (row.bundles ?? []).map((b) => ({ id: b.id, code: b.code, day: b.day, pipes: Number(b.pipes), kgMilli: milli(b.kg), isOpening: b.is_opening === true }));
    size.gauges.push({ key: `${key}:${row.gauge_id ?? ''}`, name: row.gauge_name, pipes: Number(row.pipes), free: Number(row.free), kgMilli: milli(row.kg), bundles });
    size.pipes += Number(row.pipes);
    size.free += Number(row.free);
    size.bundles += bundles.length;
    sizes.set(key, size);
  }
  const list = [...sizes.values()].sort((a, b) => b.pipes - a.pipes || byCode(a.code, b.code));
  for (const size of list) size.gauges.sort((a, b) => b.pipes - a.pipes || byCode(a.name, b.name));
  return list;
}

export const liveSummary = (sizes: readonly LiveSize[]) => ({
  pipes: sizes.reduce((n, size) => n + size.pipes, 0),
  free: sizes.reduce((n, size) => n + size.free, 0),
  bundles: sizes.reduce((n, size) => n + size.bundles, 0),
});
