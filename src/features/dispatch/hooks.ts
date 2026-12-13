import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { pipeQueryKeys } from '@/src/features/pipe-making/hooks';
import { salesQueryKeys } from '@/src/features/sales/hooks';
import { DispatchRepository, type DispatchInput } from './repository';

export const dispatchQueryKeys = {
  all: ['dispatch'] as const,
  ready: () => ['dispatch', 'ready'] as const,
  list: () => ['dispatch', 'list'] as const,
  options: (orderId: string) => ['dispatch', 'options', orderId] as const,
  one: (id: string) => ['dispatch', 'one', id] as const,
  forOrder: (orderId: string) => ['dispatch', 'order', orderId] as const,
  sales: () => ['dispatch', 'sales'] as const,
  photos: (paths: string[]) => ['dispatch', 'photos', ...paths] as const,
};

export const dispatchRepository = new DispatchRepository();

export function useDispatchReady(enabled = true) {
  return useQuery({ queryKey: dispatchQueryKeys.ready(), queryFn: () => dispatchRepository.listReady(), enabled });
}

export function useDispatches(enabled = true) {
  return useQuery({ queryKey: dispatchQueryKeys.list(), queryFn: () => dispatchRepository.listDispatches(), enabled });
}

export function useDispatchOptions(orderId: string) {
  return useQuery({ queryKey: dispatchQueryKeys.options(orderId), queryFn: () => dispatchRepository.options(orderId), enabled: orderId !== '', staleTime: 0 });
}

export function useDispatch(id: string) {
  return useQuery({ queryKey: dispatchQueryKeys.one(id), queryFn: () => dispatchRepository.get(id), enabled: id !== '', staleTime: 0 });
}

export function useOrderDispatches(orderId: string, enabled = true) {
  return useQuery({ queryKey: dispatchQueryKeys.forOrder(orderId), queryFn: () => dispatchRepository.listForOrder(orderId), enabled: enabled && orderId !== '' });
}

export function useSalesDispatches(enabled = true) {
  return useQuery({ queryKey: dispatchQueryKeys.sales(), queryFn: () => dispatchRepository.listSales(), enabled });
}

/** Signed links for stored photos; they last an hour, so the query is fresh for 50 minutes. */
export function usePhotoUrls(paths: string[]) {
  return useQuery({
    queryKey: dispatchQueryKeys.photos(paths), queryFn: () => dispatchRepository.photoUrls(paths), enabled: paths.length > 0, staleTime: 50 * 60 * 1000,
  });
}

/** A dispatch moves stock and locks: Dispatch, every Sales list (orders, short orders, Home) and Pipe making reload. */
function useInvalidateDispatch() {
  const client = useQueryClient();
  return () => Promise.all([dispatchQueryKeys.all, salesQueryKeys.all, pipeQueryKeys.all]
    .map((queryKey) => client.invalidateQueries({ queryKey })));
}

export function useSaveDispatch() {
  const invalidate = useInvalidateDispatch();
  return useMutation({ mutationFn: (input: DispatchInput) => dispatchRepository.save(input), onSettled: invalidate });
}

export function usePostDispatch() {
  const invalidate = useInvalidateDispatch();
  return useMutation({
    mutationFn: (input: { dispatch: DispatchInput; takeFrom: string[]; moreTrucks: boolean | null }) =>
      dispatchRepository.post(input.dispatch, input.takeFrom, input.moreTrucks),
    onSettled: invalidate,
  });
}

export function useCancelDispatch() {
  const invalidate = useInvalidateDispatch();
  return useMutation({ mutationFn: (input: { id: string; reason: string }) => dispatchRepository.cancel(input.id, input.reason), onSettled: invalidate });
}
