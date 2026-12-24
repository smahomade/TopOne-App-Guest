import { Alert, View, Text, Image, useWindowDimensions } from 'react-native';
import React, { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import FormScrollView from '../../components/FormScrollView';
import { images } from '../../constants';
import FormField from '../../components/FormField';
import CustomButton from '../../components/CustomButton';
import TextLink from '../../components/TextLink';
import PrivacyLink from '../../components/PrivacyLink';
import { router } from 'expo-router';
import { getErrorText } from '../../lib/errors';
import { askForMissingDetails } from '../../lib/missingDetails';
import { hasPendingBooking } from '../../lib/pendingBooking';
import { supabase } from '../../lib/supabase';
import { getEmailLimitAlert } from '../../lib/emailLimit';
import PasswordStrengthMeter from '../../components/PasswordStrengthMeter';
import PhoneField, { isFullPhoneNumber } from '../../components/PhoneField';
import InfoModal from '../../components/InfoModal';
import GoogleSignInButton from '../../components/GoogleSignInButton';
import GuestButton from '../../components/GuestButton';
import HelpButton from '../../components/HelpButton';
import SalonLogo from '../../components/SalonLogo';

const rules = [
  (v: string) => v.length >= 8,
  (v: string) => /[A-Z]/.test(v),
  (v: string) => /[0-9]/.test(v),
  (v: string) => /[^A-Za-z0-9]/.test(v),
];

const getScore = (value: string): number => {
  const passed = rules.filter(r => r(value)).length;
  if (!value || passed <= 1) return 0;
  if (passed === 2) return 1;
  if (passed === 3) return 2;
  return 3;
};

const SignUp = () => {
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    password: '',
  });

  const [isSubmitting, setisSubmitting] = useState(false);
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  const [showConfirmEmailModal, setShowConfirmEmailModal] = useState(false);
  const [showExistingAccountModal, setShowExistingAccountModal] = useState(false);
  // On short phones like the iPhone SE, a smaller logo brings the Sign Up
  // button closer to the screen
  const { height } = useWindowDimensions();
  const logoHeight = height < 700 ? 56 : 85;

  const requiredFieldErrors = {
    email: form.email.trim().length === 0,
    firstName: form.firstName.trim().length === 0,
    password: form.password.length === 0,
    // A field typed in and then cleared still reports its country code
    // ("+44"), so it must be a whole number, not just something
    phone: !isFullPhoneNumber(form.phone.trim()),
  };

  const submit = async () => {
    const trimmedFirstName = form.firstName.trim();
    const trimmedPhone = form.phone.trim();
    const trimmedEmail = form.email.trim().toLowerCase();

    if (!trimmedFirstName || requiredFieldErrors.phone || !trimmedEmail || !form.password) {
      setShowRequiredErrors(true);
      askForMissingDetails([
        requiredFieldErrors.firstName && 'your first name',
        requiredFieldErrors.phone && 'your full phone number',
        requiredFieldErrors.email && 'your email',
        requiredFieldErrors.password && 'a password',
      ]);
      return;
    }

    if (getScore(form.password) < 2) {
      Alert.alert('Weak password', 'Please choose a stronger password. Try adding an uppercase letter, a number, or a special character.');
      return;
    }

    setShowRequiredErrors(false);
    setisSubmitting(true);

const { data: { user, session }, error } = await supabase.auth.signUp({
  email: trimmedEmail,
  password: form.password,
  options: {
    emailRedirectTo: 'topone://confirm',
    data: {
      first_name: trimmedFirstName,
      last_name: form.lastName.trim(),
      phone_number: trimmedPhone,
    },
  },
})

    const emailLimit = getEmailLimitAlert(error, 'signUp');

    if (emailLimit) {
      Alert.alert(emailLimit.title, emailLimit.message);
      setisSubmitting(false);
      return;
    }

    if (error) {
      Alert.alert('Sign up failed', getErrorText(error, 'Please try again.'));
    } else if (user && session) {
      const { error: profileError } = await supabase
        .from('profiles')
        .upsert({
          id: user.id,
          first_name: trimmedFirstName,
          last_name: form.lastName.trim(),
          phone_number: trimmedPhone,
          username: trimmedEmail,
          updated_at: new Date(),
        });

      if (profileError) {
        Alert.alert('Profile setup failed', getErrorText(profileError, 'Please try again.'));
      } else {
        Alert.alert('Signup successful', 'Welcome to Top One!');
        // A request put together before signing up is sent from Messages.
        router.replace((await hasPendingBooking()) ? '/book' : '/home');
      }
    } else if (user && !session) {
      if (user.identities && user.identities.length === 0) {
        setShowExistingAccountModal(true);
      } else {
        setShowConfirmEmailModal(true);
      }
    }

    setisSubmitting(false);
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
              style={{ width: 150, height: logoHeight }}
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
              Create your account
            </Text>
            <Text className="mt-2 text-center font-pregular text-sm text-muted">
              Fill in your details to book appointments.
            </Text>
          </View>

          <GoogleSignInButton
            returnTo="home"
            dividerPosition="below"
            dividerText="or sign up with email"
            containerStyles="mt-6"
          />

          {/* First Name + Last Name side by side */}
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 24 }}>
            <View style={{ flex: 1 }}>
              <FormField
                title="First Name"
                value={form.firstName}
                handleChangeText={(value: string) => setForm({ ...form, firstName: value })}
                isRequired
                requiredReason="We need your name so we know who the account belongs to."
                placeholder="First name"
                autoCapitalize="words"
                hasError={showRequiredErrors && requiredFieldErrors.firstName}
              />
            </View>
            <View style={{ flex: 1 }}>
              <FormField
                title="Last Name"
                value={form.lastName}
                handleChangeText={(value: string) => setForm({ ...form, lastName: value })}
                placeholder="Last name"
                autoCapitalize="words"
              />
            </View>
          </View>

<PhoneField
  value={form.phone}
  onChangePhone={(full) => setForm({ ...form, phone: full })}
  OtherStyles="mt-5"
  hasError={showRequiredErrors && requiredFieldErrors.phone}
            />
{showRequiredErrors && requiredFieldErrors.phone && (
  <Text className="mt-2 font-pregular text-sm text-[#B3261E]">
    Enter your full phone number.
  </Text>
)}

          <FormField
            title="Email"
            value={form.email}
            handleChangeText={(value: string) => setForm({ ...form, email: value })}
            OtherStyles="mt-5"
            keyboardType="email-address"
            isRequired
            requiredReason="Your email is your username for signing in to the app."
            placeholder="Enter your email"
            hasError={showRequiredErrors && requiredFieldErrors.email}
          />

          <FormField
            title="Password"
            value={form.password}
            handleChangeText={(value: string) => setForm({ ...form, password: value })}
            OtherStyles="mt-5"
            isRequired
            requiredReason={`A strong password should have:\n• At least 8 characters\n• An uppercase letter (A–Z)\n• A number (0–9)\n• A special character (!@#$...)`}
            placeholder="Create a password"
            hasError={showRequiredErrors && requiredFieldErrors.password}
          />
          <PasswordStrengthMeter value={form.password} />

          <CustomButton
            title="Sign Up"
            handlePress={submit}
            containerStyles="mt-7 w-full"
            isLoading={isSubmitting}
          />

          <View className="pt-3 flex-row flex-wrap items-center justify-center" style={{ columnGap: 8 }}>
            <Text className="text-base text-muted font-pregular">
              Have an account already?
            </Text>
            <TextLink label="Sign in" href="/sign-in" sizeClassName="text-base" />
          </View>

          <GuestButton />

          <PrivacyLink />
        </View>

        <HelpButton topic="signUp" accountEmail={form.email} />
      </FormScrollView>

      <InfoModal
        visible={showConfirmEmailModal}
        title="Confirm your email"
        message="A confirmation link has been sent to your email. Please verify it to complete sign up."
        onClose={() => setShowConfirmEmailModal(false)}
      />

      <InfoModal
        visible={showExistingAccountModal}
        title="Account already exists"
        message="An account with this email already exists. Try signing in instead."
        buttonText="Go to Sign In"
        onClose={() => {
          setShowExistingAccountModal(false);
          router.push('/sign-in');
        }}
      />
    </SafeAreaView>
  );
};

export default SignUp;