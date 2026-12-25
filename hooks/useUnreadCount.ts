import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/hooks/useSession';
import { showUnreadOnIcon } from '@/lib/phoneNotifications';
import { supabase } from '@/lib/supabase';

const listeners = new Set<() => void>();

/** After marking replies as read, so the number changes even while the live link is down. */
export function refreshUnreadCount() {
  listeners.forEach((listener) => listener());
}

/**
 * How many of the salon's replies the customer hasn't opened yet, for the
 * Messages tab and the app's icon. Kept up to date while the app is open; 0 for
 * a guest.
 */
export function useUnreadCount(): number {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  // Kept with whose it is, so one customer's number never shows for another.
  const [unread, setUnread] = useState<{ count: number; userId: string } | null>(null);

  useEffect(() => {
    if (!userId) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    // Counts the loads, so a slow older answer can't replace a newer one.
    let latest = 0;

    const load = async () => {
      const turn = ++latest;
      const { count, error } = await supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        // Staff can read everyone's messages, so ask for their own only.
        .eq('user_id', userId)
        .eq('sender_is_admin', true)
        .eq('is_read', false);

      // Without a connection, the last number stays.
      if (!error && turn === latest) {
        setUnread({ count: count ?? 0, userId });
        void showUnreadOnIcon(count ?? 0);
      }
    };
    // Several changes often come at once, such as a few replies being marked
    // as read.
    const loadSoon = () => {
      timer ??= setTimeout(() => {
        timer = null;
        void load();
      }, 300);
    };

    const channel = supabase
      // A name of its own each time: using one again while the old channel is
      // still being removed stops the updates.
      .channel(`unread-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', filter: `user_id=eq.${userId}`, schema: 'public', table: 'messages' },
        loadSoon
      )
      // Also called when the link is back after dropping out.
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          loadSoon();
        }
      });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadSoon();
      }
    });

    listeners.add(loadSoon);
    loadSoon();

    return () => {
      listeners.delete(loadSoon);

      if (timer) {
        clearTimeout(timer);
      }

      latest += 1;
      appState.remove();
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  return unread && unread.userId === userId ? unread.count : 0;
}
