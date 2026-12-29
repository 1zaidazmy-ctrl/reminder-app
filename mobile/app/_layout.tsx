import { DarkTheme, Stack, ThemeProvider, useRouter, useSegments } from 'expo-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { loadConnection } from '../src/api/client'
import { Loading } from '../src/components/ui'
import { colors } from '../src/theme'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
      refetchOnWindowFocus: true,
    },
  },
})

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    border: colors.borderSoft,
    primary: colors.accent,
  },
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider value={navTheme}>
            <StatusBar style="light" />
            <ConnectionGate />
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

/**
 * Every screen needs a server, so the stack does not mount until the stored
 * connection has been read — otherwise the first queries fire unauthenticated
 * and the user sees an error flash before the connect screen appears.
 */
function ConnectionGate() {
  const [ready, setReady] = useState(false)
  const [connected, setConnected] = useState(false)
  const segments = useSegments()
  const router = useRouter()

  useEffect(() => {
    loadConnection()
      .then((conn) => setConnected(Boolean(conn)))
      .finally(() => setReady(true))
  }, [])

  useEffect(() => {
    if (!ready) return
    const onConnectScreen = segments[0] === 'connect'
    if (!connected && !onConnectScreen) router.replace('/connect')
  }, [ready, connected, segments, router])

  if (!ready) return <Loading label="Starting up" />

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="connect" options={{ headerShown: false }} />
      <Stack.Screen name="schedule/[id]" options={{ title: 'Schedule' }} />
      <Stack.Screen name="template/[id]" options={{ title: 'Template' }} />
      <Stack.Screen name="contact/[id]" options={{ title: 'Contact' }} />
      <Stack.Screen name="group/[id]" options={{ title: 'Group' }} />
      <Stack.Screen name="history" options={{ title: 'Message history' }} />
      <Stack.Screen name="run/[id]" options={{ title: 'Run detail' }} />
    </Stack>
  )
}
