import { supabase } from '@/src/lib/supabase';
import { type DeleteState, type SettingsKind, toStates } from './delete-logic';

/** settings_delete_state and settings_delete (PROP-023); both need the kind's Add / edit key. */
export class SettingsDeleteRepository {
  async states(kind: SettingsKind): Promise<Map<string, DeleteState>> {
    const { data, error } = await supabase.rpc('settings_delete_state', { p_kind: kind });
    if (error) throw error;
    return toStates((data ?? []) as { id: unknown; can_delete: unknown; reason: unknown }[]);
  }

  async remove(kind: SettingsKind, id: string): Promise<void> {
    const { error } = await supabase.rpc('settings_delete', { p_kind: kind, p_id: id });
    if (error) throw error;
  }
}
