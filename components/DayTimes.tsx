import React, { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { formatTime } from '@/lib/openingHours';
import { completeTutorialStep } from '@/lib/tutorial';
import TimeWheel from './TimeWheel';

type DayTimesProps = {
  dateLabel: string;
  isOpen: boolean;
  onOpen: () => void;
  // Minutes since midnight. Null is any time that day, which is how it starts.
  onSelect: (time: number | null) => void;
  times: number[];
};

/**
 * One day in the date picker, with a wheel to choose the time. Only one day is
 * open at once, so three days still fit on a small phone.
 */
const DayTimes = ({ dateLabel, isOpen, onOpen, onSelect, times }: DayTimesProps) => {
  const [selected, setSelected] = useState<number | null>(null);
  // Kept as they were when the day was picked. Today's run out one by one, and
  // a wheel that lost its first row would jump.
  const [allTimes] = useState(times);

  const select = (time: number | null) => {
    setSelected(time);
    onSelect(time);
  };

  // Once they've let the wheel rest, so there's time for the hour and the minutes
  useEffect(() => {
    if (selected === null) {
      return;
    }

    const timer = setTimeout(() => completeTutorialStep('time'), 1200);

    return () => clearTimeout(timer);
  }, [selected]);

  if (!isOpen) {
    return (
      <TouchableOpacity
        accessibilityHint="Shows the times for this day"
        accessibilityRole="button"
        activeOpacity={0.82}
        className="mt-2 flex-row flex-wrap items-center rounded-xl border border-line px-3 py-2"
        onPress={onOpen}
        style={{ alignContent: 'center', columnGap: 8, minHeight: 44 }}
      >
        <Text className="grow font-psemibold text-sm text-ink">{dateLabel}</Text>
        {/* Goes underneath when large text leaves no room beside the date */}
        <View className="flex-row items-center" style={{ columnGap: 8 }}>
          <Text className="font-pregular text-sm text-ink">{selected === null ? 'Any time' : formatTime(selected)}</Text>
          <Text className="font-psemibold text-xs text-muted underline">Change</Text>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View className="mt-2">
      {/* As tall without the button, so the wheel doesn't move when it appears */}
      <View className="mb-1 flex-row items-center" style={{ columnGap: 8, minHeight: 36 }}>
        <Text className="flex-1 font-psemibold text-sm text-ink">{dateLabel}</Text>
        {selected !== null ? (
          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.82}
            className="items-center justify-center rounded-full border border-line"
            hitSlop={{ top: 4, bottom: 4, left: 10, right: 10 }}
            onPress={() => select(null)}
            style={{ minHeight: 36, paddingHorizontal: 14 }}
          >
            <Text className="font-psemibold text-xs text-ink">Any time</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {allTimes.length > 0 ? <TimeWheel onSelect={select} selected={selected} times={allTimes} /> : null}
    </View>
  );
};

export default DayTimes;
