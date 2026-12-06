import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { salesQueryKeys } from '@/src/features/sales/hooks';
import { receivingQueryKeys } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { machinesQueryKeys } from '@/src/features/machines/hooks';
import { pipeQueryKeys } from '@/src/features/pipe-making/hooks';
import { rollingQueryKeys } from '@/src/features/rolling/hooks';
import { slittingQueryKeys } from '@/src/features/slitting/hooks';
import { smallSlittingQueryKeys } from '@/src/features/small-slitting/hooks';
import { washingQueryKeys } from '@/src/features/washing/hooks';
import type { BundleSetup, Line, StageId } from './opening-logic';
import { OpeningRepository } from './repository';

export const openingQueryKeys = {
  all: ['opening'] as const, summary: () => ['opening', 'summary'] as const, machines: () => ['opening', 'machines'] as const,
  items: (stage: string) => ['opening', 'items', stage] as const,
};

const repository = new OpeningRepository();

/** Admin only; null while database part 1 isn't applied; `part` is the last applied part. */
export function useOpeningSummary(enabled: boolean) {
  return useQuery({ queryKey: openingQueryKeys.summary(), queryFn: () => repository.summary(), enabled });
}

/** FR-OPN-006: machines a strip can be entered on (only loaded for that stage). */
export function useOpeningMachines(enabled: boolean) {
  return useQuery({ queryKey: openingQueryKeys.machines(), queryFn: () => repository.machines(), enabled });
}

/** FR-OPN-009: a stage's items for See; null while the database part isn't applied. */
export function useOpeningItems(stage: StageId | undefined) {
  return useQuery({ queryKey: openingQueryKeys.items(stage ?? ''), queryFn: () => repository.items(stage as StageId), enabled: Boolean(stage) });
}

/** After a save, change or delete, the stage counts and the lists the items join reload (FR-OPN-010: live at once). */
function useInvalidateOpening() {
  const client = useQueryClient();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: openingQueryKeys.all }),
    client.invalidateQueries({ queryKey: receivingQueryKeys.all }),
    client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
    client.invalidateQueries({ queryKey: washingQueryKeys.all }),
    client.invalidateQueries({ queryKey: rollingQueryKeys.all }),
    client.invalidateQueries({ queryKey: smallSlittingQueryKeys.all }),
    client.invalidateQueries({ queryKey: pipeQueryKeys.all }),
    client.invalidateQueries({ queryKey: machinesQueryKeys.all }),
    // Opening pipe bundles fill short orders (docs/41 FR-SAL-022).
    client.invalidateQueries({ queryKey: salesQueryKeys.all }),
  ]);
}

export function useOpeningUpdate() {
  const invalidate = useInvalidateOpening();
  return useMutation({
    mutationFn: ({ id, line, bundle }: { id: string; line: Pick<Line, 'code' | 'thicknessMm' | 'widthMm' | 'weightKg' | 'pipes'>; bundle: boolean }) =>
      repository.update(id, line, bundle),
    onSuccess: (result) => (result.ok ? invalidate() : undefined),
  });
}

export function useOpeningDelete() {
  const invalidate = useInvalidateOpening();
  return useMutation({ mutationFn: (id: string) => repository.remove(id), onSuccess: () => invalidate() });
}

export function useOpeningSave() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ stage, lines, key, setup }: { stage: StageId; lines: readonly Line[]; key: string; setup?: BundleSetup }) =>
      repository.save(stage, lines, key, setup),
    onSuccess: (result) => {
      if (!result.ok) return undefined;
      return Promise.all([
        client.invalidateQueries({ queryKey: openingQueryKeys.all }),
        client.invalidateQueries({ queryKey: receivingQueryKeys.all }),
        client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
        client.invalidateQueries({ queryKey: washingQueryKeys.all }),
        client.invalidateQueries({ queryKey: rollingQueryKeys.all }),
        client.invalidateQueries({ queryKey: smallSlittingQueryKeys.all }),
        client.invalidateQueries({ queryKey: pipeQueryKeys.all }),
        client.invalidateQueries({ queryKey: machinesQueryKeys.all }),
      ]);
    },
  });
}
