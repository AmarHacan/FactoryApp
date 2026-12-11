import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SaveSlittingRecordsInput } from './models';
import type { SlittingRepository } from './repository';

export const slittingQueryKeys = {
  all: ['big-slitting'] as const,
  coils: () => [...slittingQueryKeys.all, 'parent-coils'] as const,
  operations: () => [...slittingQueryKeys.all, 'operations'] as const,
  context: (parentCoilId: string) => [...slittingQueryKeys.all, 'context', parentCoilId] as const,
  // Small slitting's tolerance (FR-SSL-009); Big slitting has none since SLT-003.
  tolerance: () => [...slittingQueryKeys.all, 'tolerance'] as const,
  // Under `all`, so Washing's mutations (which invalidate slittingQueryKeys.all) refresh it too.
  inventory: () => [...slittingQueryKeys.all, 'inventory'] as const,
};

export function useBigSlittingOperations(repository: SlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.operations(), queryFn: () => repository.listOperations() });
}
export function useReadyParentCoils(repository: SlittingRepository) {
  return useQuery({ queryKey: [...slittingQueryKeys.coils(), 'ready'], queryFn: () => repository.listReadyParents() });
}
/** Slit coils waiting for washing (FR-SLT-031). */
export function useSlittingInventory(repository: SlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.inventory(), queryFn: () => repository.listInventory() });
}
export function useSlittingContext(repository: SlittingRepository, parentCoilId: string | undefined) {
  return useQuery({
    queryKey: slittingQueryKeys.context(parentCoilId ?? ''),
    queryFn: () => repository.getContext(parentCoilId as string),
    enabled: Boolean(parentCoilId),
  });
}
/** Completes a Not finished operation whatever is left (FR-SLT-036). */
export function useCompleteOperation(repository: SlittingRepository) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (operationId: string) => repository.completeOperation(operationId),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
        client.invalidateQueries({ queryKey: ['receiving'] }),
      ]);
    },
  });
}
export function useSaveSlittingRecords(repository: SlittingRepository) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveSlittingRecordsInput) => repository.saveRecords(input),
    // Settled, not success: a duplicate ID or a finished parent means someone else changed it; refresh either way.
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
        client.invalidateQueries({ queryKey: ['receiving'] }),
      ]);
    },
  });
}
