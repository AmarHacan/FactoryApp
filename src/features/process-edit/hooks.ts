import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EditCard } from './edit-logic';
import { processEditRepository } from './repository';

const keys = { history: (card: EditCard, id: string | null) => ['process-edit', 'history', card, id] as const,
  edited: (card: EditCard) => ['process-edit', 'edited', card] as const };

/** The record's history: who saved it and every edit, newest first (FR-EDT-002, 007). */
export const useRecordHistory = (card: EditCard, recordId: string | null) =>
  useQuery({ queryKey: keys.history(card, recordId), enabled: Boolean(recordId),
    queryFn: () => processEditRepository.history(card, recordId ?? '') });

/** The card's edited records, for the Edited tag (FR-EDT-007). */
export function useEditedIds(card: EditCard): Set<string> {
  const query = useQuery({ queryKey: keys.edited(card), queryFn: () => processEditRepository.editedIds(card) });
  return new Set(query.data ?? []);
}

/** Acid washing's edit; every list, report and history refreshes after it (FR-EDT-009). */
export function useEditWashedCoil() {
  const client = useQueryClient();
  return useMutation({ mutationFn: processEditRepository.editWashedCoil, onSettled: () => client.invalidateQueries() });
}

/** Big slitting's edit; every list, report and history refreshes after it (FR-EDT-009). */
export function useEditBigSlitting() {
  const client = useQueryClient();
  return useMutation({ mutationFn: processEditRepository.editBigSlitting, onSettled: () => client.invalidateQueries() });
}

/** Cold rolling's edit; every list, report and history refreshes after it (FR-EDT-009). */
export function useEditRolledCoil() {
  const client = useQueryClient();
  return useMutation({ mutationFn: processEditRepository.editRolledCoil, onSettled: () => client.invalidateQueries() });
}

/** Small slitting's edit; every list, report and history refreshes after it (FR-EDT-009). */
export function useEditSmallSlitting() {
  const client = useQueryClient();
  return useMutation({ mutationFn: processEditRepository.editSmallSlitting, onSettled: () => client.invalidateQueries() });
}

/** Pipe making's edit; every list, report and history refreshes after it (FR-EDT-009). */
export function useEditPipeBundle() {
  const client = useQueryClient();
  return useMutation({ mutationFn: processEditRepository.editPipeBundle, onSettled: () => client.invalidateQueries() });
}
