import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { gaugesQueryKeys, moldsQueryKeys } from '@/src/features/molds/query-keys';
import type { CustomerInput } from './sales-logic';
import { SalesRepository } from './repository';

export const salesQueryKeys = {
  all: ['sales'] as const,
  customers: () => ['sales', 'customers'] as const,
  prices: () => ['sales', 'prices'] as const,
  taxRate: () => ['sales', 'tax-rate'] as const,
};

const repository = new SalesRepository();

export function useCustomers() {
  return useQuery({ queryKey: salesQueryKeys.customers(), queryFn: () => repository.listCustomers() });
}

export function useSaveCustomer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CustomerInput) => repository.saveCustomer(input),
    onSuccess: () => client.invalidateQueries({ queryKey: salesQueryKeys.customers() }),
  });
}

export function usePrices() {
  return useQuery({ queryKey: salesQueryKeys.prices(), queryFn: () => repository.listPrices() });
}

/** After a save the prices reload, and so do molds and gauges: a priced size or gauge can no longer be deleted. */
export function useSavePrice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<SalesRepository['savePrice']>[0]) => repository.savePrice(input),
    onSuccess: () => Promise.all([salesQueryKeys.prices(), moldsQueryKeys.all, gaugesQueryKeys.all]
      .map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}

export function useTaxRate() {
  return useQuery({ queryKey: salesQueryKeys.taxRate(), queryFn: () => repository.taxRate() });
}

export function useSaveTaxRate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (pct: string) => repository.saveTaxRate(pct),
    onSuccess: () => client.invalidateQueries({ queryKey: salesQueryKeys.taxRate() }),
  });
}
