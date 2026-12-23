import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

// Shown in place of a page's content when it couldn't be loaded, so it isn't
// taken for an empty page or one that's still loading.
const LoadProblem = ({ title, onRetry }: { title: string; onRetry: () => void }) => (
  <View className="items-center px-8 py-12">
    <Text className="text-center font-psemibold text-base text-ink">{title}</Text>
    <Text className="mt-2 text-center font-pregular text-sm text-muted">
      Check your internet connection and try again.
    </Text>
    <TouchableOpacity onPress={onRetry} activeOpacity={0.8} className="mt-5 rounded-xl bg-ink px-6 py-3">
      <Text className="font-psemibold text-sm text-cream">Try again</Text>
    </TouchableOpacity>
  </View>
);

export default LoadProblem;
