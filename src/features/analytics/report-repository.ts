import { supabase } from '@/src/lib/supabase';
import type { DailyReport } from './report-logic';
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
  async dailyReport(day: string): Promise<DailyReport> {
    const { data, error } = await supabase.rpc('analytics_daily_report', { p_day: day });
    if (error) throw error;
    return data as DailyReport;
  },
  /** The range [from, to) summed on the server (ANL-006). */
  async rangeTotals(fromIso: string, toIso: string): Promise<RawRangeTotals> {
    const { data, error } = await supabase.rpc('analytics_range_totals', { p_from: fromIso, p_to: toIso });
    if (error) throw error;
    return data as RawRangeTotals;
  },
};
