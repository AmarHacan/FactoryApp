import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MoldInput } from './molds-logic';
import { gaugesQueryKeys, moldsQueryKeys } from './query-keys';
import { MoldsRepository } from './repository';

export { moldsQueryKeys };

const repository = new MoldsRepository();

export function useMolds(enabled = true) {
  return useQuery({ queryKey: moldsQueryKeys.list(), queryFn: () => repository.listMolds(), enabled });
}

export function useReadyStripWidths() {
  return useQuery({ queryKey: moldsQueryKeys.readyWidths(), queryFn: () => repository.listReadyStripWidths() });
}

export function useSaveMold() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: MoldInput) => repository.saveMold(input),
    // Gauge rows show the mold code, so they reload too.
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: moldsQueryKeys.all }), client.invalidateQueries({ queryKey: gaugesQueryKeys.all }),
    ]),
  });
}
