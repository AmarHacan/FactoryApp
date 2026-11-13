import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { SlittingRepository } from './repository';
import type { CreateBigSlittingInput } from './models';
export const slittingQueryKeys={all:['big-slitting'] as const,coils:()=>[...slittingQueryKeys.all,'available-coils'] as const,operations:()=>[...slittingQueryKeys.all,'operations'] as const};
export function useInventoryCoils(r:SlittingRepository){return useQuery({queryKey:[...slittingQueryKeys.all,'all-coils'],queryFn:()=>r.listInventoryCoils()});}
export function useAvailableInventoryCoils(r:SlittingRepository){return useQuery({queryKey:slittingQueryKeys.coils(),queryFn:()=>r.listAvailableCoils()});}
export function useBigSlittingOperations(r:SlittingRepository){return useQuery({queryKey:slittingQueryKeys.operations(),queryFn:()=>r.listOperations()});}
function useInvalidate(){const c=useQueryClient();return async()=>Promise.all([c.invalidateQueries({queryKey:slittingQueryKeys.coils()}),c.invalidateQueries({queryKey:[...slittingQueryKeys.all,'all-coils']}),c.invalidateQueries({queryKey:slittingQueryKeys.operations()}),c.invalidateQueries({queryKey:['receiving']})]);}
export function usePostReceivingDraft(r:SlittingRepository){const invalidate=useInvalidate();return useMutation({mutationFn:(id:string)=>r.postReceivingDraft(id),onSuccess:invalidate});}
export function useCreateBigSlitting(r:SlittingRepository){const invalidate=useInvalidate();return useMutation({mutationFn:(input:CreateBigSlittingInput)=>r.createOperation(input),onSuccess:invalidate});}
export function useCompleteBigSlitting(r:SlittingRepository){const invalidate=useInvalidate();return useMutation({mutationFn:(id:string)=>r.completeOperation(id),onSuccess:invalidate});}