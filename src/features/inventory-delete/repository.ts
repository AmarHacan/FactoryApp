import { isNotApplied } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import { type ActivityRow, type DeleteCard, type RowState, toActivity, toStates } from './delete-logic';

/**
 * delete_states, delete_record and process_activity (PROP-038). The app ships by OTA before the migration is applied:
 * until then there are no states (no swipe) and no Activity, and Opening stock deletes as before.
 */
export class InventoryDeleteRepository {
  async states(card: DeleteCard): Promise<Map<string, RowState>> {
    const { data, error } = await supabase.rpc('delete_states', { p_card: card });
    if (isNotApplied(error)) return new Map();
    if (error) throw error;
    return toStates((data ?? []) as Record<string, unknown>[]);
  }

  async remove(card: DeleteCard, id: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc('delete_record', { p_card: card, p_id: id, p_reason: reason.trim() });
    if (card === 'opening_stock' && isNotApplied(error)) {
      const old = await supabase.rpc('open_stock_delete', { p_item_id: id });
      if (old.error) throw old.error;
      return;
    }
    if (error) throw error;
  }

  /** null before PROP-038 is applied. */
  async activity(card: DeleteCard): Promise<ActivityRow[] | null> {
    const { data, error } = await supabase.rpc('process_activity', { p_card: card });
    if (isNotApplied(error)) return null;
    if (error) throw error;
    return toActivity((data ?? []) as Record<string, unknown>[]);
  }
}
