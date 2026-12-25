import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { formatTime } from '@/lib/openingHours';
import { tutorialRef } from '@/lib/tutorial';

const INK = '#1A1817';
const CREAM = '#F4F1EC';
const ROW_HEIGHT = 44;
const MAX_TEXT_SCALE = 1.3;
const MIDDAY = 12 * 60;

const getHour = (time: number) => Math.floor(time / 60);
const getClockHour = (time: number) => getHour(time) % 12 || 12;
const getMinute = (time: number) => String(time % 60).padStart(2, '0');
const getHalf = (time: number) => (time < MIDDAY ? 'am' : 'pm');
const getTimesIn = (times: number[], hour: number) => times.filter((time) => getHour(time) === hour);
const getClosest = (times: number[], wanted: number) =>
  times.reduce((closest, time) => (Math.abs(time - wanted) < Math.abs(closest - wanted) ? time : closest));

type WheelItem = { label: string; text: string };

type WheelRowProps = {
  index: number;
  isSelected: boolean;
  item: WheelItem;
  offset: SharedValue<number>;
  onPress: () => void;
  rowHeight: number;
  side: 'left' | 'right';
};

const WheelRow = ({ index, isSelected, item, offset, onPress, rowHeight, side }: WheelRowProps) => {
  // Light on the dark band in the middle, and fading into the card either side
  const textStyle = useAnimatedStyle(() => {
    const distance = Math.abs(offset.get() / rowHeight - index);

    return {
      color: interpolateColor(distance, [0.3, 0.7], [CREAM, INK]),
      opacity: interpolate(distance, [0.5, 1], [1, 0.5], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(distance, [0, 1], [1, 0.86], Extrapolation.CLAMP) }],
    };
  }, [index, rowHeight]);

  return (
    <Pressable
      accessibilityLabel={item.label}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={[side === 'left' ? styles.hour : styles.minute, { height: rowHeight }]}
    >
      <Animated.Text
        maxFontSizeMultiplier={MAX_TEXT_SCALE}
        style={[styles.digits, { transformOrigin: side === 'left' ? 'right' : 'left' }, textStyle]}
      >
        {item.text}
      </Animated.Text>
    </Pressable>
  );
};

type WheelColumnProps = {
  hasChoice: boolean;
  index: number;
  items: WheelItem[];
  onChange: (index: number) => void;
  // Taking hold of it chooses what's in the middle, even if it never moves
  onTouch: () => void;
  rowHeight: number;
  side: 'left' | 'right';
};

const WheelColumn = ({ hasChoice, index, items, onChange, onTouch, rowHeight, side }: WheelColumnProps) => {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const [start] = useState({ x: 0, y: index * rowHeight });
  const offset = useSharedValue(start.y);
  const lastTold = useSharedValue(index);
  // Settling into place on opening isn't the customer choosing a time
  const isTouched = useSharedValue(false);
  const lastIndex = items.length - 1;

  const getMiddle = (y: number) => {
    'worklet';

    return Math.min(Math.max(Math.round(y / rowHeight), 0), lastIndex);
  };

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      isTouched.set(true);
      scheduleOnRN(onTouch);
    },
    // On an iPhone, a touch while it's spinning can stop it between two rows
    onMomentumEnd: (event) => {
      const settled = getMiddle(event.contentOffset.y) * rowHeight;

      if (Math.abs(event.contentOffset.y - settled) > 1) {
        scrollTo(scrollRef, 0, settled, true);
      }
    },
    onScroll: (event) => {
      offset.set(event.contentOffset.y);
    },
  });

  // At every step rather than when it stops, so "Continue booking" can't send
  // an earlier time than the one showing
  useAnimatedReaction(
    () => getMiddle(offset.get()),
    (middle) => {
      if (isTouched.get() && middle !== lastTold.get()) {
        lastTold.set(middle);
        scheduleOnRN(onChange, middle);
      }
    },
    [lastIndex, onChange, rowHeight]
  );

  return (
    <Animated.ScrollView
      ref={scrollRef}
      contentContainerStyle={{ paddingVertical: rowHeight }}
      contentOffset={start}
      decelerationRate="fast"
      nestedScrollEnabled
      onScroll={onScroll}
      overScrollMode="never"
      showsVerticalScrollIndicator={false}
      snapToInterval={rowHeight}
      style={side === 'left' ? styles.hours : styles.minutes}
    >
      {items.map((item, itemIndex) => (
        <WheelRow
          key={item.text}
          index={itemIndex}
          isSelected={hasChoice && itemIndex === index}
          item={item}
          offset={offset}
          onPress={() => {
            isTouched.set(true);
            scrollRef.current?.scrollTo({ animated: true, y: itemIndex * rowHeight });
            onChange(itemIndex);
          }}
          rowHeight={rowHeight}
          side={side}
        />
      ))}
    </Animated.ScrollView>
  );
};

type TimeWheelProps = {
  onSelect: (time: number) => void;
  // Minutes since midnight. Null is any time that day.
  selected: number | null;
  times: number[];
};

/**
 * The hour and the minutes on two wheels, like setting an alarm. The band in the
 * middle always says what the customer is asking for.
 */
const TimeWheel = ({ onSelect, selected, times }: TimeWheelProps) => {
  const { fontScale } = useWindowDimensions();
  const rowHeight = Math.round(ROW_HEIGHT * Math.min(Math.max(fontScale, 1), MAX_TEXT_SCALE));
  const [time, setTime] = useState(() => getClosest(times, selected ?? MIDDAY));
  // Both wheels can be turning at once, faster than the page redraws
  const timeRef = useRef(time);

  const hours = [...new Set(times.map(getHour))];
  const timesThisHour = getTimesIn(times, getHour(time));

  const choose = (next: number) => {
    timeRef.current = next;
    setTime(next);
    onSelect(next);
  };

  // Keeps the minutes if it can: the first and last hours may not have them all
  const chooseHour = (index: number) =>
    choose(getClosest(getTimesIn(times, hours[index]), hours[index] * 60 + (timeRef.current % 60)));

  const chooseMinute = (index: number) => {
    const choices = getTimesIn(times, getHour(timeRef.current));

    choose(choices[Math.min(index, choices.length - 1)]);
  };

  const band = { height: rowHeight, top: rowHeight };
  const wheel = { hasChoice: selected !== null, onTouch: () => choose(timeRef.current), rowHeight };

  return (
    <View key={rowHeight} collapsable={false} ref={tutorialRef('time')} style={[styles.wheel, { height: rowHeight * 3 }]}>
      <View style={[styles.band, band]} />

      <WheelColumn
        {...wheel}
        index={hours.indexOf(getHour(time))}
        items={hours.map((hour) => ({ label: formatTime(hour * 60), text: `${getClockHour(hour * 60)}` }))}
        onChange={chooseHour}
        side="left"
      />
      <WheelColumn
        {...wheel}
        key={timesThisHour.map(getMinute).join()}
        index={timesThisHour.indexOf(time)}
        items={timesThisHour.map((option) => ({
          label: `${getClockHour(option)}:${getMinute(option)}${getHalf(option)}`,
          text: getMinute(option),
        }))}
        onChange={chooseMinute}
        side="right"
      />

      {/* Each row above already says its whole time to a screen reader */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={[styles.fixed, band]}
      >
        <Text maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.digits, styles.colon]}>
          :
        </Text>
        {/* As wide as the minutes, to keep am or pm just after them */}
        <Text maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.digits, { opacity: 0 }]}>
          {getMinute(time)}
        </Text>
        <Text maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.half}>
          {getHalf(time)}
        </Text>
      </View>

      {selected === null ? (
        <View pointerEvents="none" style={[styles.band, styles.anyTime, band]}>
          <Text maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.anyTimeText}>
            Any time
          </Text>
        </View>
      ) : null}

      <View pointerEvents="none" style={[styles.arrows, band]}>
        <Ionicons color={CREAM} name="chevron-expand" size={18} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  anyTime: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  anyTimeText: {
    color: CREAM,
    fontFamily: 'DMSans-SemiBold',
    fontSize: 17,
  },
  arrows: {
    justifyContent: 'center',
    opacity: 0.6,
    position: 'absolute',
    right: 12,
  },
  band: {
    backgroundColor: INK,
    borderRadius: 14,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  colon: {
    left: -10,
    position: 'absolute',
    textAlign: 'center',
    width: 20,
  },
  digits: {
    color: CREAM,
    fontFamily: 'DMSans-SemiBold',
    fontSize: 22,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  fixed: {
    alignItems: 'center',
    flexDirection: 'row',
    left: '43%',
    paddingLeft: 14,
    position: 'absolute',
  },
  half: {
    color: CREAM,
    fontFamily: 'DMSans-SemiBold',
    fontSize: 15,
    marginLeft: 6,
  },
  hour: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 14,
  },
  // A little left of the middle, so the time looks centred with am or pm after it
  hours: {
    flexGrow: 0,
    width: '43%',
  },
  minute: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingLeft: 14,
  },
  minutes: {
    flex: 1,
  },
  wheel: {
    alignSelf: 'center',
    flexDirection: 'row',
    maxWidth: 360,
    overflow: 'hidden',
    width: '100%',
  },
});

export default TimeWheel;
