import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SlittingRepository } from './repository';
import type { CreateBigSlittingInput } from './models';
export const slittingQueryKeys = {
  all: ['big-slitting'] as const,
  coils: () => [...slittingQueryKeys.all, 'available-coils'] as const,
  operations: () => [...slittingQueryKeys.all, 'operations'] as const,
};
export function useInventoryCoils(repository: SlittingRepository) {
  return useQuery({ queryKey: [...slittingQueryKeys.all, 'all-coils'], queryFn: () => repository.listInventoryCoils() });
}
export function useAvailableInventoryCoils(repository: SlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.coils(), queryFn: () => repository.listAvailableCoils() });
}
export function useBigSlittingOperations(repository: SlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.operations(), queryFn: () => repository.listOperations() });
}
export function usePostReceivingDraft(repository: SlittingRepository) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (draftId: string) => repository.postReceivingDraft(draftId),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: slittingQueryKeys.coils() }),
        client.invalidateQueries({ queryKey: [...slittingQueryKeys.all, 'all-coils'] }),
        client.invalidateQueries({ queryKey: ['receiving'] }),
      ]);
    },
  });
}
export function useCreateBigSlitting(repository: SlittingRepository) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBigSlittingInput) => repository.createOperation(input),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: slittingQueryKeys.coils() }),
        client.invalidateQueries({ queryKey: [...slittingQueryKeys.all, 'all-coils'] }),
        client.invalidateQueries({ queryKey: slittingQueryKeys.operations() }),
      ]);
    },
  });
}
