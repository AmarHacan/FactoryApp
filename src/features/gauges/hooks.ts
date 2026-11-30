import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { moldsQueryKeys } from '@/src/features/molds/hooks';
import type { GaugeInput } from './gauges-logic';
import { GaugesRepository } from './repository';

export const gaugesQueryKeys = { all: ['gauges'] as const, list: () => ['gauges', 'list'] as const };

const repository = new GaugesRepository();

export function useGauges() {
  return useQuery({ queryKey: gaugesQueryKeys.list(), queryFn: () => repository.listGauges() });
}

/** After a save: the gauges list and the molds list (its "3 gauges" line) reload. */
export function useSaveGauge() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GaugeInput) => repository.saveGauge(input),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: gaugesQueryKeys.all }), client.invalidateQueries({ queryKey: moldsQueryKeys.all }),
    ]),
  });
}
