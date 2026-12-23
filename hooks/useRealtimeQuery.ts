import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { getErrorText, NO_CONNECTION_TEXT } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

// "quiet" shows no spinner: it's for catching up in the background.
type RefreshMode = 'initial' | 'refresh' | 'quiet';

// An answer that isn't here by now probably isn't coming. (A signed-in
// customer's request first waits for their sign-in to be renewed, which takes
// up to a minute to fail without the internet.) It's still used if it does come.
const GIVE_UP_AFTER_MS = 12000;

type UseRealtimeQueryOptions<T> = {
  fetcher: () => Promise<T>;
  initialData: T;
  tables: string[];
  enabled?: boolean;
  reloadKey?: string;
  refreshOnFocus?: boolean;
};

export function useRealtimeQuery<T>({
  fetcher,
  initialData,
  tables,
  enabled = true,
  reloadKey,
  refreshOnFocus = true,
}: UseRealtimeQueryOptions<T>) {
  const [data, setData] = useState<T>(initialData);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const isMountedRef = useRef(true);
  const fetcherRef = useRef(fetcher);
  const enabledRef = useRef(enabled);
  const requestIdRef = useRef(0);
  const shownRequestIdRef = useRef(0);
  const hasFailedRef = useRef(false);
  const tablesKey = useMemo(() => tables.join('|'), [tables]);
  const stableTables = useMemo(() => tables, [tablesKey]);

  useEffect(() => {
    fetcherRef.current = fetcher;
    enabledRef.current = enabled;
  }, [enabled, fetcher]);

  useEffect(() => {
    // Set it here too: effects can be torn down and re-run without a remount
    // (hot reload does this), and leaving it false would ignore every
    // result and leave the refresh spinner going forever.
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (mode: RefreshMode = 'initial') => {
      if (!enabledRef.current) {
        return;
      }

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;

      if (mode === 'initial') {
        // It can be for another salon or customer now, so answers still on
        // their way to earlier requests don't count.
        shownRequestIdRef.current = requestId - 1;
        setLoading(true);
      } else if (mode === 'refresh') {
        setRefreshing(true);
      }

      const isNewest = () => isMountedRef.current && requestId === requestIdRef.current;
      const fail = (message: string) => {
        if (isNewest()) {
          hasFailedRef.current = true;
          setError(message);
          setLoading(false);
          setRefreshing(false);
        }
      };
      const timer = setTimeout(() => fail(NO_CONNECTION_TEXT), GIVE_UP_AFTER_MS);

      try {
        const nextData = await fetcherRef.current();

        // Shown as soon as it's here, unless something newer already is.
        if (isMountedRef.current && requestId > shownRequestIdRef.current) {
          shownRequestIdRef.current = requestId;
          hasFailedRef.current = false;
          setData(nextData);
          setError(null);
          setLoading(false);
        }

        if (isNewest()) {
          setRefreshing(false);
        }
      } catch (fetchError) {
        // What was loaded before stays: it's better than an empty page.
        fail(getErrorText(fetchError, 'Please try again.'));
      } finally {
        clearTimeout(timer);
      }
    },
    []
  );

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }

    void load('initial');

    if (stableTables.length === 0) {
      return;
    }

    const channel = stableTables.reduce(
      (currentChannel, table) =>
        currentChannel.on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table,
          },
          () => {
            void load('refresh');
          }
        ),
      supabase.channel(`live-query:${tablesKey}:${Math.random().toString(36).slice(2)}`)
    );

    // Changes made before the live link is up, or while it was down, are never
    // sent again, so read them each time it connects. If the page couldn't be
    // loaded, any news from the link is a chance to try again.
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED' || (status !== 'CLOSED' && hasFailedRef.current)) {
        void load('quiet');
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled, load, reloadKey, stableTables, tablesKey]);

  const refetch = useCallback(() => load('refresh'), [load]);
  // Starts again with the page's own spinner, after a first try that failed.
  const retry = useCallback(() => load('initial'), [load]);

  useFocusEffect(
    useCallback(() => {
      if (!enabled) {
        return;
      }

      if (refreshOnFocus) {
        void load('quiet');
      }

      // Phones cut the live link while the app is in the background or the
      // screen is locked, so catch up when the customer comes back.
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          void load('quiet');
        }
      });

      return () => subscription.remove();
    }, [enabled, load, refreshOnFocus])
  );

  return {
    data,
    error,
    loading,
    refreshing,
    refetch,
    retry,
  };
}