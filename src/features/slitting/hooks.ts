import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SlittingRepository } from './repository';
import type { CreateBigSlittingInput } from './models';
export const slittingQueryKeys = {
  all: ['big-slitting'] as const,
  coils: () => [...slittingQueryKeys.all, 'parent-coils'] as const,
  operations: () => [...slittingQueryKeys.all, 'operations'] as const,
};
export function useParentCoils(r: SlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.coils(), queryFn: () => r.listParentCoils() });
}
export function useAvailableParentCoils(r: SlittingRepository) {
  return useQuery({ queryKey: [...slittingQueryKeys.coils(), 'available'], queryFn: () => r.listAvailableCoils() });
}
// Kept as aliases while screens are migrated in the same release.
export const useInventoryCoils = useParentCoils;
export const useAvailableInventoryCoils = useAvailableParentCoils;
export function useBigSlittingOperations(r: SlittingRepository) {
  return useQuery({ queryKey: slittingQueryKeys.operations(), queryFn: () => r.listOperations() });
}
function useInvalidate() {
  const client = useQueryClient();
  return async () => Promise.all([
    client.invalidateQueries({ queryKey: slittingQueryKeys.coils() }),
    client.invalidateQueries({ queryKey: slittingQueryKeys.operations() }),
    client.invalidateQueries({ queryKey: ['receiving'] }),
  ]);
}
export function usePostReceivingDraft(r: SlittingRepository) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => r.postReceivingDraft(id), onSuccess: invalidate });
}
export function useCreateBigSlitting(r: SlittingRepository) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (input: CreateBigSlittingInput) => r.createOperation(input), onSuccess: invalidate });
}
export function useCompleteBigSlitting(r: SlittingRepository) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => r.completeOperation(id), onSuccess: invalidate });
}
