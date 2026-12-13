import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dispatchQueryKeys } from '@/src/features/dispatch/hooks';
import { AccountsRepository } from './repository';

export const accountsQueryKeys = {
  all: ['accounts'] as const,
  counts: () => ['accounts', 'counts'] as const,
  toInvoice: () => ['accounts', 'to-invoice'] as const,
  invoices: () => ['accounts', 'invoices'] as const,
  draft: (dispatchId: string) => ['accounts', 'draft', dispatchId] as const,
  invoice: (id: string) => ['accounts', 'invoice', id] as const,
};

export const accountsRepository = new AccountsRepository();

export function useAccountsCounts(enabled = true) {
  return useQuery({ queryKey: accountsQueryKeys.counts(), queryFn: () => accountsRepository.counts(), enabled });
}

export function useToInvoice(enabled = true) {
  return useQuery({ queryKey: accountsQueryKeys.toInvoice(), queryFn: () => accountsRepository.toInvoice(), enabled });
}

export function useInvoices(enabled = true) {
  return useQuery({ queryKey: accountsQueryKeys.invoices(), queryFn: () => accountsRepository.invoices(), enabled });
}

export function useInvoiceDraft(dispatchId: string) {
  return useQuery({ queryKey: accountsQueryKeys.draft(dispatchId), queryFn: () => accountsRepository.draft(dispatchId), enabled: dispatchId !== '', staleTime: 0 });
}

export function useInvoice(id: string) {
  return useQuery({ queryKey: accountsQueryKeys.invoice(id), queryFn: () => accountsRepository.invoice(id), enabled: id !== '', staleTime: 0 });
}

/** After Issue or Void: Accounts lists, the Home count and the order's dispatch rows (FR-ACT-008) change. */
function useRefreshAfterWrite() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: accountsQueryKeys.all });
    void client.invalidateQueries({ queryKey: dispatchQueryKeys.all });
  };
}

export function useIssueInvoice() {
  const refresh = useRefreshAfterWrite();
  return useMutation({ mutationFn: (dispatchId: string) => accountsRepository.issue(dispatchId), onSettled: refresh });
}

export function useVoidInvoice() {
  const refresh = useRefreshAfterWrite();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => accountsRepository.void(id, reason), onSettled: refresh });
}
