import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { gaugesQueryKeys } from '@/src/features/gauges/hooks';
import { moldsQueryKeys } from '@/src/features/molds/hooks';
import type { MachineInput } from './machines-logic';
import { MachinesRepository } from './repository';

export const machinesQueryKeys = {
  all: ['machines'] as const,
  list: () => ['machines', 'list'] as const,
  candidates: () => ['machines', 'candidates'] as const,
};

const repository = new MachinesRepository();

export function useMachines() {
  return useQuery({ queryKey: machinesQueryKeys.list(), queryFn: () => repository.listMachines() });
}

/** The Assign operator list; only loaded with Assign operators (the database refuses it otherwise). */
export function useOperatorCandidates(enabled: boolean) {
  return useQuery({ queryKey: machinesQueryKeys.candidates(), queryFn: () => repository.listCandidates(), enabled });
}

/** After any machine change: machines, candidates, and the Molds and Gauges lists (their "on M3" lines) reload. */
function useInvalidateMachines() {
  const client = useQueryClient();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: machinesQueryKeys.all }),
    client.invalidateQueries({ queryKey: moldsQueryKeys.all }),
    client.invalidateQueries({ queryKey: gaugesQueryKeys.all }),
  ]);
}

export function useSaveMachine() {
  const invalidate = useInvalidateMachines();
  return useMutation({ mutationFn: (input: MachineInput) => repository.saveMachine(input), onSuccess: invalidate });
}

export interface SetupSave {
  machineId: string;
  /** Only when mold or gauge changed. */
  setup: { moldId: string | null; gaugeId: string | null } | null;
  add: string[];
  remove: string[];
}

/**
 * Save {machine} (FR-SET-006): mold and gauge first, then added and removed operators. Each call is its own
 * transaction; if one is refused the rest stop, and the lists reload either way so the screen shows what was saved.
 */
export function useSaveSetup() {
  const invalidate = useInvalidateMachines();
  return useMutation({
    mutationFn: async ({ machineId, setup, add, remove }: SetupSave) => {
      if (setup) await repository.setSetup(machineId, setup.moldId, setup.gaugeId);
      for (const userId of add) await repository.assign(userId, machineId);
      for (const userId of remove) await repository.unassign(userId, machineId);
    },
    onSettled: invalidate,
  });
}
