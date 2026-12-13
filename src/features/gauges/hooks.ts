import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { gaugesQueryKeys, moldsQueryKeys } from '@/src/features/molds/query-keys';
import type { GaugeInput } from './gauges-logic';
import { GaugesRepository } from './repository';

export { gaugesQueryKeys };

const repository = new GaugesRepository();

export function useGauges(enabled = true) {
  return useQuery({ queryKey: gaugesQueryKeys.list(), queryFn: () => repository.listGauges(), enabled });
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
