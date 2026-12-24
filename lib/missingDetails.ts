import { Alert } from 'react-native';

/**
 * Says which details a form still needs.
 *
 * Their boxes turn red too, but on a small phone, or with the keyboard open,
 * those can be off the top of the screen. Then the button seemed to do nothing.
 */
export function askForMissingDetails(missing: (string | false)[]) {
  const details = missing.filter((detail): detail is string => detail !== false);
  const last = details.pop();

  Alert.alert(
    'Missing details',
    `Please enter ${details.length > 0 ? `${details.join(', ')} and ${last}` : last}.`
  );
}
