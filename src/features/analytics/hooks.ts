import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useInventory, useMachineDays, useReadyStrips } from '@/src/features/pipe-making/hooks';
import { useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { useRollCandidates, useRollingRuns } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import { useSmallCandidates } from '@/src/features/small-slitting/hooks';
import { SmallSlittingRepository } from '@/src/features/small-slitting/repository';
import { useWashCandidates } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import { reportRepository } from './report-repository';
import type { StockInput } from './stock-logic';
import { parseCoilYield } from './coil-yield-logic';
import { liveSizes, parseFuture } from './future-logic';
import { parseProduction } from './production-logic';
import { parseRangeTotals, type RangeTotals } from './range-totals';
import type { Day } from '../home/process-counts';

/** Query state the screens need: loading, failed, when it loaded, and a refetch. */
export type StockQuery = { isLoading: boolean; isError: boolean; dataUpdatedAt: number; refetch: () => unknown };

/**
 * The process screens' own queries (same keys as Home and the tabs), so Analytics can't differ from them (FR-ANL-007)
 * and every save that refreshes a process screen refreshes Analytics too. Everything is read only.
 */
export function useStock(): {
  input: StockInput;
  rollingRuns: ReturnType<typeof useRollingRuns>['data'];
  queries: StockQuery[];
  loading: boolean;
  failed: boolean;
  updatedMs: number;
  refetch: () => Promise<unknown>;
} {
  const receivingService = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const washingRepo = useMemo(() => new WashingRepository(), []);
  const rollingRepo = useMemo(() => new RollingRepository(), []);
  const smallRepo = useMemo(() => new SmallSlittingRepository(), []);

  const register = useReceivingRegister(receivingService);
  const washCandidates = useWashCandidates(washingRepo);
  const rollCandidates = useRollCandidates(rollingRepo);
  const rollRuns = useRollingRuns(rollingRepo);
  const smallCandidates = useSmallCandidates(smallRepo);
  const readyStrips = useReadyStrips();
  const machines = useMachineDays(null);
  const bundles = useInventory();

  const queries: StockQuery[] = [register, washCandidates, rollCandidates, rollRuns, smallCandidates, readyStrips, machines, bundles];
  const client = useQueryClient();
  const refetch = useCallback(() => client.refetchQueries({ type: 'active' }), [client]);
  return {
    input: {
      register: register.data ?? [], washCandidates: washCandidates.data ?? [], rollCandidates: rollCandidates.data ?? [],
      smallCandidates: smallCandidates.data ?? [], readyStrips: readyStrips.data ?? [], machines: machines.data ?? [], bundles: bundles.data ?? [],
    },
    rollingRuns: rollRuns.data,
    queries,
    loading: queries.some((query) => query.isLoading),
    failed: queries.some((query) => query.isError),
    updatedMs: Math.max(0, ...queries.filter((query) => !query.isError).map((query) => query.dataUpdatedAt)),
    refetch,
  };
}

/**
 * Totals of one range [start, end) summed on the server (FR-ANL-012, 013, 016, 017, 018; ANL-006, PROP-043): the
 * waste tile, pipes made, Cold rolling kg, the pipes chart, Yield and waste, and Machine use. Lists were cut at 1000
 * rows by the API (L-41); one function answer is not. Read only; the screens refetch it on focus and on pull down.
 */
export function useRangeTotals(range: Pick<Day, 'startMs' | 'endMs'>): { totals: RangeTotals; query: StockQuery } {
  const query = useQuery({
    queryKey: ['analytics', 'range-totals', range.startMs, range.endMs],
    queryFn: () => reportRepository.rangeTotals(new Date(range.startMs).toISOString(), new Date(range.endMs).toISOString()),
  });
  return { totals: parseRangeTotals(query.data), query };
}

/** The pipe making machines with what is on them now (Machine use, FR-ANL-013). */
export const useMachines = () => useMachineDays(null);

/** Production report (FR-ANL-019–022, ANL-007): what each process made per day and in the range, summed on the server. */
export function useProduction(from: string, to: string) {
  const query = useQuery({
    queryKey: ['analytics', 'production', from, to],
    queryFn: () => reportRepository.productionDays(from, to),
  });
  return { production: parseProduction(query.data), query };
}

/** Coil yield (FR-ANL-040–043, ANL-011): the HR coils received in the days from–to, traced and summed on the server. */
export function useCoilYield(from: string, to: string) {
  const query = useQuery({
    queryKey: ['analytics', 'coil-yield', from, to],
    queryFn: () => reportRepository.coilYield(from, to),
  });
  return { ...parseCoilYield(query.data), query };
}

/** The daily production report of one factory day (FR-ANL-014); only on the export screen. */
export function useDailyReport(day: string) {
  return useQuery({ queryKey: ['analytics', 'daily-report', day], queryFn: () => reportRepository.dailyReport(day) });
}

/** Future inventory (FR-ANL-025–030, 035): one server answer, grouped by the screens. Read only; now only (F6). */
export function useFutureInventory() {
  const query = useQuery({ queryKey: ['analytics', 'future-inventory'], queryFn: () => reportRepository.futureInventory() });
  return { future: parseFuture(query.data), query };
}

/** Sales › Inventory › Live (FR-ANL-034): pipes in stock per size × gauge with Free. */
export function useLiveInventory() {
  const query = useQuery({ queryKey: ['analytics', 'live-inventory'], queryFn: () => reportRepository.liveInventory() });
  return { sizes: liveSizes(query.data), query };
}
