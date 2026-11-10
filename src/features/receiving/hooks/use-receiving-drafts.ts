import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateReceivingDraftInput, UpdateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingService } from '@/src/features/receiving/services/receiving.service';
export const receivingQueryKeys = {
  all: ['receiving'] as const, drafts: () => [...receivingQueryKeys.all, 'drafts'] as const,
  audit: (draftId: string) => [...receivingQueryKeys.all, 'audit', draftId] as const,
};
export function useReceivingDrafts(service: ReceivingService) { return useQuery({ queryKey: receivingQueryKeys.drafts(), queryFn: () => service.listDrafts() }); }
export function useReceivingDraftAudit(service: ReceivingService, draftId: string) { return useQuery({ queryKey: receivingQueryKeys.audit(draftId), queryFn: () => service.listAuditEvents(draftId), enabled: Boolean(draftId) }); }
export function useCreateReceivingDraft(service: ReceivingService) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (input: CreateReceivingDraftInput) => service.createDraft(input), onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: receivingQueryKeys.drafts() }); } });
}
export function useUpdateReceivingDraft(service: ReceivingService) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (input: UpdateReceivingDraftInput) => service.updateDraft(input), onSuccess: async (draft) => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: receivingQueryKeys.drafts() }), queryClient.invalidateQueries({ queryKey: receivingQueryKeys.audit(draft.id) })]);
  } });
}
export function useDeleteReceivingDraft(service: ReceivingService) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (id: string) => service.deleteDraft(id), onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: receivingQueryKeys.drafts() }); } });
}
