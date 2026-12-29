import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';

import { supabase } from './supabase';

// Supabase returns auth tokens in the URL fragment (implicit flow), which
// expo-router's useLocalSearchParams does not read. Parse the fragment first
// and fall back to the query string.
export function extractTokens(url: string) {
  const fragment = url.includes('#') ? url.split('#')[1] : '';
  const query = url.includes('?') ? url.split('?')[1].split('#')[0] : '';
  const params = new URLSearchParams(fragment || query);

  return {
    accessToken: params.get('access_token'),
    refreshToken: params.get('refresh_token'),
    type: params.get('type'),
    // Supabase returns these instead of tokens when a link is dead - expired,
    // already used, or the account behind it no longer exists.
    error: params.get('error'),
    errorCode: params.get('error_code'),
    errorDescription: params.get('error_description'),
  };
}

// When the app is already running, a tapped link arrives before the page it
// opens is there to hear it, and getInitialURL only knows the one that started
// the app. So the latest is kept from the start (app/_layout.tsx loads this).
let latestLink: string | null = null;

Linking.addEventListener('url', ({ url }) => {
  latestLink = url;
});

export async function getOpenedLink(): Promise<string | null> {
  return latestLink ?? (await Linking.getInitialURL());
}

export type LinkTokens = { accessToken: string; refreshToken: string };

const TRY_AGAIN_AFTER_MS = [500, 1000, 2000, 4000];

/**
 * Signs in with the tokens an email's link brought.
 *
 * A phone can lose the first request an app makes as it comes back from the
 * email, and the link itself only works once. So as long as it's only the
 * connection that fails, the same tokens are tried again.
 */
export async function signInFromLink(
  { accessToken, refreshToken }: LinkTokens,
  isStillWanted = () => true,
): Promise<'signed in' | 'offline' | 'refused'> {
  for (let tries = 0; ; tries += 1) {
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (data.session) {
      return 'signed in';
    }

    if (!error || !isAuthRetryableFetchError(error)) {
      return 'refused';
    }

    if (tries === TRY_AGAIN_AFTER_MS.length) {
      return 'offline';
    }

    await new Promise((resolve) => setTimeout(resolve, TRY_AGAIN_AFTER_MS[tries]));

    if (!isStillWanted()) {
      return 'offline';
    }
  }
}
