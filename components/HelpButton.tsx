import React, { useState } from 'react';
import { Platform, Pressable, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import InfoModal from './InfoModal';

const SALON_EMAIL = 'enquiriesrichmond@top1one.co.uk';
const SALON_PHONE = '0208 940 6111';

const TOPICS = {
  signIn: { label: 'Get help signing in', problem: 'signing in' },
  signUp: { label: 'Get help creating an account', problem: 'creating an account' },
  password: { label: 'Get help with your password', problem: 'resetting my password' },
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
// and so can't message the salon from the app. It opens their own email app
// with a message to the salon already started; nothing is sent until they
// press send.
//
// Put it last inside the page's scroll view: it then sits on top of the logo
// row, which would otherwise take the tap, and scrolls away with it instead of
// covering the form.
const HelpButton = ({ topic, accountEmail = '' }: HelpButtonProps) => {
  const [showContactDetails, setShowContactDetails] = useState(false);
  const { label, problem } = TOPICS[topic];

  const openEmail = async () => {
    try {
      await Linking.openURL(helpEmailUrl(problem, accountEmail));
    } catch {
      // No email app on the phone, or none set up
      setShowContactDetails(true);
    }
  };

  return (
    <>
      <Pressable
        accessibilityHint="Starts an email to the salon"
        accessibilityLabel={label}
        accessibilityRole="button"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        onPress={() => void openEmail()}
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

      <InfoModal
        visible={showContactDetails}
        title="Contact the salon"
        message={`We couldn't open an email app on this phone. Email us at ${SALON_EMAIL} or call ${SALON_PHONE}.`}
        onClose={() => setShowContactDetails(false)}
      />
    </>
  );
};

export default HelpButton;
