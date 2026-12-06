import { supabase } from '@/src/lib/supabase';
import { keepSince, toNotice, type Notice } from './notification-logic';

/**
 * Data access for the saved messages (docs/43 FR-NTF-002, 005; PROP-033). Row security returns only the signed-in
 * person's rows; marking read goes through mark_notifications_read. The list keeps the last 30 days.
 */
export class NotificationsRepository {
  async list(): Promise<Notice[]> {
    const { data, error } = await supabase.from('notifications').select('id, kind, order_id, dispatch_id, params, created_at, read_at')
      .gte('created_at', keepSince(new Date()).toISOString()).order('created_at', { ascending: false }).limit(300);
    if (error) throw error;
    return (data ?? []).map((row) => toNotice(row as Record<string, unknown>)).filter((notice): notice is Notice => notice !== null);
  }

  async unreadCount(): Promise<number> {
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
      .is('read_at', null).gte('created_at', keepSince(new Date()).toISOString());
    if (error) throw error;
    return count ?? 0;
  }

  /** The listed messages, or all of them when `ids` is null. */
  async markRead(ids: string[] | null): Promise<number> {
    const { data, error } = await supabase.rpc('mark_notifications_read', { p_ids: ids });
    if (error) throw error;
    return Number(data ?? 0);
  }
}
