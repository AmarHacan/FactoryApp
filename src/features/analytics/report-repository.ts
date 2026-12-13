import { supabase } from '@/src/lib/supabase';
import type { RawCoilYield } from './coil-yield-logic';
import type { RawFuture, RawLiveSize } from './future-logic';
import type { DailyReport } from './report-logic';
import type { RawProduction } from './production-logic';
import type { RawRangeTotals } from './range-totals';

/**
 * Daily production report (docs/42 FR-ANL-014, 015; PROP-036): both calls refuse without analytics.export. Range totals
 * (FR-ANL-018, PROP-043): needs analytics.view. Each RPC returns one value, so the API's 1000-row limit never applies.
 */
export const reportRepository = {
  /** FR-ANL-015: the database's own check, before the file is built. */
  async exportCheck(): Promise<void> {
    const { error } = await supabase.rpc('analytics_export_check');
    if (error) throw error;
  },
  /** Every production entry of one factory day (YYYY-MM-DD). */
  async dailyReport(day: string, to?: string): Promise<DailyReport> {
    // p_to only for a Period file (FR-ANL-023, PROP-048): a one-day call leaves it out (L-45).
    const { data, error } = await supabase.rpc('analytics_daily_report', { p_day: day, ...(to && to !== day ? { p_to: to } : {}) });
    if (error) throw error;
    return data as DailyReport;
  },
  /** Production report (ANL-007, PROP-048): sums by factory day and process for the days from–to, both included. */
  async productionDays(from: string, to: string): Promise<RawProduction> {
    const { data, error } = await supabase.rpc('analytics_production_days', { p_from: from, p_to: to });
    if (error) throw error;
    return data as RawProduction;
  },
  /** The range [from, to) summed on the server (ANL-006). */
  async rangeTotals(fromIso: string, toIso: string): Promise<RawRangeTotals> {
    const { data, error } = await supabase.rpc('analytics_range_totals', { p_from: fromIso, p_to: toIso });
    if (error) throw error;
    return data as RawRangeTotals;
  },
  /** Coil yield (ANL-011, PROP-064): every HR coil received in the days from–to (both included), traced to pipe. */
  async coilYield(from: string, to: string): Promise<RawCoilYield> {
    const { data, error } = await supabase.rpc('analytics_coil_yield', { p_from: from, p_to: to });
    if (error) throw error;
    return data as RawCoilYield;
  },
  /** Future inventory (ANL-008, PROP-055): the pipes each ready strip and strip on a machine can make. Analytics or Sales Orders view. */
  async futureInventory(): Promise<RawFuture> {
    const { data, error } = await supabase.rpc('analytics_future_inventory');
    if (error) throw error;
    return data as RawFuture;
  },
  /** Sales › Inventory › Live (ANL-008): pipes in the yard per size × gauge with Free and their bundles. */
  async liveInventory(): Promise<{ sizes?: RawLiveSize[] }> {
    const { data, error } = await supabase.rpc('sales_inventory_live');
    if (error) throw error;
    return data as { sizes?: RawLiveSize[] };
  },
};
