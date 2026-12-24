import React from 'react'
import { ActivityIndicator, View } from 'react-native'
import Auth from '../../components/Auth'
import Account from '../../components/Account'
import LoadProblem from '../../components/LoadProblem'
import { useSession } from '../../hooks/useSession'

export default function App() {
  const { check, session, status } = useSession()

  if (session) {
    return (
      <View className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
        <Account key={session.user.id} session={session} />
      </View>
    )
  }

  if (status === 'known') {
    return (
      <View className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
        <Auth />
      </View>
    )
  }

  return (
    <View className="flex-1 items-center justify-center bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
      {status === 'failed' ? (
        <LoadProblem title="Your details couldn't be loaded" onRetry={check} />
      ) : (
        <ActivityIndicator size="large" color="#1A1817" />
      )}
    </View>
  )
}
