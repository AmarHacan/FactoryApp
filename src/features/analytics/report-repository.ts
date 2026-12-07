import { supabase } from '@/src/lib/supabase';
import type { DailyReport } from './report-logic';

/** Daily production report (docs/42 FR-ANL-014, 015; PROP-036). Both calls refuse without analytics.export. */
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
};
