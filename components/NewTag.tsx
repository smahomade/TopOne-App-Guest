import React from 'react';
import { Text, View } from 'react-native';
import Animated, { cubicBezier, useReducedMotion } from 'react-native-reanimated';

// One soft pulse every few seconds: enough to notice, without flashing.
const PULSE = {
  animationDelay: 600,
  animationDuration: 3600,
  animationIterationCount: 'infinite',
  animationName: {
    '0%, 22%, 100%': { transform: [{ scale: 1 }] },
    '8%': { transform: [{ scale: 1.14 }] },
  },
  animationTimingFunction: cubicBezier(0.77, 0, 0.175, 1),
} as const;

/** Marks an offer this phone hasn't shown before (see useHomeOffers). */
const NewTag = () => {
  // For people who switched animations off on their phone
  const isStill = useReducedMotion();

  return (
    <Animated.View style={isStill ? undefined : PULSE}>
      {/* The colours of the unread badge in Messages, with a thin light edge
          that sets it off from a dark photo. */}
      <View className="rounded-full border border-cream bg-ink px-2.5 py-1">
        <Text className="font-psemibold text-xs text-cream">New</Text>
      </View>
    </Animated.View>
  );
};

export default NewTag;
