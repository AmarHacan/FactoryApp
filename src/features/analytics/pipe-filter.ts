import { english, type Translate } from '../../i18n/text.ts';
import { inYard, sizeKey, sizeLockText, yardPart, type InventoryBundle } from '../pipe-making/pipe-logic.ts';
import { formatMilli, storedToMilli } from '../slitting/slitting-math.ts';
import { pipeSizes, yardStock, type PipeGauge, type PipeSize } from './stock-logic.ts';

/**
 * Pipe inventory filters (PIP-040; pipe-inventory-frd FR-PIP-043–046, FR-ANL-036), shared by Pipe making › Inventory and
 * Analytics › Pipe inventory so the two never drift apart. Size (one mold at a time), Free to sell, Off weight and Opening
 * combine (AND). Everything counts the yard part of each bundle (SAL-003). Nothing is saved: the screens keep the filter
 * in state, so it resets when they are left.
 */
export interface PipeFilter {
  /** The pipe size (mold) shown, keyed like PipeSize.key; null for all sizes. */
  mold: string | null;
  /** Hide gauges with no free pipes (all locked to Sales orders). */
  free: boolean;
  /** Only bundles outside the gauge's weight tolerance. */
  off: boolean;
  /** Only opening bundles. */
  opening: boolean;
}

export const NO_PIPE_FILTER: PipeFilter = { mold: null, free: false, off: false, opening: false };
export const pipeFilterOn = (filter: PipeFilter) => filter.mold !== null || filter.free || filter.off || filter.opening;

/** Pipes locked to Sales orders per gauge (sizeKey); null or undefined while not known (no Free to sell, no lock text). */
export type PipeLocks = ReadonlyMap<string, number> | null | undefined;

const isOff = (bundle: Pick<InventoryBundle, 'tolerance'>) => bundle.tolerance === 'above' || bundle.tolerance === 'below';
const moldKey = (bundle: Pick<InventoryBundle, 'moldId'>) => bundle.moldId ?? '';

/** Each gauge's pipes in the yard, all of them, whatever the filter (lock text and free pipes are about the whole gauge). */
export function gaugePipes(bundles: readonly InventoryBundle[]): Map<string, number> {
  const pipes = new Map<string, number>();
  for (const bundle of inYard(bundles)) pipes.set(sizeKey(bundle), (pipes.get(sizeKey(bundle)) ?? 0) + yardPart(bundle).pipes);
  return pipes;
}

const freeOf = (pipes: number, locks: PipeLocks, key: string) => Math.max(0, pipes - (locks?.get(key) ?? 0));

/** The bundles in the yard that pass the filter. */
export function filterPipeBundles(bundles: readonly InventoryBundle[], filter: PipeFilter, locks: PipeLocks): InventoryBundle[] {
  const yard = inYard(bundles);
  const full = filter.free ? gaugePipes(yard) : null;
  return yard.filter((bundle) => (filter.mold === null || moldKey(bundle) === filter.mold)
    && (!filter.off || isOff(bundle))
    && (!filter.opening || bundle.isOpening)
    && (!full || freeOf(full.get(sizeKey(bundle)) ?? 0, locks, sizeKey(bundle)) > 0));
}

/** What a filtered pipe inventory screen shows: the sizes in stock (for the sheet) and the sizes, totals and line shown. */
export interface PipeView {
  /** Every size in the yard, largest kg first (the size sheet). */
  all: PipeSize[];
  /** The sizes shown, largest kg first, with bars against the largest shown. */
  sizes: PipeSize[];
  shown: InventoryBundle[];
  /** All the bundles in the yard (the tab count stays this). */
  yard: InventoryBundle[];
  total: { bundles: number; pipes: number; kgMilli: number };
  /** Each gauge's full pipes in the yard. */
  full: Map<string, number>;
  /** The green line when a filter is on (FR-PIP-045); null without a filter. */
  line: string | null;
}

export function pipeView(bundles: readonly InventoryBundle[], filter: PipeFilter, locks: PipeLocks, t: Translate = english): PipeView {
  const yard = inYard(bundles);
  const shown = filterPipeBundles(yard, filter, locks);
  const all = pipeSizes(yard, t);
  const sizes = pipeSizes(shown, t);
  const full = gaugePipes(yard);
  const total = yardStock(shown);
  return { all, sizes, shown, yard, total, full, line: pipeFilterLine(filter, { all, sizes, shown, yard, total, full }, locks, t) };
}

/**
 * The green line (FR-PIP-045): "Showing 1 of 4 sizes", "2,210 of 2,640 pipes free" (Free to sell: each shown gauge's free
 * pipes, at most what is shown of it), "3 of 46 bundles are off weight", "3 of 46 bundles are opening stock", or with both
 * of those "Showing 3 of 46 bundles"; joined with " · " when several chips are on.
 */
export function pipeFilterLine(filter: PipeFilter, view: Omit<PipeView, 'line'>, locks: PipeLocks, t: Translate = english): string | null {
  if (!pipeFilterOn(filter)) return null;
  const parts: string[] = [];
  if (filter.mold !== null) parts.push(t('pipeInv.line.sizes', { n: view.sizes.length, m: view.all.length }));
  if (filter.free) {
    const free = view.sizes.reduce((n, size) => n + size.gauges.reduce((g, gauge) =>
      g + Math.min(gauge.pipes, freeOf(view.full.get(gauge.size.key) ?? 0, locks, gauge.size.key)), 0), 0);
    parts.push(t('pipeInv.line.free', { free: count(free), pipes: count(view.total.pipes) }));
  }
  if (filter.off || filter.opening) {
    const key = filter.off && filter.opening ? 'pipeInv.line.bundles' : filter.off ? 'pipeInv.line.off' : 'pipeInv.line.opening';
    parts.push(t(key, { n: count(view.shown.length), m: count(view.yard.length) }));
  }
  return parts.join(' · ');
}

const count = (n: number) => formatMilli(n * 1000);

/**
 * A gauge line (FR-PIP-043, design steps 2, 6): "16 G" with "2 below" / "1 above"; then "10 bdl · 3 opening" and the Sales
 * lock text on the whole gauge ("280 locked · 420 free", FR-SAL-023). With Off weight the lock text gives way to the limit
 * the bundles crossed ("below 5.0 kg per pipe").
 */
export function gaugeLine(gauge: PipeGauge, full: ReadonlyMap<string, number>, locks: PipeLocks, off: boolean, t: Translate = english) {
  const { latest, bundles } = gauge.size;
  const opening = bundles.filter((bundle) => bundle.isOpening).length;
  const limits = [
    gauge.below > 0 && latest.standard.minKg ? t('pipeInv.belowLimit', { kg: formatMilli(storedToMilli(latest.standard.minKg)) }) : null,
    gauge.above > 0 && latest.standard.maxKg ? t('pipeInv.aboveLimit', { kg: formatMilli(storedToMilli(latest.standard.maxKg)) }) : null,
  ].filter(Boolean);
  const lead = [t('analytics.bdl', { n: bundles.length }), opening > 0 ? t('pipeInv.openingCount', { n: opening }) : null,
    ...(off ? limits : [])].filter(Boolean).join(' · ');
  return {
    name: latest.gaugeName ?? t('pipe.noGauge'),
    below: gauge.below > 0 ? t('pipe.size.below', { n: gauge.below }) : null,
    above: gauge.above > 0 ? t('pipe.size.above', { n: gauge.above }) : null,
    lead,
    lock: off || !locks ? null : sizeLockText(full.get(gauge.size.key) ?? 0, locks.get(gauge.size.key) ?? 0, t),
  };
}

/** Bundle filters the size screen carries (FR-PIP-046): Off weight and Opening, as one route param ("off", "opening", "off,opening"). */
export type BundleOnly = { off: boolean; opening: boolean };
export const onlyParam = (filter: Pick<PipeFilter, 'off' | 'opening'>) =>
  [filter.off ? 'off' : null, filter.opening ? 'opening' : null].filter(Boolean).join(',') || null;
export const parseOnly = (value: string | string[] | undefined): BundleOnly => {
  const parts = String(Array.isArray(value) ? value[0] ?? '' : value ?? '').split(',');
  return { off: parts.includes('off'), opening: parts.includes('opening') };
};

/** The size screen's bundles under a carried filter, and its line "Off weight only · 2 of 12 bundles" (null without one). */
export function sizeOnly<T extends Pick<InventoryBundle, 'tolerance' | 'isOpening'>>(bundles: readonly T[], only: BundleOnly, t: Translate = english) {
  if (!only.off && !only.opening) return { bundles: [...bundles], line: null };
  const shown = bundles.filter((bundle) => (!only.off || isOff(bundle)) && (!only.opening || bundle.isOpening));
  const name = [only.off ? t('pipeInv.off') : null, only.opening ? t('pipeInv.opening') : null].filter(Boolean).join(' + ');
  return { bundles: shown, line: t('pipeInv.only', { filter: name, n: shown.length, m: bundles.length }) };
}

/** "All sizes" with the yard's bundles, or one size "SQ-50 · 14 bdl" (the size sheet, largest kg first). */
export const sizeChipText = (view: Pick<PipeView, 'all'>, mold: string | null, t: Translate = english) =>
  (mold === null ? t('pipeInv.allSizes') : view.all.find((size) => size.key === mold)?.code ?? t('pipe.noMold'));

