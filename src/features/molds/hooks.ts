import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MoldInput } from './molds-logic';
import { MoldsRepository } from './repository';

export const moldsQueryKeys = {
  all: ['molds'] as const,
  list: () => ['molds', 'list'] as const,
  readyWidths: () => ['molds', 'ready-widths'] as const,
};

const repository = new MoldsRepository();

export function useMolds() {
  return useQuery({ queryKey: moldsQueryKeys.list(), queryFn: () => repository.listMolds() });
}

export function useReadyStripWidths() {
  return useQuery({ queryKey: moldsQueryKeys.readyWidths(), queryFn: () => repository.listReadyStripWidths() });
}

export function useSaveMold() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: MoldInput) => repository.saveMold(input),
    // Gauge rows show the mold code, so they reload too (['gauges'] = gaugesQueryKeys.all; not imported, to avoid a cycle).
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: moldsQueryKeys.all }), client.invalidateQueries({ queryKey: ['gauges'] }),
    ]),
  });
}
