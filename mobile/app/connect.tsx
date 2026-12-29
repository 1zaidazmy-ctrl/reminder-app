import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ApiError, api, clearConnection, normalizeUrl, saveConnection } from '../src/api/client'
import type { ServerMeta } from '../src/api/types'
import { Banner, Body, Button, Card, Field, Heading, Input, Muted, Title } from '../src/components/ui'
import { colors, radius, space, type } from '../src/theme'

/**
 * First-run pairing.
 *
 * The server holds the schedules and does the sending, so the app's only job
 * here is to learn where it lives and prove it can authenticate.
 */
export default function ConnectScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()

  const [url, setUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [status, setStatus] = useState<'idle' | 'testing' | 'ok'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [meta, setMeta] = useState<ServerMeta | null>(null)

  const canSubmit = url.trim().length > 0 && apiKey.trim().length > 0

  async function testAndSave() {
    setStatus('testing')
    setError(null)
    setMeta(null)

    const candidate = { baseUrl: normalizeUrl(url), apiKey: apiKey.trim() }

    try {
      // /v1/meta is public, so a failure here is "wrong address", while a 401
      // from an authenticated call is "wrong key" — worth telling apart.
      const info = await api.get<ServerMeta>('/v1/meta', candidate)
      if (info?.service !== 'reminder-app') {
        throw new ApiError(0, 'That address answered, but it is not a reminder server')
      }

      await api.get('/v1/stats', candidate)

      await saveConnection(candidate)
      queryClient.clear()
      setMeta(info)
      setStatus('ok')

      setTimeout(() => router.replace('/'), 600)
    } catch (err) {
      const apiErr = err as ApiError
      setStatus('idle')
      setError(
        apiErr.status === 401
          ? 'The server is reachable, but that API key was rejected. Check API_KEY in the server .env file.'
          : apiErr.message,
      )
      await clearConnection()
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.xl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <View style={styles.logo}>
            <Ionicons name="chatbubbles" size={30} color={colors.accent} />
          </View>
          <Title>Connect your server</Title>
          <Muted>
            Your schedules run on a server so messages send even when your phone is asleep. Point
            the app at it once.
          </Muted>
        </View>

        <Card>
          <Field
            label="Server address"
            hint="Shown in the server log at startup, e.g. 192.168.1.5:4000"
          >
            <Input
              value={url}
              onChangeText={setUrl}
              placeholder="192.168.1.5:4000"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              inputMode="url"
              returnKeyType="next"
            />
          </Field>

          <Field label="API key" hint="The API_KEY value from your server's .env file">
            <Input
              value={apiKey}
              onChangeText={setApiKey}
              placeholder="your-secret-key"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              returnKeyType="go"
              onSubmitEditing={() => canSubmit && testAndSave()}
            />
          </Field>

          {error ? <Banner tone="danger" icon="alert-circle">{error}</Banner> : null}

          {status === 'ok' && meta ? (
            <Banner tone="accent" icon="checkmark-circle">
              {`Connected. Server time zone ${meta.serverTimezone}, sending via ${meta.defaultProvider}.`}
            </Banner>
          ) : null}

          <Button
            title={status === 'ok' ? 'Connected' : 'Connect'}
            icon={status === 'ok' ? 'checkmark' : 'link'}
            onPress={testAndSave}
            loading={status === 'testing'}
            disabled={!canSubmit}
          />
        </Card>

        <Card style={{ backgroundColor: 'transparent', borderColor: colors.border }}>
          <Heading>Don't have the server running?</Heading>
          <View style={{ gap: space.sm }}>
            <Step n={1} text="On your computer, open the project folder in a terminal." />
            <Step n={2} text="Run npm install, then npm run dev." />
            <Step n={3} text="The log prints an address like http://192.168.1.5:4000 — use that." />
            <Step n={4} text="Keep the phone and computer on the same Wi-Fi network." />
          </View>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

function Step({ n, text }: { n: number; text: string }) {
  return (
    <View style={styles.step}>
      <View style={styles.stepBadge}>
        <Text style={styles.stepNumber}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Body muted>{text}</Body>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: space.lg, gap: space.xl },
  hero: { gap: space.sm },
  logo: {
    width: 60,
    height: 60,
    borderRadius: radius.xl,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  step: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  stepBadge: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: { ...type.small, color: colors.textMuted, fontWeight: '700', fontSize: 11 },
})
