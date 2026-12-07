import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeleteCard } from './delete-logic';
import { InventoryDeleteRepository } from './repository';

const repository = new InventoryDeleteRepository();

export const inventoryDeleteKeys = {
  all: ['inventory-delete'] as const,
  states: (card: DeleteCard) => ['inventory-delete', 'states', card] as const,
  activity: (card: DeleteCard) => ['inventory-delete', 'activity', card] as const,
};

/** Only with the card's Delete key (the database refuses it otherwise). */
export function useDeleteStates(card: DeleteCard, enabled: boolean) {
  return useQuery({ queryKey: inventoryDeleteKeys.states(card), queryFn: () => repository.states(card), enabled });
}

/**
 * A delete changes the lists of the card and of the step before it (the stock goes back), Home's figures and the
 * reports, so every cached list reloads.
 */
export function useDeleteRecord() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ card, id, reason }: { card: DeleteCard; id: string; reason: string }) => repository.remove(card, id, reason),
    onSuccess: () => client.invalidateQueries(),
  });
}

export function useActivity(card: DeleteCard) {
  return useQuery({ queryKey: inventoryDeleteKeys.activity(card), queryFn: () => repository.activity(card) });
}
