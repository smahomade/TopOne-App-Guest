import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';

import { useRetryOnReturn } from '@/hooks/useRetryOnReturn';
import { supabase } from '@/lib/supabase';

// Supabase keeps trying for about half a minute, which is too long to look at
// a spinner. The answer is still used if it comes later.
const GIVE_UP_AFTER_MS = 8000;

/**
 * Who's signed in, or null for a guest.
 *
 * A sign-in is renewed every hour, and that needs the internet. So someone who
 * opens the app without it can look signed out when they aren't: that's
 * `failed`, and the page should say so instead of asking them to sign in.
 */
export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<'checking' | 'known' | 'failed'>('checking');

  const check = useCallback(() => {
    setStatus('checking');

    const timer = setTimeout(() => setStatus((current) => (current === 'checking' ? 'failed' : current)), GIVE_UP_AFTER_MS);

    void supabase.auth.getSession().then(({ data, error }) => {
      clearTimeout(timer);

      if (error && isAuthRetryableFetchError(error)) {
        setStatus('failed');
        return;
      }

      setSession(data.session);
      setStatus('known');
    });
  }, []);

  useEffect(() => {
    check();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // The first one says "nobody" when it couldn't be checked, too.
      if (event === 'INITIAL_SESSION') {
        return;
      }

      setSession(nextSession);
      setStatus('known');
    });

    return () => subscription.unsubscribe();
  }, [check]);

  useRetryOnReturn(status === 'failed', check);

  return { check, session, status };
}
