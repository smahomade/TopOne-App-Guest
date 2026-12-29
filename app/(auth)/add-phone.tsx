import { BackHandler, Image, Text, View } from 'react-native'
import React, { useCallback, useEffect, useState } from 'react'
import { SafeAreaView } from 'react-native-safe-area-context'
import FormScrollView from '../../components/FormScrollView'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import type { User } from '@supabase/supabase-js'
import { images } from '../../constants'
import PhoneField, { isFullPhoneNumber } from '../../components/PhoneField'
import CustomButton from '../../components/CustomButton'
import InfoModal from '../../components/InfoModal'
import { getErrorText } from '../../lib/errors'
import { supabase } from '../../lib/supabase'
import { releasePendingBooking } from '../../lib/pendingBooking'
import { forgetPhone } from '../../lib/phoneNotifications'
import { continueAfterSignIn, savePhoneNumber } from '../../lib/googleSignIn'
import SalonLogo from '../../components/SalonLogo';

// Shown after a Google sign-in when the profile has no phone number. Google
// doesn't share it, and the salon needs it to confirm bookings. It also comes
// back whenever a signed-in customer still has no number and opens the app or
// a tab (hooks/useRequirePhoneNumber.ts), say after closing the app on this
// screen. Once it's saved, the profile has one and this screen doesn't come up
// again.

type SignedInAs = { firstName: string; email: string; withGoogle: boolean }

// Google sign-in copies the first name into first_name (an email sign-up sets
// it too). Before that's saved, Google's own full_name or name is all there is.
function firstNameOf(user: User): string {
  const details = user.user_metadata ?? {}
  const candidates = [details.first_name, details.full_name, details.name]
  const found = candidates.find((value): value is string => typeof value === 'string' && value.trim() !== '')
  return found ? found.trim().split(/\s+/)[0] : ''
}

// Nearly everyone here signed in with Google. The rest are older email accounts
// saved before a number was required, so the screen doesn't mention Google then.
function hasGoogle(user: User): boolean {
  const providers = user.app_metadata?.providers
  return Array.isArray(providers) ? providers.includes('google') : user.app_metadata?.provider === 'google'
}

const AddPhone = () => {
  // 'profile' when Google sign-in started on the Profile tab.
  const { next } = useLocalSearchParams<{ next?: string }>()
  // Null until the session is read, which takes a moment: the greeting stays
  // hidden until then so it doesn't change in front of the customer.
  const [signedInAs, setSignedInAs] = useState<SignedInAs | null>(null)
  const [phone, setPhone] = useState('')
  const [showRequiredError, setShowRequiredError] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Leaving is by "Finish signing up" or "Use a different account". The back button
  // would leave a signed-in customer with no number, and a waiting booking
  // request isn't sent without one.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => true)
      return () => subscription.remove()
    }, [])
  )

  // Greets the customer by name and shows which account they used, so they can
  // tell the sign-in worked and spot the wrong account.
  useEffect(() => {
    let isMounted = true

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (isMounted) {
        setSignedInAs({
          firstName: session ? firstNameOf(session.user) : '',
          email: session?.user.email?.trim() ?? '',
          withGoogle: session ? hasGoogle(session.user) : true,
        })
      }
    })

    return () => {
      isMounted = false
    }
  }, [])

  const save = async () => {
    if (!isFullPhoneNumber(phone)) {
      setShowRequiredError(true)
      return
    }

    setShowRequiredError(false)
    setIsSaving(true)

    try {
      await savePhoneNumber(phone)

      if (next === 'profile') {
        // Back to the Profile tab underneath, which now shows the account.
        const sendingBooking = await continueAfterSignIn(null)

        if (!sendingBooking && router.canGoBack()) {
          router.back()
        } else if (!sendingBooking) {
          router.replace('/profile')
        }
      } else {
        await continueAfterSignIn('/home')
      }
    } catch (error) {
      setSaveError(getErrorText(error, 'Something went wrong. Please try again.'))
    } finally {
      setIsSaving(false)
    }
  }

  const switchAccount = async () => {
    // A saved booking request stays saved for whoever signs in next.
    releasePendingBooking()
    await supabase.auth.signOut()
    void forgetPhone()

    if (next === 'profile' && router.canGoBack()) {
      router.back()
    } else {
      router.replace('/sign-in')
    }
  }

  // Assume Google until the session is read: it nearly always is.
  const withGoogle = signedInAs?.withGoogle ?? true

  return (
    <SafeAreaView className="bg-cream h-full">
      <FormScrollView
        bounces={false}
        alwaysBounceVertical={false}
        overScrollMode="never"
        contentContainerStyle={{ flexGrow: 1 }}
      >
        {/* One group, a third of the way down: the spare height is split 1:2
            above and below it, and on a short phone both shrink to nothing.
            (Splitting the screen into a logo half and a form half, as Log in
            does, left this short form with a big empty gap under the logo.) */}
        <View style={{ flexGrow: 1 }} />
        <View className="px-4 py-6">
          <View className="items-center">
            <SalonLogo
              resizeMode="contain"
              style={{ width: 150, height: 85 }}
            />
          </View>

          <View
            className="mt-8"
            style={{ opacity: signedInAs ? 1 : 0 }}
            accessibilityElementsHidden={!signedInAs}
            importantForAccessibility={signedInAs ? 'auto' : 'no-hide-descendants'}
          >
            <Text
              accessibilityRole="header"
              className="text-[28px] text-ink font-display text-center"
            >
              {signedInAs?.firstName ? `Welcome, ${signedInAs.firstName}!` : 'Welcome!'}
            </Text>
            <Text className="mt-2 text-center font-pregular text-sm text-muted">
              {`You're signed in${withGoogle ? ' with Google' : ''}${signedInAs && !signedInAs.email ? '.' : ' as'}`}
            </Text>
            {/* On its own line, so a long address isn't split across two. While
                the session loads, a blank line holds its place so nothing
                below moves when the address appears. */}
            {!signedInAs || signedInAs.email ? (
              <Text className="text-center font-psemibold text-sm text-ink">
                {signedInAs?.email ?? ' '}
              </Text>
            ) : null}
          </View>

          {/* The field's own "Phone Number" label is the step's heading; why
              it's needed sits underneath, where it's read while typing. */}
          <View className="mt-8">
            <PhoneField
              value={phone}
              onChangePhone={setPhone}
              hasError={showRequiredError}
            />
          </View>
          {showRequiredError && (
            <Text className="mt-2 font-pregular text-sm text-[#B3261E]">
              Enter your full phone number.
            </Text>
          )}
          <Text className="mt-2 font-pregular text-sm text-muted">
            {`The salon uses it to confirm your bookings.${withGoogle ? " Google doesn't share it with us." : ''}`}
          </Text>

          <CustomButton
            // Says the number is the last step. An older email account isn't
            // signing up, so it just saves.
            title={withGoogle ? 'Finish signing up' : 'Save and continue'}
            handlePress={save}
            containerStyles="mt-7 w-full"
            isLoading={isSaving}
          />

          <View className="pt-5 flex-row flex-wrap items-center justify-center" style={{ columnGap: 8 }}>
            <Text className="text-base text-muted font-pregular">
              Not you?
            </Text>
            <Text
              className="text-base font-psemibold text-ink underline"
              onPress={switchAccount}
            >
              Use a different account
            </Text>
          </View>
        </View>
        <View style={{ flexGrow: 2 }} />
      </FormScrollView>

      <InfoModal
        visible={saveError !== null}
        title="Couldn't save your number"
        message={saveError ?? ''}
        onClose={() => setSaveError(null)}
      />
    </SafeAreaView>
  )
}

export default AddPhone
