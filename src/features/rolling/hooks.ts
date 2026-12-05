import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { slittingQueryKeys } from '@/src/features/slitting/hooks';
import { washingQueryKeys } from '@/src/features/washing/hooks';
import type { FinishRollingInput, StartRollingInput } from './models';
import type { RollingRepository } from './repository';

export const rollingQueryKeys = {
  all: ['rolling'] as const,
  candidates: () => [...rollingQueryKeys.all, 'candidates'] as const,
  runs: () => [...rollingQueryKeys.all, 'runs'] as const,
  weighs: () => [...rollingQueryKeys.all, 'weighs'] as const,
};

export function useRollCandidates(repository: RollingRepository) {
  return useQuery({ queryKey: rollingQueryKeys.candidates(), queryFn: () => repository.listCandidates() });
}
export function useRollingRuns(repository: RollingRepository) {
  return useQuery({ queryKey: rollingQueryKeys.runs(), queryFn: () => repository.listRuns() });
}

/** Whether the database takes the actual weight yet (PROP-025). */
export function useRollingWeighs(repository: RollingRepository) {
  return useQuery({ queryKey: rollingQueryKeys.weighs(), queryFn: () => repository.weighs() });
}

/** A start or finish changes Washing's Inventory and Big Slitting's History too. */
function useInvalidateRolling() {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: rollingQueryKeys.all }),
      client.invalidateQueries({ queryKey: washingQueryKeys.all }),
      client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
      client.invalidateQueries({ queryKey: ['small-slitting'] }),
    ]);
  };
}
export function useStartRolling(repository: RollingRepository) {
  const invalidate = useInvalidateRolling();
  return useMutation({ mutationFn: (input: StartRollingInput) => repository.startRolling(input), onSettled: invalidate });
}
export function useFinishRolling(repository: RollingRepository) {
  const invalidate = useInvalidateRolling();
  return useMutation({ mutationFn: (input: FinishRollingInput) => repository.finishRolling(input), onSettled: invalidate });
}
