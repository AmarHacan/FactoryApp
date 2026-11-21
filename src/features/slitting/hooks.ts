import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SaveSlittingRecordsInput } from './models';
import type { SlittingRepository } from './repository';

export const slittingQueryKeys = {
  all: ['big-slitting'] as const,
  coils: () => [...slittingQueryKeys.all, 'parent-coils'] as const,
  operations: () => [...slittingQueryKeys.all, 'operations'] as const,
  context: (parentCoilId: string) => [...slittingQueryKeys.all, 'context', parentCoilId] as const,
};

export function useBigSlittingOperations(repository: SlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.operations(), queryFn: () => repository.listOperations() });
}
export function useReadyParentCoils(repository: SlittingRepository) {
  return useQuery({ queryKey: [...slittingQueryKeys.coils(), 'ready'], queryFn: () => repository.listReadyParents() });
}
export function useSlittingContext(repository: SlittingRepository, parentCoilId: string | undefined) {
  return useQuery({
    queryKey: slittingQueryKeys.context(parentCoilId ?? ''),
    queryFn: () => repository.getContext(parentCoilId as string),
    enabled: Boolean(parentCoilId),
  });
}
export function useSaveSlittingRecords(repository: SlittingRepository) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveSlittingRecordsInput) => repository.saveRecords(input),
    // Settled, not success: a duplicate or limit error means someone else changed the parent; refresh either way.
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
        client.invalidateQueries({ queryKey: ['receiving'] }),
      ]);
    },
  });
}
