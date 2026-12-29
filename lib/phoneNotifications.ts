import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import type { Notification } from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

// Tells this phone about the salon's replies while the app is closed. The
// database sends them (scripts/phone_notifications.sql); the app's part is to
// ask the customer, save the phone's address, and open the right conversation.

type Library = typeof import('expo-notifications');

/**
 * Null in Expo Go, where they can't arrive, and where loading the library stops
 * an Android phone with an error.
 */
export const Notifications: Library | null =
  Platform.OS === 'web' || isRunningInExpoGo() ? null : (require('expo-notifications') as Library);

const TOKEN_KEY = 'topone:push-token';
const ASKED_KEY = 'topone:asked-notifications';

// Android's name for this kind of notification. The function that sends them
// (supabase/functions/send-phone-notifications) and app.json use it too.
const CHANNEL_ID = 'messages';

export type NotificationState = 'blocked' | 'off' | 'on' | 'unavailable';

let conversationOnScreen: string | null = null;

/** So a reply they can already see doesn't also drop down from the top. */
export function setConversationOnScreen(conversationId: string | null) {
  conversationOnScreen = conversationId;
}

export function getConversationId(notification: Notification): string | null {
  const conversationId = notification.request.content.data?.conversationId;

  return typeof conversationId === 'string' ? conversationId : null;
}

/** Calls `listener` each time one arrives while the app is open. Returns how to stop. */
export function onArrival(listener: () => void): () => void {
  const subscription = Notifications?.addNotificationReceivedListener(() => listener());

  return () => subscription?.remove();
}

// Only asked while the app is open. The phone shows the others by itself.
Notifications?.setNotificationHandler({
  handleNotification: async (notification) => {
    const conversationId = getConversationId(notification);
    const isNews = conversationId === null || conversationId !== conversationOnScreen;

    return { shouldPlaySound: isNews, shouldSetBadge: true, shouldShowBanner: isNews, shouldShowList: isNews };
  },
});

/** `off` can be turned on by asking. `blocked` only in the phone's settings. */
export async function getNotificationState(): Promise<NotificationState> {
  if (!Notifications) {
    return 'unavailable';
  }

  const { canAskAgain, granted } = await Notifications.getPermissionsAsync();

  return granted ? 'on' : canAskAgain ? 'off' : 'blocked';
}

// Android won't ask, or show anything, without one.
async function makeChannel() {
  if (Notifications && Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      importance: Notifications.AndroidImportance.HIGH,
      name: 'Replies from the salon',
    });
  }
}

// Who the phone was last saved for, and a count that goes up whenever that
// changes, so a slow answer for the last person can't undo the next one's.
let savedFor: string | null = null;
let turn = 0;

/** Saves this phone for whoever is signed in, if they've said yes. */
export async function savePhone(userId: string): Promise<void> {
  if (!Notifications || savedFor === userId) {
    return;
  }

  const thisTurn = ++turn;

  try {
    if ((await getNotificationState()) !== 'on') {
      return;
    }

    await makeChannel();

    const { data: token } = await Notifications.getExpoPushTokenAsync({
      projectId: Constants.expoConfig?.extra?.eas?.projectId,
    });

    if (thisTurn !== turn) {
      return;
    }

    // Before saving it, so signing out can always take it off again.
    await AsyncStorage.setItem(TOKEN_KEY, token);

    const { error } = await supabase.rpc('save_push_token', {
      for_app: 'customer',
      phone_token: token,
      phone_type: Platform.OS,
    });

    if (!error && thisTurn === turn) {
      savedFor = userId;
    }
  } catch {
    // No internet, most likely. It's tried again when they come back to the app.
  }
}

/** Once nobody is signed in, so the next person doesn't get their messages. */
export async function forgetPhone(): Promise<void> {
  if (!Notifications) {
    return;
  }

  const thisTurn = ++turn;
  savedFor = null;

  try {
    await showUnreadOnIcon(0);

    const token = await AsyncStorage.getItem(TOKEN_KEY);

    if (!token) {
      return;
    }

    const { error } = await supabase.rpc('remove_push_token', { phone_token: token });

    // Kept if it didn't work, and tried again the next time the app opens.
    if (!error && thisTurn === turn) {
      await AsyncStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // As above.
  }
}

/** Asks if they'd like notifications, once. After that it's up to them, on their Profile. */
export async function askForNotifications(userId: string): Promise<void> {
  try {
    // The phone can't be asked whether it's the first time: an Android one says
    // "denied" before anybody has answered.
    if ((await getNotificationState()) === 'off' && !(await AsyncStorage.getItem(ASKED_KEY))) {
      await AsyncStorage.setItem(ASKED_KEY, 'yes');
      await turnOnNotifications(userId);
    }
  } catch {
    // They can still turn them on from their Profile.
  }
}

/** For the button on their Profile. */
export async function turnOnNotifications(userId: string): Promise<void> {
  if (!Notifications) {
    return;
  }

  if ((await getNotificationState()) === 'blocked') {
    await Linking.openSettings();
    return;
  }

  await makeChannel();
  await Notifications.requestPermissionsAsync();
  await savePhone(userId);
}

/** The number on the app's icon. With nothing left to read, old notifications go too. */
export async function showUnreadOnIcon(count: number): Promise<void> {
  if (!Notifications) {
    return;
  }

  try {
    await Notifications.setBadgeCountAsync(count);

    if (count === 0) {
      await Notifications.dismissAllNotificationsAsync();
    }
  } catch {
    // Not every Android phone has a number on its icons.
  }
}
