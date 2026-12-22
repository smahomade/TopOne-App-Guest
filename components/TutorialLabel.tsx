import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

type TutorialLabelProps = {
  children: React.ReactNode;
  color: string;
  // So a few of them appear one after another
  delay?: number;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  isShown: boolean;
  label: string;
  // Beside the first line, where the ones below are too long to share
  place?: 'middle' | 'top';
};

const Mark = ({ color, delay = 0, icon, label, place = 'middle' }: Omit<TutorialLabelProps, 'children' | 'isShown'>) => {
  const box = useSharedValue(0);
  const tag = useSharedValue(0);

  useEffect(() => {
    box.set(withDelay(delay, withTiming(1, { duration: 300, easing: EASE_OUT })));
    tag.set(withDelay(delay + 120, withTiming(1, { duration: 400, easing: EASE_OUT })));
  }, [box, delay, tag]);

  const boxStyle = useAnimatedStyle(() => ({ opacity: box.get() }));
  const tagStyle = useAnimatedStyle(() => ({
    opacity: tag.get(),
    transform: [{ translateX: 10 * (1 - tag.get()) }, { scale: 0.94 + 0.06 * tag.get() }],
  }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.box, { backgroundColor: `${color}12`, borderColor: color }, boxStyle]} />
      <View style={[styles.tagRow, place === 'top' ? styles.tagRowTop : null]}>
        <Animated.View style={[styles.tag, { backgroundColor: color }, tagStyle]}>
          <Ionicons color="#FFFFFF" name={icon} size={15} />
          {/* No-break spaces: some Android tablets measure the words a hair too
              narrow and drop the last one onto a second line */}
          <Text ellipsizeMode="clip" maxFontSizeMultiplier={1.2} numberOfLines={1} style={styles.tagText}>
            {label.replace(/ /g, '\u00A0')}
          </Text>
        </Animated.View>
      </View>
    </View>
  );
};

// A coloured box and name tag round part of a page, shown by the tutorial. It
// takes no space of its own, so the page looks the same without it.
const TutorialLabel = ({ children, isShown, ...mark }: TutorialLabelProps) => (
  <View>
    {isShown ? <Mark {...mark} /> : null}
    {children}
  </View>
);

const styles = StyleSheet.create({
  box: {
    borderRadius: 14,
    borderWidth: 2.5,
    bottom: -9,
    left: -10,
    position: 'absolute',
    right: -10,
    top: -9,
  },
  tag: {
    alignItems: 'center',
    borderRadius: 999,
    columnGap: 6,
    flexDirection: 'row',
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  tagRow: {
    alignItems: 'flex-end',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  tagRowTop: {
    justifyContent: 'flex-start',
    top: -5,
  },
  tagText: {
    color: '#FFFFFF',
    fontFamily: 'DMSans-SemiBold',
    fontSize: 13,
    lineHeight: 16,
  },
});

export default TutorialLabel;
