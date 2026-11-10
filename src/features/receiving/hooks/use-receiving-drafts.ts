import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateReceivingDraftInput } from '@/src/features/receiving/models/receiving-draft';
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
