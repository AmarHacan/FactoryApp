import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { receivingQueryKeys } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { rollingQueryKeys } from '@/src/features/rolling/hooks';
import { slittingQueryKeys } from '@/src/features/slitting/hooks';
import { smallSlittingQueryKeys } from '@/src/features/small-slitting/hooks';
import { washingQueryKeys } from '@/src/features/washing/hooks';
import type { Line, StageId } from './opening-logic';
import { OpeningRepository } from './repository';

export const openingQueryKeys = { all: ['opening'] as const, summary: () => ['opening', 'summary'] as const };

const repository = new OpeningRepository();

/** Admin only; null while database part 1 isn't applied; `part` is the last applied part. */
export function useOpeningSummary(enabled: boolean) {
  return useQuery({ queryKey: openingQueryKeys.summary(), queryFn: () => repository.summary(), enabled });
}

/** After a save the stage counts and the lists the items join reload (FR-OPN-010: live at once). */
export function useOpeningSave() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ stage, lines, key }: { stage: StageId; lines: readonly Line[]; key: string }) => repository.save(stage, lines, key),
    onSuccess: (result) => {
      if (!result.ok) return undefined;
      return Promise.all([
        client.invalidateQueries({ queryKey: openingQueryKeys.all }),
        client.invalidateQueries({ queryKey: receivingQueryKeys.all }),
        client.invalidateQueries({ queryKey: slittingQueryKeys.all }),
        client.invalidateQueries({ queryKey: washingQueryKeys.all }),
        client.invalidateQueries({ queryKey: rollingQueryKeys.all }),
        client.invalidateQueries({ queryKey: smallSlittingQueryKeys.all }),
      ]);
    },
  });
}
