import { useEffect, useState } from 'react'
import { View, Text, ActivityIndicator, ScrollView } from 'react-native'
import * as Linking from 'expo-linking'
import { StatusBar } from 'expo-status-bar'
import { router } from 'expo-router'
import { useRetryOnReturn } from '../hooks/useRetryOnReturn'
import { extractTokens, getOpenedLink, signInFromLink, type LinkTokens } from '../lib/authLinks'
import { hasPendingBooking } from '../lib/pendingBooking'
import CustomButton from '../components/CustomButton'

// Longer than this looks stuck. The answer is still used if it comes later.
const GIVE_UP_AFTER_MS = 15000

// Supabase confirms the email before it opens the app, and says so in the link
// if it couldn't. So without an error the account is ready, whatever went wrong
// afterwards, and signing up again would be the wrong advice.
const PROBLEMS = {
  badLink: {
    title: "This link didn't work",
    message:
      "It may have expired or already been used. If you've already confirmed your email, sign in. If not, sign up again and we'll send you a new link.",
  },
  offline: {
    title: 'Nearly there',
    message: "Your email is confirmed, but we couldn't sign you in. Check your internet connection and try again.",
  },
  notSignedIn: {
    title: 'Nearly there',
    message: 'Your email should be confirmed now. Sign in with the email and password you chose.',
  },
}

export default function Confirm() {
  const [tokens, setTokens] = useState<LinkTokens | null>(null)
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null)

  useEffect(() => {
    let hasAnswer = false

    const readLink = (url: string | null) => {
      const { accessToken, refreshToken, error, errorCode } = extractTokens(url ?? '')

      if (error || errorCode) {
        hasAnswer = true
        setProblem('badLink')
      } else if (accessToken && refreshToken) {
        hasAnswer = true
        setProblem(null)
        setTokens({ accessToken, refreshToken })
      }
    }

    // The link may have cold-started the app, or arrived while it was open.
    void getOpenedLink().then(readLink)

    const subscription = Linking.addEventListener('url', ({ url }) => readLink(url))

    // Nothing usable arrived - explain rather than spin forever.
    const timeout = setTimeout(() => {
      if (!hasAnswer) {
        setProblem('notSignedIn')
      }
    }, 5000)

    return () => {
      clearTimeout(timeout)
      subscription.remove()
    }
  }, [])

  useEffect(() => {
    if (!tokens) {
      return undefined
    }

    let isCurrent = true
    const timer = setTimeout(() => setProblem('offline'), GIVE_UP_AFTER_MS)

    void signInFromLink(tokens, () => isCurrent).then(async (result) => {
      // A request put together before signing up is sent from Messages.
      const nextPage = (await hasPendingBooking()) ? '/book' : '/home'

      if (!isCurrent) {
        return
      }

      clearTimeout(timer)

      if (result === 'signed in') {
        router.replace(nextPage)
      } else {
        setProblem(result === 'offline' ? 'offline' : 'notSignedIn')
      }
    })

    return () => {
      isCurrent = false
      clearTimeout(timer)
    }
  }, [tokens])

  const tryAgain = () => {
    setProblem(null)
    // A new copy, so that the sign-in above starts again
    setTokens((current) => current && { ...current })
  }

  useRetryOnReturn(problem === 'offline', tryAgain)

  if (problem) {
    const { title, message } = PROBLEMS[problem]
    const signIn = () => router.replace('/sign-in')

    return (
      // Scrolls when large text doesn't fit
      <ScrollView
        alwaysBounceVertical={false}
        style={{ flex: 1, backgroundColor: '#F4F1EC' }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 64 }}
      >
        <StatusBar style='dark' />
        <Text className="text-center text-[28px] text-ink font-display">
          {title}
        </Text>
        <Text className="mt-4 text-center font-pregular text-base leading-6 text-muted">
          {message}
        </Text>
        <CustomButton
          title={problem === 'offline' ? 'Try again' : 'Sign In'}
          handlePress={problem === 'offline' ? tryAgain : signIn}
          containerStyles="mt-8 w-full"
        />
        {problem !== 'notSignedIn' && (
          <CustomButton
            title={problem === 'offline' ? 'Sign In' : 'Sign Up'}
            handlePress={problem === 'offline' ? signIn : () => router.replace('/sign-up')}
            containerStyles="mt-3 w-full border border-ink"
            backgroundColor="#FFFFFF"
            textColor="#1A1817"
          />
        )}
      </ScrollView>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#F4F1EC', alignItems: 'center', justifyContent: 'center' }}>
      {/* The start screen's clock is white; this page is cream */}
      <StatusBar style='dark' />
      <ActivityIndicator size="large" color="#1A1817" />
      <Text style={{ color: '#3F3A35', marginTop: 16, fontFamily: 'DMSans-Regular' }}>
        Confirming your email...
      </Text>
    </View>
  )
}
