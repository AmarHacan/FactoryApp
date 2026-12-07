import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccess } from '@/src/features/access/hooks';
import { useAuth } from '@/src/features/auth/auth-provider';
import { machinesQueryKeys } from '@/src/features/machines/hooks';
import { salesQueryKeys } from '@/src/features/sales/hooks';
import { smallSlittingQueryKeys } from '@/src/features/small-slitting/hooks';
import { PipeMakingRepository } from './repository';

export const pipeQueryKeys = {
  all: ['pipe-making'] as const,
  myMachines: (userId: string | null, everyActive: boolean) => ['pipe-making', 'my-machines', userId, everyActive] as const,
  ready: () => ['pipe-making', 'ready'] as const,
  lastBundleNo: () => ['pipe-making', 'last-bundle-no'] as const,
  machines: (ids: readonly string[] | null) => ['pipe-making', 'machines', ids ? [...ids].sort().join(',') : 'all'] as const,
  people: () => ['pipe-making', 'people'] as const,
  inventory: () => ['pipe-making', 'inventory'] as const,
  bundle: (id: string) => ['pipe-making', 'bundle', id] as const,
  /** Under all, so every pipe save (complete, correction) reloads it. */
  completedRuns: (fromIso: string, toIso: string) => ['pipe-making', 'completed-runs', fromIso, toIso] as const,
  monthRuns: (fromIso: string) => ['pipe-making', 'month-runs', fromIso] as const,
};

const repository = new PipeMakingRepository();

/**
 * My machines: the machines the person is assigned to; for Admin or with Pipe making › All machines, every active
 * machine (FR-PIP-016c, PIP-035, FR-ACC-008). Operating an unassigned machine still needs Admin in the database.
 */
export function useMyMachines() {
  const { session } = useAuth();
  const { access, can } = useAccess();
  const userId = session?.user.id ?? null;
  // isAdmin too: before PROP-027 is applied the database has no All machines key.
  const everyActive = access.isAdmin || can('pipe_making.all_machines');
  return useQuery({
    queryKey: pipeQueryKeys.myMachines(userId, everyActive),
    queryFn: () => repository.listMyMachines(userId ?? '', everyActive),
    enabled: userId !== null,
  });
}

export function useReadyStrips() {
  return useQuery({ queryKey: pipeQueryKeys.ready(), queryFn: () => repository.listReadyStrips() });
}

/**
 * After any load, start, unload or remove: the machines, the ready strips, Small slitting's inventory (strip status)
 * and Manage machines (busy) reload, whether the call worked or was refused (it may have lost a race).
 */
function useInvalidatePipe() {
  const client = useQueryClient();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: pipeQueryKeys.all }),
    client.invalidateQueries({ queryKey: smallSlittingQueryKeys.all }),
    client.invalidateQueries({ queryKey: machinesQueryKeys.all }),
    // New pipes fill short orders and change free pipes (docs/41 FR-SAL-022).
    client.invalidateQueries({ queryKey: salesQueryKeys.all }),
  ]);
}

export function useLoadStrip() {
  const invalidate = useInvalidatePipe();
  return useMutation({
    mutationFn: ({ stripId, machineId, key }: { stripId: string; machineId: string; key: string }) => repository.loadStrip(stripId, machineId, key),
    onSettled: invalidate,
  });
}

export function useStartRun() {
  const invalidate = useInvalidatePipe();
  return useMutation({
    mutationFn: ({ machineId, key }: { machineId: string; key: string }) => repository.startRun(machineId, key),
    onSettled: invalidate,
  });
}

export function useUnloadStrip() {
  const invalidate = useInvalidatePipe();
  return useMutation({ mutationFn: (stripId: string) => repository.unloadStrip(stripId), onSettled: invalidate });
}

export function useRemoveStrip() {
  const invalidate = useInvalidatePipe();
  return useMutation({ mutationFn: (runStripId: string) => repository.removeStrip(runStripId), onSettled: invalidate });
}

/** Today's last bundle number, read when the Add bundle dialog opens. */
export function useLastBundleNo(enabled: boolean) {
  return useQuery({ queryKey: pipeQueryKeys.lastBundleNo(), queryFn: () => repository.lastBundleNo(), enabled, staleTime: 0 });
}

export function useAddBundle() {
  const invalidate = useInvalidatePipe();
  return useMutation({
    mutationFn: (input: { machineId: string; pipes: number; weightKg: string; key: string }) => repository.addBundle(input),
    onSettled: invalidate,
  });
}

export function useFinishRun() {
  const invalidate = useInvalidatePipe();
  return useMutation({
    mutationFn: (input: Parameters<PipeMakingRepository['finishRun']>[0]) => repository.finishRun(input),
    onSettled: invalidate,
  });
}

export function useCancelRun() {
  const invalidate = useInvalidatePipe();
  return useMutation({ mutationFn: (runId: string) => repository.cancelRun(runId), onSettled: invalidate });
}

/** Machines by id, or every machine (supervision), with their open run, leftovers and today's bundles. */
export function useMachineDays(ids: readonly string[] | null, enabled = true) {
  return useQuery({ queryKey: pipeQueryKeys.machines(ids), queryFn: () => repository.listMachineDays(ids), enabled });
}

/** Names of people in pipe records, as a map by user id (PROP-022). */
export function usePipePeople() {
  const query = useQuery({ queryKey: pipeQueryKeys.people(), queryFn: () => repository.listPeople() });
  return new Map((query.data ?? []).map((person) => [person.userId, person]));
}

export function useInventory(enabled = true) {
  return useQuery({ queryKey: pipeQueryKeys.inventory(), queryFn: () => repository.listInventory(), enabled });
}

/** Processes completed in [from, to) with their waste: Home's waste line (HOM-002). */
export function useCompletedRuns(fromIso: string, toIso: string, enabled = true) {
  return useQuery({ queryKey: pipeQueryKeys.completedRuns(fromIso, toIso), queryFn: () => repository.listCompletedRuns(fromIso, toIso), enabled });
}

/** Pipe making processes since `fromIso`, for Analytics (FR-ANL-012, 013). */
export function useMonthRuns(fromIso: string, enabled = true) {
  return useQuery({ queryKey: pipeQueryKeys.monthRuns(fromIso), queryFn: () => repository.listMonthRuns(fromIso), enabled });
}

export function useBundle(id: string) {
  return useQuery({ queryKey: pipeQueryKeys.bundle(id), queryFn: () => repository.getBundle(id), enabled: id !== '' });
}

export function useCorrectBundle() {
  const invalidate = useInvalidatePipe();
  return useMutation({
    mutationFn: (input: Parameters<PipeMakingRepository['correctBundle']>[0]) => repository.correctBundle(input),
    onSettled: invalidate,
  });
}

/** Pipes locked to Sales orders per size (FR-SAL-023); null before PROP-029. Reloads with every Sales change. */
export function useSizeLocks(enabled = true) {
  return useQuery({ queryKey: salesQueryKeys.pipeLocks(), queryFn: () => repository.sizeLocks(), enabled });
}
