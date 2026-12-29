import type { NativeIntent } from 'expo-router'
import { Platform } from 'react-native'

import { hasOpenedAppBefore } from '../lib/authLinks'

let firstPage: Promise<string> | null = null

/** Expo Router asks this which page a link should open. */
export const redirectSystemPath: NativeIntent['redirectSystemPath'] = ({ path, initial }) => {
  // Only Android opens the app with an old link, and iPhones would have to wait
  // for the answer
  if (!initial || Platform.OS !== 'android') {
    return path
  }

  firstPage ??= hasOpenedAppBefore(path).then((isOld) => (isOld ? '/' : path))

  return firstPage
}
