import { supabase } from '@/src/lib/supabase';
import { toViewSession, type StartViewRow, type ViewSession } from './view-as-logic';
import { viewAsStore } from './view-as-store';

/** View as user (USR-011, FR-USR-030): the server keeps the session, its 30 minutes and the log. */
export const viewAsRepository = {
  /** Starts a view of `userId` (Admin only, active, not self); the viewed user's access comes back. */
  async start(userId: string): Promise<ViewSession> {
    const { data, error } = await supabase.rpc('start_view_as', { p_user_id: userId }).maybeSingle<StartViewRow>();
    if (error) throw error;
    const view = toViewSession(userId, data);
    if (!view) throw new Error('The view could not start.');
    return view;
  },
  /** Ends the caller's view. Always allowed by the server, also after the expiry. */
  async end(): Promise<void> {
    const { error } = await supabase.rpc('end_view_as');
    if (error) throw error;
  },
};

/** Ends the view on the server without waiting long; if it can't be reached, it is sent again later (FR-USR-033). */
export async function endViewQuietly(timeoutMs = 3000): Promise<void> {
  const wasViewing = viewAsStore.get() !== null;
  viewAsStore.set(null);
  try {
    await Promise.race([viewAsRepository.end(), new Promise((_, reject) => { setTimeout(() => reject(new Error('timeout')), timeoutMs); })]);
  } catch {
    if (wasViewing) viewAsStore.markEndPending();
  }
}
