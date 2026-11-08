import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingService } from '@/src/features/receiving/services/receiving.service';
export const receivingQueryKeys = {
  all: ['receiving'] as const,
  drafts: () => [...receivingQueryKeys.all, 'drafts'] as const,
};
/** Injected service keeps hooks independent from Supabase and persistence details. */
export function useReceivingDrafts(service: ReceivingService) {
  return useQuery({ queryKey: receivingQueryKeys.drafts(), queryFn: () => service.listDrafts() });
}
export function useCreateReceivingDraft(service: ReceivingService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReceivingDraftInput) => service.createDraft(input),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: receivingQueryKeys.drafts() }); },
  });
}
