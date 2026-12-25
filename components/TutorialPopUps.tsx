import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { router, useIsFocused, usePathname } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import TutorialLayer from '@/components/TutorialLayer';
import { supabase } from '@/lib/supabase';
import { closeTutorial, startTutorial, useTutorial } from '@/lib/tutorial';

const SEEN_KEY = 'topone.tutorialSeen';
const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

type PopUpButton = { label: string; look?: 'main' | 'outline' | 'plain'; onPress: () => void };

type PopUpProps = {
  buttons: PopUpButton[];
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconBackground: string;
  onBack: () => void;
  text: string;
  title: string;
};

// Part of the page rather than a Modal: iOS won't open a Modal while another
// is still closing, and the closing card comes straight after the calendar.
const PopUp = ({ buttons, icon, iconBackground, onBack, text, title }: PopUpProps) => {
  const shown = useSharedValue(0);

  useEffect(() => {
    shown.set(withTiming(1, { duration: 300, easing: EASE_SHEET }));
  }, [shown]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });

    return () => subscription.remove();
  }, [onBack]);

  // Not Reanimated's `entering`: with the phone's animations switched off, the
  // closing card then never appeared.
  const backdropStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const cardStyle = useAnimatedStyle(() => ({ transform: [{ translateY: 20 * (1 - shown.get()) }] }));

  return (
    <Animated.View accessibilityViewIsModal style={[styles.backdrop, backdropStyle]}>
      <Animated.View style={[styles.card, cardStyle]}>
        <ScrollView contentContainerStyle={styles.cardContent}>
          <View style={[styles.icon, { backgroundColor: iconBackground }]}>
            <Ionicons color="#1A1817" name={icon} size={32} />
          </View>
          <Text className="text-center font-display text-[26px] text-ink">{title}</Text>
          <Text className="mb-6 mt-3 text-center font-pregular text-base text-muted">{text}</Text>

          {buttons.map(({ label, look = 'main', onPress }, index) => (
            <Pressable
              accessibilityRole="button"
              className={`min-h-[52px] w-full items-center justify-center rounded-2xl px-4 ${index > 0 ? 'mt-2' : ''} ${
                look === 'main' ? 'bg-ink' : look === 'outline' ? 'border border-line' : ''
              }`}
              key={label}
              onPress={onPress}
            >
              <Text className={`font-psemibold text-base ${look === 'main' ? 'text-cream' : 'text-muted'}`}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </Animated.View>
    </Animated.View>
  );
};

/** Whether to offer the tutorial: once per phone, the first time Home is open. */
const useTutorialOffer = (isHomeOpen: boolean) => {
  const [isUnseen, setIsUnseen] = useState(false);
  const [isOffered, setIsOffered] = useState(false);

  useEffect(() => {
    let isActive = true;

    Promise.all([AsyncStorage.getItem(SEEN_KEY), AccessibilityInfo.isScreenReaderEnabled()])
      .then(([seen, hasScreenReader]) => {
        // It points at things on the screen, which is no help to someone
        // having the screen read out.
        if (isActive && !seen && !hasScreenReader) {
          setIsUnseen(true);
        }
      })
      // Storage can't be read: carry on without it.
      .catch(() => undefined);

    return () => {
      isActive = false;
    };
  }, []);

  // A moment to see Home first
  useEffect(() => {
    if (!isUnseen || !isHomeOpen) {
      setIsOffered(false);
      return;
    }

    const timer = setTimeout(() => setIsOffered(true), 600);

    return () => clearTimeout(timer);
  }, [isHomeOpen, isUnseen]);

  // Either answer counts as seen, so it never asks twice.
  const markSeen = () => {
    setIsUnseen(false);
    setIsOffered(false);
    void AsyncStorage.setItem(SEEN_KEY, 'yes').catch(() => undefined);
  };

  return { isOffered, markSeen };
};

// The tutorial's parts that belong to the tabs: asking whether they'd like it,
// pointing at things on Home and Services, and the card at the end.
const TutorialPopUps = () => {
  // Only over the tabs, so it never covers sign-in or the phone number step.
  const isFocused = useIsFocused();
  const pathname = usePathname();
  const { isGuest, phase } = useTutorial();
  const { isOffered, markSeen } = useTutorialOffer(isFocused && pathname === '/home');

  const start = async () => {
    markSeen();
    const { data } = await supabase.auth.getSession();
    startTutorial(!data.session);
  };

  const closeAndGo = (path?: '/services' | '/sign-in' | '/sign-up') => {
    closeTutorial();

    if (path) {
      router.push(path);
    }
  };

  if (!isFocused) {
    return null;
  }

  if (isOffered) {
    return (
      <PopUp
        buttons={[
          { label: 'Yes, show me', onPress: () => void start() },
          { label: 'No thanks', look: 'outline', onPress: markSeen },
        ]}
        icon="compass-outline"
        iconBackground="#F4F1EC"
        onBack={markSeen}
        text="We'll show you the salon and practise a booking. Nothing gets sent."
        title="Would you like a tutorial?"
      />
    );
  }

  if (phase === 'done') {
    return isGuest ? (
      <PopUp
        buttons={[
          { label: 'Sign up', onPress: () => closeAndGo('/sign-up') },
          { label: 'Sign in', look: 'outline', onPress: () => closeAndGo('/sign-in') },
          { label: 'Look around first', look: 'plain', onPress: () => closeAndGo() },
        ]}
        icon="checkmark"
        iconBackground="#F2B441"
        onBack={closeTutorial}
        text="You need an account to send a booking, so the salon can reply and confirm your time."
        title="Sign up to book"
      />
    ) : (
      <PopUp
        buttons={[
          { label: 'Start booking', onPress: () => closeAndGo('/services') },
          { label: 'Stay on Home', look: 'outline', onPress: () => closeAndGo() },
        ]}
        icon="checkmark"
        iconBackground="#F2B441"
        onBack={closeTutorial}
        text="Your practice booking has been cleared. Nothing was sent."
        title="You're ready to book"
      />
    );
  }

  return <TutorialLayer name="tabs" />;
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    backgroundColor: 'rgba(20, 17, 15, 0.74)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    maxHeight: '90%',
    maxWidth: 480,
    width: '100%',
  },
  cardContent: {
    alignItems: 'center',
    paddingBottom: 20,
    paddingHorizontal: 24,
    paddingTop: 28,
  },
  icon: {
    alignItems: 'center',
    borderRadius: 32,
    height: 64,
    justifyContent: 'center',
    marginBottom: 16,
    width: 64,
  },
});

export default TutorialPopUps;
