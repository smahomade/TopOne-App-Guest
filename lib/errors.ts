export const NO_CONNECTION_TEXT = 'Check your internet connection and try again.';

// What a phone says when it can't reach the internet, for example
// "Network request failed" or "fetch failed: Unable to resolve host ...".
const NO_CONNECTION = /network request failed|fetch failed|network error|unable to resolve host|offline|timed? ?out/i;

/**
 * The words to show when something failed.
 *
 * Supabase's errors aren't Error objects, so checking `error instanceof Error`
 * misses them and the failure goes by without a word.
 */
export function getErrorText(error: unknown, fallback: string): string {
  const message =
    typeof error === 'object' && error !== null && 'message' in error ? String(error.message ?? '').trim() : '';

  if (NO_CONNECTION.test(message)) {
    return NO_CONNECTION_TEXT;
  }

  // "{}" is all Supabase passes on when its server is briefly down.
  return message && message !== '{}' ? message : fallback;
}

/** Why signing in didn't work, and what to do about it. */
export function getSignInErrorText(error: unknown): string {
  const message = getErrorText(error, 'Something went wrong. Please try again.');

  if (/email not confirmed/i.test(message)) {
    return "Your email isn't confirmed yet. Open the link we emailed you, then sign in. It may be in your spam folder.";
  }

  if (/invalid login credentials/i.test(message)) {
    return "That email and password don't match. Check them and try again, or use Forgot Password to choose a new one.";
  }

  return message;
}
