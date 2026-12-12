import { isNotApplied } from '@/src/lib/not-applied';
import { supabase } from '@/src/lib/supabase';
import { toActivity, toPresenceMap, type UserActivity, type UserPresence } from './presence-logic';

/**
 * Online status and last activity (USR-010, PROP-057). The heartbeat never fails where anyone sees it (offline, or before
 * the migration is applied); before the apply the reads give nothing, so the Users screens work as before (L-46).
 */
export const presenceRepository = {
  /** The caller's own heartbeat (FR-USR-024): the screen key and the platform; null keys are left out (L-45). */
  async save(screen: string, platform: string | null): Promise<void> {
    try {
      await supabase.rpc('save_presence', { p_screen: screen, ...(platform ? { p_platform: platform } : {}) });
    } catch {
      // Offline or not applied: the next heartbeat tries again.
    }
  },
  /** Every user's mark (FR-USR-025, 026); null before the apply, so the list keeps its old line. */
  async list(): Promise<Map<string, UserPresence> | null> {
    const { data, error } = await supabase.rpc('user_presence');
    if (error) { if (isNotApplied(error)) return null; throw error; }
    return toPresenceMap(data);
  },
  /** One user's Activity card (FR-USR-027). */
  async activity(userId: string): Promise<UserActivity | null> {
    const { data, error } = await supabase.rpc('user_activity', { p_user_id: userId });
    if (error) { if (isNotApplied(error)) return null; throw error; }
    return toActivity(data);
  },
};
