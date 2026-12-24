import React, { useState } from 'react';
import { Alert, Image, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import FormScrollView from '../../components/FormScrollView';
import FormField from '../../components/FormField';
import CustomButton from '../../components/CustomButton';
import HelpButton from '../../components/HelpButton';
import TextLink from '../../components/TextLink';
import { images } from '../../constants';
import { getErrorText } from '../../lib/errors';
import { supabase } from '../../lib/supabase';
import { getEmailLimitAlert } from '../../lib/emailLimit';
import SalonLogo from '../../components/SalonLogo';

const PASSWORD_RESET_REDIRECT_URL = 'topone://reset-password';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);

  const isEmailMissing = email.trim().length === 0;

  const submit = async () => {
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedEmail) {
      setShowRequiredErrors(true);
      Alert.alert('Missing email', 'Please enter the email address for your account.');
      return;
    }

    setShowRequiredErrors(false);
    setIsSubmitting(true);

    const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo: PASSWORD_RESET_REDIRECT_URL,
    });

    const emailLimit = getEmailLimitAlert(error, 'password');

    if (emailLimit) {
      Alert.alert(emailLimit.title, emailLimit.message);
      setIsSubmitting(false);
      return;
    }

    if (error) {
      Alert.alert('Reset failed', getErrorText(error, 'Please try again.'));
    } else {
      Alert.alert(
        'Check your email',
        'If this email is registered, a password reset link has been sent.'
      );
    }

    setIsSubmitting(false);
  };

  return (
    <SafeAreaView className="bg-cream h-full">
      <FormScrollView
        bounces={false}
        alwaysBounceVertical={false}
        overScrollMode="never"
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <View className="px-5 pb-4 pt-4">
          <View className="items-center">
            <SalonLogo
              resizeMode="contain"
              style={{ width: 150, height: 85 }}
            />
          </View>

          <View className="mt-2 items-center">
            {/* One line on every iPhone: shrinks a little on narrow ones */}
            <Text
              className="text-3xl text-ink font-display text-center"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              Reset your password
            </Text>
            <Text className="mt-2 text-center font-pregular text-sm text-muted">
              Enter your account email and we will send you a password reset link.
            </Text>
          </View>

          <FormField
            title="Email"
            value={email}
            handleChangeText={setEmail}
            OtherStyles="mt-6"
            keyboardType="email-address"
            isRequired
            requiredReason="We need your email to send the password reset link to the right account."
            placeholder="Enter your email"
            hasError={showRequiredErrors && isEmailMissing}
          />

          <CustomButton
            title="Send Reset Email"
            handlePress={submit}
            containerStyles="mt-7 w-full"
            isLoading={isSubmitting}
          />

          {/* On narrow phones the link moves to its own line instead of running edge to edge */}
          <View className="pt-3 flex-row flex-wrap items-center justify-center" style={{ columnGap: 8 }}>
            <Text className="text-base text-muted font-pregular">
              Remembered your password?
            </Text>
            <TextLink label="Back to sign in" href="/sign-in" sizeClassName="text-base" />
          </View>

          <Text className="mt-6 text-center font-pregular text-xs leading-5 text-muted">
            If there's an account for this email, we'll send it a link to reset your password. If it doesn't arrive within a few minutes, check your spam folder.
          </Text>
        </View>

        <HelpButton topic="password" accountEmail={email} />
      </FormScrollView>
    </SafeAreaView>
  );
};

export default ForgotPassword;