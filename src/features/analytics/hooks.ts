import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useInventory, useMachineDays, useMonthRuns, useReadyStrips } from '@/src/features/pipe-making/hooks';
import { useReceivingRegister } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { useRollCandidates, useRollingRuns } from '@/src/features/rolling/hooks';
import { RollingRepository } from '@/src/features/rolling/repository';
import { useBigSlittingOperations } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { useSmallCandidates, useSmallOperations } from '@/src/features/small-slitting/hooks';
import { SmallSlittingRepository } from '@/src/features/small-slitting/repository';
import { useWashCandidates, useWashingRuns } from '@/src/features/washing/hooks';
import { WashingRepository } from '@/src/features/washing/repository';
import type { MachineDay } from '@/src/features/pipe-making/pipe-logic';
import { reportRepository } from './report-repository';
import type { StockInput } from './stock-logic';
import { readFrom, type DateRange } from './range-logic';
import { lastMonth, type MonthRun, type YieldInput } from './yield-logic';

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
 * Yield and waste (FR-ANL-012, 016, 018): the process screens' own lists plus the pipe making processes since the 1st of
 * last month, or since the period before the range if that is earlier. Read only.
 */
export function useYield(now: Date, range?: DateRange): { input: YieldInput; queries: StockQuery[]; loading: boolean; failed: boolean } {
  const slitting = useMemo(() => new SlittingRepository(), []);
  const washingRepo = useMemo(() => new WashingRepository(), []);
  const rollingRepo = useMemo(() => new RollingRepository(), []);
  const smallRepo = useMemo(() => new SmallSlittingRepository(), []);
  const fromIso = runsFrom(now, range);
  const operations = useBigSlittingOperations(slitting);
  const washRuns = useWashingRuns(washingRepo);
  const rollRuns = useRollingRuns(rollingRepo);
  const smallOperations = useSmallOperations(smallRepo);
  const pipeRuns = useMonthRuns(fromIso);
  const queries: StockQuery[] = [operations, washRuns, rollRuns, smallOperations, pipeRuns];
  return {
    input: {
      operations: operations.data ?? [], washRuns: washRuns.data ?? [], rollRuns: rollRuns.data ?? [],
      smallOperations: smallOperations.data ?? [], pipeRuns: pipeRuns.data ?? [],
    },
    queries,
    loading: queries.some((query) => query.isLoading),
    failed: queries.some((query) => query.isError),
  };
}

/** Machine use (FR-ANL-013, 018): the machines (with what is on them now) and the pipe making processes the range needs. */
export function useMachineUse(now: Date, range?: DateRange): {
  machines: MachineDay[]; runs: MonthRun[]; queries: StockQuery[]; loading: boolean; failed: boolean;
} {
  const machines = useMachineDays(null);
  const runs = useMonthRuns(runsFrom(now, range));
  const queries: StockQuery[] = [machines, runs];
  return {
    machines: machines.data ?? [], runs: runs.data ?? [], queries,
    loading: queries.some((query) => query.isLoading), failed: queries.some((query) => query.isError),
  };
}

/** Where the pipe making processes are read from: the 1st of last month, or the period before the range (FR-ANL-018). */
const runsFrom = (now: Date, range?: DateRange) => (range ? readFrom(range, now) : new Date(lastMonth(now).startMs)).toISOString();

/** The daily production report of one factory day (FR-ANL-014); only on the export screen. */
export function useDailyReport(day: string) {
  return useQuery({ queryKey: ['analytics', 'daily-report', day], queryFn: () => reportRepository.dailyReport(day) });
}
