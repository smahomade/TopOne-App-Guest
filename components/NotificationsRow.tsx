import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Text, TouchableOpacity, View } from 'react-native';

import { getNotificationState, turnOnNotifications, type NotificationState } from '@/lib/phoneNotifications';

type NotificationsRowProps = {
  containerStyles?: string;
  userId: string;
};

/** On the Profile page: whether this phone gets notifications, and a way to turn them on. */
const NotificationsRow = ({ containerStyles = '', userId }: NotificationsRowProps) => {
  const [state, setState] = useState<NotificationState>('unavailable');

  const check = useCallback(() => {
    void getNotificationState().then(setState, () => setState('unavailable'));
  }, []);

  useEffect(() => {
    check();

    // They may have changed it in the phone's settings.
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        check();
      }
    });

    return () => subscription.remove();
  }, [check]);

  if (state === 'unavailable') {
    return null;
  }

  return (
    <View
      className={`flex-row items-center rounded-2xl border border-line bg-card px-4 py-3 ${containerStyles}`}
      style={{ columnGap: 12 }}
    >
      <View className="flex-1">
        <Text className="font-psemibold text-sm text-ink">Notifications</Text>
        <Text className="mt-0.5 font-pregular text-xs text-muted">
          {state === 'on'
            ? "On. We'll tell you when the salon replies."
            : state === 'blocked'
              ? "Off. Turn them on in your phone's settings to know when the salon replies."
              : 'Off. Turn them on to know when the salon replies.'}
        </Text>
      </View>
      {state === 'on' ? null : (
        <TouchableOpacity
          accessibilityRole="button"
          activeOpacity={0.82}
          className="items-center justify-center rounded-full bg-ink px-4"
          onPress={() => void turnOnNotifications(userId).then(check, check)}
          style={{ minHeight: 44 }}
        >
          <Text className="font-psemibold text-xs text-cream">{state === 'blocked' ? 'Open settings' : 'Turn on'}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

export default NotificationsRow;
