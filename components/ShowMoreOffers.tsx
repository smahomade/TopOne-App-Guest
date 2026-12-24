import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import NewTag from './NewTag';

type ShowMoreOffersProps = {
  hiddenCount: number;
  isOpen: boolean;
  newCount: number;
  onPress: () => void;
};

/** Under Home's first offers: opens the rest, and says when one of them is new. */
const ShowMoreOffers = ({ hiddenCount, isOpen, newCount, onPress }: ShowMoreOffersProps) => {
  const label = [
    'Show more',
    `${hiddenCount} ${hiddenCount === 1 ? 'offer' : 'offers'}`,
    ...(newCount > 0 ? [`${newCount} new`] : []),
  ].join(', ');

  return (
    <TouchableOpacity
      accessibilityLabel={isOpen ? 'Show less' : label}
      accessibilityRole="button"
      accessibilityState={{ expanded: isOpen }}
      activeOpacity={0.82}
      className="mx-4 min-h-[52px] flex-row items-center justify-center rounded-2xl border border-line bg-card px-4 py-3"
      onPress={onPress}
    >
      <Text className="font-psemibold text-sm text-ink">{isOpen ? 'Show less' : `Show more (${hiddenCount})`}</Text>
      {!isOpen && newCount > 0 ? (
        <View className="ml-2">
          <NewTag />
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

export default ShowMoreOffers;
