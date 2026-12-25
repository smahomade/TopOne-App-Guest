import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { completeTutorialStep, tutorialRef } from '@/lib/tutorial';

const COLUMNS = 4;

type DayTimesProps = {
  dateLabel: string;
  isOpen: boolean;
  onOpen: () => void;
  // Null is any time that day
  onSelect: (time: string | null) => void;
  selected: string | null;
  times: string[];
  // The one the tutorial asks for
  tutorialTime?: string;
};

/**
 * One day in the date picker, with the times to choose from. Only one day is
 * open at once, so three days still fit on a small phone.
 */
const DayTimes = ({ dateLabel, isOpen, onOpen, onSelect, selected, times, tutorialTime }: DayTimesProps) => {
  if (!isOpen) {
    return (
      <TouchableOpacity
        accessibilityHint="Shows the times for this day"
        accessibilityRole="button"
        activeOpacity={0.82}
        className="mt-2 flex-row items-center rounded-xl border border-line px-3"
        onPress={onOpen}
        style={{ columnGap: 8, minHeight: 44 }}
      >
        <Text className="flex-1 font-psemibold text-sm text-ink">{dateLabel}</Text>
        <Text className="font-pregular text-sm text-ink">{selected ?? 'Any time'}</Text>
        <Text className="font-psemibold text-xs text-muted underline">Change</Text>
      </TouchableOpacity>
    );
  }

  const renderTime = (time: string | null) => {
    const isSelected = selected === time;

    return (
      <TouchableOpacity
        key={time ?? 'any'}
        ref={time !== null && time === tutorialTime ? tutorialRef('time') : undefined}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        activeOpacity={0.82}
        className={`items-center justify-center rounded-full border ${isSelected ? 'border-ink bg-ink' : 'border-line'}`}
        onPress={() => {
          onSelect(time);
          completeTutorialStep('time');
        }}
        style={time === null ? { minHeight: 36, paddingHorizontal: 14 } : { flex: 1, minHeight: 38 }}
      >
        <Text
          className={`font-psemibold text-xs ${isSelected ? 'text-cream' : 'text-ink'}`}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {time ?? 'Any time'}
        </Text>
      </TouchableOpacity>
    );
  };

  const rows = Array.from({ length: Math.ceil(times.length / COLUMNS) }, (_, row) =>
    times.slice(row * COLUMNS, (row + 1) * COLUMNS)
  );

  return (
    <View className="mt-2">
      <View className="flex-row items-center" style={{ columnGap: 8 }}>
        <Text className="flex-1 font-psemibold text-sm text-ink">{dateLabel}</Text>
        {renderTime(null)}
      </View>

      {rows.map((row) => (
        <View key={row[0]} className="mt-2 flex-row" style={{ columnGap: 6 }}>
          {row.map(renderTime)}
          {/* Keeps the last row's buttons as wide as the others */}
          {Array.from({ length: COLUMNS - row.length }, (_, index) => (
            <View key={index} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
};

export default DayTimes;
