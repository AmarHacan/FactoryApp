import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { machinesQueryKeys } from '@/src/features/machines/hooks';
import { gaugesQueryKeys, moldsQueryKeys } from '@/src/features/molds/query-keys';
import type { SettingsKind } from './delete-logic';
import { SettingsDeleteRepository } from './repository';

const repository = new SettingsDeleteRepository();

/**
 * Under each list's own key, so the saves that already reload a list (a gauge added to a mold, a mold set on a
 * machine, an operator assigned) reload its can_delete too.
 */
const rootKey = { mold: moldsQueryKeys.all, gauge: gaugesQueryKeys.all, machine: machinesQueryKeys.all } as const;
export const deleteStateKey = (kind: SettingsKind) => [...rootKey[kind], 'delete-state'] as const;

/** Only with the Add / edit key (the database refuses it otherwise). */
export function useDeleteStates(kind: SettingsKind, enabled: boolean) {
  return useQuery({ queryKey: deleteStateKey(kind), queryFn: () => repository.states(kind), enabled });
}

/** After a delete all three lists reload: a gauge's mold count, a machine's mold and gauge. */
export function useSettingsDelete() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, id }: { kind: SettingsKind; id: string }) => repository.remove(kind, id),
    onSuccess: () => Promise.all(Object.values(rootKey).map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}
