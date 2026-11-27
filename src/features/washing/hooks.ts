import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { slittingQueryKeys } from '@/src/features/slitting/hooks';
import type { SaveWashingWeightsInput, StartWashingInput } from './models';
import type { WashingRepository } from './repository';

export const washingQueryKeys = {
  all: ['washing'] as const,
  runs: () => [...washingQueryKeys.all, 'runs'] as const,
  candidates: () => [...washingQueryKeys.all, 'candidates'] as const,
};

export function useWashingRuns(repository: WashingRepository) {
  return useQuery({ queryKey: washingQueryKeys.runs(), queryFn: () => repository.listRuns() });
}
export function useWashCandidates(repository: WashingRepository) {
  return useQuery({ queryKey: washingQueryKeys.candidates(), queryFn: () => repository.listCandidates() });
}

function useInvalidateWashing() {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: washingQueryKeys.all }),
      client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
      // Cold rolling's Ready to roll lists washed coils (literal key: the rolling hooks import this module).
      client.invalidateQueries({ queryKey: ['rolling'] }),
    ]);
  };
}
export function useStartWashing(repository: WashingRepository) {
  const invalidate = useInvalidateWashing();
  return useMutation({ mutationFn: (input: StartWashingInput) => repository.startWashing(input), onSettled: invalidate });
}
export function useSaveWashingWeights(repository: WashingRepository) {
  const invalidate = useInvalidateWashing();
  return useMutation({ mutationFn: (input: SaveWashingWeightsInput) => repository.saveWeights(input), onSettled: invalidate });
}
