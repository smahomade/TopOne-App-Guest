import React from 'react';
import { Alert, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import TextLink from './TextLink';

// Google Play and the App Store both want the privacy policy linked inside the
// app, as well as on the store page. It opens in a browser sheet over the app.
const PRIVACY_URL = 'https://topone.co.uk/privacy/';

const openPrivacyPolicy = async () => {
  try {
    await WebBrowser.openBrowserAsync(PRIVACY_URL);
  } catch {
    Alert.alert('Could not open the page', `You can read it at ${PRIVACY_URL}`);
  }
};

const PrivacyLink = ({ containerStyles = '' }: { containerStyles?: string }) => (
  <View className={`items-center ${containerStyles}`}>
    <TextLink label="Privacy Policy" sizeClassName="text-sm" onPress={() => void openPrivacyPolicy()} />
  </View>
);

export default PrivacyLink;
