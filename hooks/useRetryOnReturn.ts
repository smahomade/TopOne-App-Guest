import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/**
 * Tries something that couldn't be loaded again each time the customer comes
 * back to the page, from another tab or from outside the app. Without this it
 * still said so long after the internet was back, until they pressed "Try again".
 */
export function useRetryOnReturn(failed: boolean, retry: () => void) {
  const isFocused = useIsFocused();
  const latest = useRef({ failed, retry });

  useEffect(() => {
    latest.current = { failed, retry };
  });

  useEffect(() => {
    if (!isFocused) {
      return;
    }

    const retryIfFailed = () => {
      if (latest.current.failed) {
        latest.current.retry();
      }
    };

    retryIfFailed();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        retryIfFailed();
      }
    });

    return () => subscription.remove();
  }, [isFocused]);
}
