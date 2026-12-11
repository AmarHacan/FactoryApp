import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateReceivingDraftInput, ReceivingRegisterEntry } from '@/src/features/receiving/models/receiving-draft';
import type { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { slittingQueryKeys } from '@/src/features/slitting/hooks';

export const receivingQueryKeys = {
  all: ['receiving'] as const,
  register: () => [...receivingQueryKeys.all, 'register'] as const,
  history: (draftId: string) => [...receivingQueryKeys.all, 'history', draftId] as const,
};

function useInvalidateReceiving() {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: receivingQueryKeys.all }),
      client.invalidateQueries({ queryKey: slittingQueryKeys.coils() }),
    ]);
  };
}

export function useReceivingRegister(service: ReceivingService) {
  return useQuery({ queryKey: receivingQueryKeys.register(), queryFn: () => service.listRegister() });
}
export function useReceivingHistory(service: ReceivingService, entry: ReceivingRegisterEntry | null) {
  return useQuery({
    queryKey: receivingQueryKeys.history(entry?.id ?? ''),
    queryFn: () => service.getHistory(entry as ReceivingRegisterEntry),
    enabled: entry !== null,
  });
}
const editRepository = new SupabaseReceivingRepository();
/** REC-001: the coil screen's history and the Edited tags. */
export function useCoilHistory(parentCoilId: string | null) {
  return useQuery({ queryKey: [...receivingQueryKeys.all, 'coil', parentCoilId ?? ''] as const,
    queryFn: () => editRepository.coilHistory(parentCoilId as string), enabled: Boolean(parentCoilId) });
}
export function useEditedCoils() {
  return useQuery({ queryKey: [...receivingQueryKeys.all, 'edited'] as const, queryFn: () => editRepository.editedParentIds() });
}
/** An edit moves stock, Home, reports and Activity, so every cached list reloads (as a delete does). */
export function useEditCoil() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { parentCoilId: string; changes: Record<string, string>; reason: string; editId: string }) =>
      editRepository.editCoil(input.parentCoilId, input.changes, input.reason, input.editId),
    onSuccess: () => client.invalidateQueries(),
  });
}
export function useReceiveCoil(service: ReceivingService) {
  const invalidate = useInvalidateReceiving();
  // Invalidate on error too: a ReceivingPostError means an entry was saved and must appear in the register.
  return useMutation({ mutationFn: (input: CreateReceivingDraftInput) => service.receiveCoil(input), onSettled: invalidate });
}
export function useFinishReceiving(service: ReceivingService) {
  const invalidate = useInvalidateReceiving();
  return useMutation({ mutationFn: (draftId: string) => service.finishReceiving(draftId), onSettled: invalidate });
}
