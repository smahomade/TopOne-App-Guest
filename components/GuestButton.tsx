import { router } from 'expo-router';
import React from 'react';
import { Pressable, Text } from 'react-native';

// The way out of the sign-in and sign-up pages for someone who'd rather look
// around first. It goes back to the Home already open underneath, if there is one.
const GuestButton = () => (
  <Pressable
    accessibilityRole="button"
    className="mt-5 min-h-[52px] w-full items-center justify-center rounded-xl border border-line px-4"
    onPress={() => router.dismissTo('/home')}
  >
    <Text className="font-psemibold text-base text-ink">Continue as guest</Text>
  </Pressable>
);

export default GuestButton;
