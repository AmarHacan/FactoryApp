import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/features/auth/auth-provider';
import { machinesQueryKeys } from '@/src/features/machines/hooks';
import { smallSlittingQueryKeys } from '@/src/features/small-slitting/hooks';
import { PipeMakingRepository } from './repository';

export const pipeQueryKeys = {
  all: ['pipe-making'] as const,
  myMachines: (userId: string | null) => ['pipe-making', 'my-machines', userId] as const,
  ready: () => ['pipe-making', 'ready'] as const,
  lastBundleNo: () => ['pipe-making', 'last-bundle-no'] as const,
};

const repository = new PipeMakingRepository();

export function useMyMachines() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  return useQuery({
    queryKey: pipeQueryKeys.myMachines(userId),
    queryFn: () => repository.listMyMachines(userId ?? ''),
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
