import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rollingQueryKeys } from '@/src/features/rolling/hooks';
import { slittingQueryKeys } from '@/src/features/slitting/hooks';
import type { SaveSmallSlittingInput } from './models';
import type { SmallSlittingRepository } from './repository';

export const smallSlittingQueryKeys = {
  all: ['small-slitting'] as const,
  candidates: () => [...smallSlittingQueryKeys.all, 'candidates'] as const,
  operations: () => [...smallSlittingQueryKeys.all, 'operations'] as const,
};

export function useSmallCandidates(repository: SmallSlittingRepository) {
  return useQuery({ queryKey: smallSlittingQueryKeys.candidates(), queryFn: () => repository.listCandidates() });
}
export function useSmallOperations(repository: SmallSlittingRepository) {
  return useQuery({ queryKey: smallSlittingQueryKeys.operations(), queryFn: () => repository.listOperations() });
}
/** The shared slitting tolerance (same key and value as Big Slitting's), cached for 5 minutes. */
export function useSmallTolerance(repository: SmallSlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.tolerance(), queryFn: () => repository.getTolerancePct(), staleTime: 5 * 60_000 });
}
/** A save uses up the rolled coil: Cold rolling's Inventory and Big Slitting's History change too. */
export function useSaveSmallSlitting(repository: SmallSlittingRepository) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveSmallSlittingInput) => repository.save(input),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: smallSlittingQueryKeys.all }),
        client.invalidateQueries({ queryKey: rollingQueryKeys.all }),
        client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
      ]);
    },
  });
}
