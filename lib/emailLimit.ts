import type { AuthError } from '@supabase/supabase-js';
import { isGoogleSignInAvailable } from './googleSignIn';

// Supabase's code for when no more sign-up or password reset emails can be
// sent for now. It's also the code when someone asks again too soon for the
// same address.
const EMAIL_LIMIT_CODE = 'over_email_send_rate_limit';

/**
 * What to tell a customer whose sign-up or password reset email can't be sent
 * for now, or null for any other error.
 */
export function getEmailLimitAlert(error: AuthError | null, email: 'signUp' | 'password') {
  if (error?.code !== EMAIL_LIMIT_CODE) {
    return null;
  }

  // Only the "too soon" error says how long to wait: "For security purposes,
  // you can only request this after 42 seconds."
  const secondsLeft = /(\d+) seconds?/i.exec(error.message)?.[1];

  if (secondsLeft !== undefined) {
    // It's 0 when there's less than a second to go
    const wait = Number(secondsLeft) > 1 ? `${secondsLeft} seconds` : 'a moment';

    return {
      title: 'Check your email first',
      message: `Your link may still be on its way, or in your spam folder. If it doesn't arrive, you can try again in ${wait}.`,
    };
  }

  const title = 'Please try again in an hour';

  if (email === 'password') {
    return {
      title,
      message:
        "We can't send password reset emails right now, but it's only temporary. If you can't wait, tap Help at the top of this page.",
    };
  }

  const useGoogle = isGoogleSignInAvailable()
    ? " If you don't want to wait, tap Continue with Google at the top of this page."
    : '';

  return {
    title,
    message: `We can't send sign-up emails right now, but it's only temporary.${useGoogle}`,
  };
}
