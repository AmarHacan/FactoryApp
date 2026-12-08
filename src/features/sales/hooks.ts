import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { gaugesQueryKeys, moldsQueryKeys } from '@/src/features/molds/query-keys';
import type { DraftLine, LinePct } from './order-logic';
import type { CustomerInput } from './sales-logic';
import { SalesRepository, type OrderInput } from './repository';

export const salesQueryKeys = {
  all: ['sales'] as const,
  customers: () => ['sales', 'customers'] as const,
  prices: () => ['sales', 'prices'] as const,
  /** Under prices(), so every price save reloads the grid too. */
  priceGrid: () => ['sales', 'prices', 'grid'] as const,
  taxRate: () => ['sales', 'tax-rate'] as const,
  orderOptions: () => ['sales', 'order-options'] as const,
  orders: () => ['sales', 'orders'] as const,
  order: (id: string) => ['sales', 'order', id] as const,
  shortOrders: () => ['sales', 'short-orders'] as const,
  home: () => ['sales', 'home'] as const,
  /** Pipe making › Inventory's locked pipes per size (FR-SAL-023). */
  pipeLocks: () => ['sales', 'pipe-locks'] as const,
};

const repository = new SalesRepository();

export function useCustomers(enabled = true) {
  return useQuery({ queryKey: salesQueryKeys.customers(), queryFn: () => repository.listCustomers(), enabled });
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

export function usePriceGrid() {
  return useQuery({ queryKey: salesQueryKeys.priceGrid(), queryFn: () => repository.priceGrid() });
}

/** As useSavePrice: prices (and the grid under them), molds and gauges reload. */
export function useSavePriceSet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<SalesRepository['savePriceSet']>[0]) => repository.savePriceSet(input),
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

// ---- Orders (SAL-002) ------------------------------------------------------------------------------------------------

export function useOrderOptions(enabled = true) {
  return useQuery({ queryKey: salesQueryKeys.orderOptions(), queryFn: () => repository.orderOptions(), enabled, staleTime: 0 });
}

export function useOrders(enabled = true) {
  return useQuery({ queryKey: salesQueryKeys.orders(), queryFn: () => repository.listOrders(), enabled });
}

export function useOrder(id: string) {
  return useQuery({ queryKey: salesQueryKeys.order(id), queryFn: () => repository.getOrder(id), enabled: id !== '', staleTime: 0 });
}

export function useShortOrders(enabled = true) {
  return useQuery({ queryKey: salesQueryKeys.shortOrders(), queryFn: () => repository.listShortOrders(), enabled });
}

export function useSalesHomeCounts(enabled = true) {
  return useQuery({ queryKey: salesQueryKeys.home(), queryFn: () => repository.homeCounts(), enabled });
}

/**
 * Every order change can move stock, so all Sales lists reload (orders, sizes, short orders, Home, inventory locks), and
 * Dispatch's Ready list (approval and close short change what is locked; SAL-003).
 */
function useInvalidateSales() {
  const client = useQueryClient();
  return () => Promise.all([salesQueryKeys.all, ['dispatch'] as const].map((queryKey) => client.invalidateQueries({ queryKey })));
}

export function useSaveOrder() {
  const invalidate = useInvalidateSales();
  return useMutation({ mutationFn: (input: OrderInput) => repository.saveOrder(input), onSettled: invalidate });
}

export function useSubmitOrder() {
  const invalidate = useInvalidateSales();
  return useMutation({
    mutationFn: (input: { id: string; pct: number; linePcts?: LinePct[] | null }) => repository.submitOrder(input.id, input.pct, input.linePcts),
    onSettled: invalidate,
  });
}

export function useCeoEditOrder() {
  const invalidate = useInvalidateSales();
  return useMutation({
    mutationFn: (input: { id: string; lines: DraftLine[]; pct: number; withTax: boolean; linePcts?: LinePct[] | null }) => repository.ceoEditOrder(input),
    onSettled: invalidate,
  });
}

export function useApproveOrder() {
  const invalidate = useInvalidateSales();
  return useMutation({ mutationFn: (id: string) => repository.approveOrder(id), onSettled: invalidate });
}

export function useDecideOrder() {
  const invalidate = useInvalidateSales();
  return useMutation({
    mutationFn: (input: { action: 'send_back' | 'reject' | 'close_short' | 'cancel'; id: string; reason: string }) =>
      repository.decide(input.action, input.id, input.reason),
    onSettled: invalidate,
  });
}
