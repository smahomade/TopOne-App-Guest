import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';

const SEEN_KEY = 'topone.guideSeen';

const STEPS = [
  {
    title: 'Choose your services',
    text: "Slide the row at the top to see every type, then tap Add on what you'd like.",
  },
  {
    title: 'Pick your dates',
    text: "Choose up to three days that suit you. You don't pay in the app.",
  },
  {
    title: 'We reply in Messages',
    text: 'Sign in to send your request. The salon confirms your time in Messages.',
  },
  {
    title: 'Look out for offers',
    text: 'Our latest offers are on the Home page. New to TopOne? Some are just for you.',
  },
];

// A short guide to booking, shown once: the first time someone gets past the
// start screen. Skipping it counts as seeing it.
const FirstTimeGuide = () => {
  const isFocused = useIsFocused();
  const [isUnseen, setIsUnseen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const step = STEPS[stepIndex];
  const isLastStep = stepIndex === STEPS.length - 1;

  useEffect(() => {
    let active = true;

    AsyncStorage.getItem(SEEN_KEY)
      .then((seen) => {
        if (active && !seen) {
          setIsUnseen(true);
        }
      })
      // Storage can't be read: carry on without the guide.
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  const finish = () => {
    setIsUnseen(false);
    void AsyncStorage.setItem(SEEN_KEY, 'yes').catch(() => undefined);
  };

  return (
    // Only over the tabs, so it never covers sign-in or the phone number step.
    <Modal animationType="fade" transparent visible={isUnseen && isFocused} onRequestClose={finish}>
      <View className="flex-1 items-center justify-center bg-black/70 px-5">
        <View className="w-full rounded-3xl border border-line bg-card" style={{ maxHeight: '85%', maxWidth: 480 }}>
          <ScrollView contentContainerStyle={{ padding: 24 }}>
            <View className="flex-row items-center justify-between" style={{ minHeight: 20 }}>
              <Text className="font-psemibold text-xs uppercase tracking-widest text-muted">
                {stepIndex + 1} of {STEPS.length}
              </Text>
              {isLastStep ? null : (
                <TouchableOpacity
                  accessibilityRole="button"
                  hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}
                  onPress={finish}
                >
                  <Text className="font-psemibold text-sm text-muted">Skip</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Room for the longest step, so the button stays put under the thumb */}
            <View style={{ minHeight: 132 }}>
              <Text className="mt-4 font-display text-[26px] text-ink">{step.title}</Text>
              <Text className="mt-3 font-pregular text-base leading-6 text-muted">{step.text}</Text>
            </View>

            <View className="mt-4 flex-row items-center justify-center" style={{ columnGap: 8 }}>
              {STEPS.map((item, index) => (
                <View
                  key={item.title}
                  className={`h-2 rounded-full ${index === stepIndex ? 'bg-ink' : 'bg-line'}`}
                  style={{ width: index === stepIndex ? 20 : 8 }}
                />
              ))}
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              activeOpacity={0.82}
              className="mt-5 items-center rounded-2xl bg-ink px-4 py-4"
              onPress={() => (isLastStep ? finish() : setStepIndex(stepIndex + 1))}
            >
              <Text className="font-psemibold text-sm text-cream">{isLastStep ? 'Start booking' : 'Next'}</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

export default FirstTimeGuide;
