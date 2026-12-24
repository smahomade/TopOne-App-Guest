import React, { useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import CustomButton from './CustomButton';

const SALON_EMAIL = 'enquiriesrichmond@top1one.co.uk';
// Joined with no-break spaces, so the number never splits over two lines
const SALON_PHONE = '0208\u00A0940\u00A06111';

const TOPICS = {
  signIn: { label: 'Get help signing in', problem: 'signing in', title: 'Trouble signing in?' },
  signUp: { label: 'Get help creating an account', problem: 'creating an account', title: 'Trouble signing up?' },
  password: { label: 'Get help with your password', problem: 'resetting my password', title: 'Trouble with your password?' },
};

type HelpButtonProps = {
  topic: keyof typeof TOPICS;
  /** What's typed in the email box so far, so the salon can find the account. */
  accountEmail?: string;
};

const deviceName = () =>
  Platform.OS === 'android' ? `Android ${Platform.constants.Release}` : `iOS ${Platform.Version}`;

const helpEmailUrl = (problem: string, accountEmail: string) => {
  const subject = `TopOne app: I need help ${problem}`;
  const body = [
    'Hi TopOne,',
    '',
    `I need help ${problem}.`,
    '',
    'My name: ',
    'My phone number: ',
    `The email I'm using in the app: ${accountEmail.trim()}`,
    'What happens when I try: ',
    '',
    "(Please don't include your password.)",
    '',
    `TopOne app ${Constants.expoConfig?.version ?? ''}, ${deviceName()}`,
  ].join('\r\n');

  return `mailto:${SALON_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
};

// "Help" in the top corner of the sign-in pages, for someone who can't get in
// and so can't message the salon from the app. A pop-up says what happens next,
// then Contact support opens their own email app with a message to the salon
// already started; nothing is sent until they press send.
//
// Put it last inside the page's scroll view: it then sits on top of the logo
// row, which would otherwise take the tap, and scrolls away with it instead of
// covering the form.
const HelpButton = ({ topic, accountEmail = '' }: HelpButtonProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [hasNoEmailApp, setHasNoEmailApp] = useState(false);
  const { label, problem, title } = TOPICS[topic];

  const openPopUp = () => {
    setHasNoEmailApp(false);
    setIsOpen(true);
  };

  const openEmail = async () => {
    try {
      await Linking.openURL(helpEmailUrl(problem, accountEmail));
      setIsOpen(false);
    } catch {
      // No email app on the phone, or none set up: the same pop-up changes to
      // the salon's details, as iOS can't open a second one while it closes.
      setHasNoEmailApp(true);
    }
  };

  return (
    <>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        onPress={openPopUp}
        style={({ pressed }) => ({
          alignItems: 'center',
          columnGap: 4,
          flexDirection: 'row',
          minHeight: 36,
          opacity: pressed ? 0.6 : 1,
          position: 'absolute',
          right: 16,
          top: 12,
        })}
      >
        <Ionicons name="help-circle-outline" size={22} color="#1A1817" />
        <Text className="font-psemibold text-base text-ink" maxFontSizeMultiplier={1.3}>
          Help
        </Text>
      </Pressable>

      <Modal visible={isOpen} transparent animationType="fade" onRequestClose={() => setIsOpen(false)}>
        <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0, 0, 0, 0.6)' }}>
          <View className="w-full rounded-2xl bg-card p-6" style={{ maxWidth: 480 }}>
            <Text className="text-center font-psemibold text-xl text-ink">
              {hasNoEmailApp ? 'Contact the salon' : title}
            </Text>
            <Text className="mt-3 text-center font-pregular text-base text-muted">
              {hasNoEmailApp
                ? `We couldn't open an email app on this phone. Email us at ${SALON_EMAIL} or call ${SALON_PHONE}.`
                : `Send us an email and we'll help. We've started it for you. You can also call ${SALON_PHONE}.`}
            </Text>

            {hasNoEmailApp ? null : (
              <CustomButton title="Contact support" handlePress={() => void openEmail()} containerStyles="mt-6 w-full" />
            )}
            <Pressable
              accessibilityRole="button"
              className={`min-h-[52px] items-center justify-center rounded-xl border border-line ${hasNoEmailApp ? 'mt-6' : 'mt-3'}`}
              onPress={() => setIsOpen(false)}
            >
              <Text className="font-psemibold text-base text-muted">Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
};

export default HelpButton;
