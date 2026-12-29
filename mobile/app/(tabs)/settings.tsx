import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Image, StyleSheet, Text, View } from 'react-native'
import { clearConnection, getConnection } from '../../src/api/client'
import {
  useBridgeConnect,
  useBridgeLogout,
  useMeta,
  useProviders,
  useSendTest,
} from '../../src/api/hooks'
import type { ProviderStatus } from '../../src/api/types'
import { Screen } from '../../src/components/Screen'
import {
  Banner,
  Body,
  Button,
  Card,
  Divider,
  Field,
  Heading,
  Input,
  Loading,
  Muted,
  Pill,
  Row,
  Section,
} from '../../src/components/ui'
import { colors, radius, space, type } from '../../src/theme'

export default function SettingsScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const meta = useMeta()

  const [pairing, setPairing] = useState(false)
  const providers = useProviders(pairing)
  const connection = getConnection()

  const bridge = providers.data?.providers.find((p) => p.id === 'bridge')
  const cloud = providers.data?.providers.find((p) => p.id === 'cloud')

  // Stop polling for the QR once the device is linked.
  useEffect(() => {
    if (pairing && bridge?.connected) setPairing(false)
  }, [pairing, bridge?.connected])

  function disconnect() {
    Alert.alert('Disconnect from server?', 'Your schedules keep running on the server.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: async () => {
          await clearConnection()
          queryClient.clear()
          router.replace('/connect')
        },
      },
    ])
  }

  return (
    <Screen
      title="Settings"
      subtitle="Senders and server connection"
      onRefresh={() => void providers.refetch()}
      refreshing={providers.isRefetching}
    >
      {providers.isLoading ? <Loading label="Checking senders" /> : null}

      <Section title="How messages are sent">
        <View style={{ gap: space.md }}>
          {bridge ? <BridgeCard status={bridge} onPairingChange={setPairing} /> : null}
          {cloud ? <CloudCard status={cloud} /> : null}
        </View>
      </Section>

      <Section title="Test a sender">
        <TestSendCard providers={providers.data?.providers ?? []} />
      </Section>

      <Section title="Server">
        <Card>
          <Row>
            <Ionicons name="server" size={18} color={colors.accent} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.subheading}>{connection?.baseUrl ?? 'Not connected'}</Text>
              {meta.data ? (
                <Muted>{`v${meta.data.version} · ${meta.data.serverTimezone}`}</Muted>
              ) : null}
            </View>
            <Pill label={meta.isSuccess ? 'online' : 'offline'} tone={meta.isSuccess ? 'active' : 'error'} />
          </Row>
          <Divider />
          <Button
            title="View message history"
            variant="secondary"
            icon="receipt-outline"
            onPress={() => router.push('/history')}
          />
          <Button title="Disconnect" variant="danger" icon="log-out-outline" onPress={disconnect} />
        </Card>
      </Section>
    </Screen>
  )
}

/* ------------------------------------------------------------ bridge card */

function BridgeCard({
  status,
  onPairingChange,
}: {
  status: ProviderStatus
  onPairingChange: (value: boolean) => void
}) {
  const connect = useBridgeConnect()
  const logout = useBridgeLogout()

  const showQr = status.qr && status.qr.startsWith('data:')

  return (
    <Card>
      <Row align="flex-start">
        <Ionicons
          name="phone-portrait"
          size={18}
          color={status.connected ? colors.accent : colors.textMuted}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.subheading}>Linked device</Text>
          <Muted>Sends from your own WhatsApp number</Muted>
        </View>
        <Pill
          label={status.connected ? 'linked' : status.configured ? 'not linked' : 'off'}
          tone={status.connected ? 'active' : status.configured ? 'paused' : 'paused'}
        />
      </Row>

      {status.account?.phone ? (
        <Body>
          {status.account.phone}
          {status.account.name ? ` · ${status.account.name}` : ''}
        </Body>
      ) : null}

      {status.detail ? <Muted>{status.detail}</Muted> : null}

      {!status.configured ? (
        <Banner tone="info" icon="information-circle">
          Set BRIDGE_ENABLED=true in the server .env and install the bridge package to use this.
        </Banner>
      ) : null}

      {showQr ? (
        <View style={styles.qrWrap}>
          <Image source={{ uri: status.qr! }} style={styles.qr} resizeMode="contain" />
          <Muted>WhatsApp → Settings → Linked devices → Link a device</Muted>
        </View>
      ) : null}

      <Banner tone="warn" icon="warning">
        This uses the unofficial WhatsApp Web protocol. It works with a personal number and needs
        no template approval, but it breaks WhatsApp's terms — send only to people who expect your
        messages, or your number can be banned.
      </Banner>

      <Row gap={space.sm}>
        {status.connected ? (
          <Button
            title="Unlink"
            variant="secondary"
            icon="unlink"
            style={{ flex: 1 }}
            loading={logout.isPending}
            onPress={() => logout.mutate(undefined)}
          />
        ) : (
          <Button
            title="Link device"
            icon="qr-code"
            style={{ flex: 1 }}
            loading={connect.isPending}
            disabled={!status.configured}
            onPress={() => {
              onPairingChange(true)
              connect.mutate(undefined, {
                onError: (err) => {
                  onPairingChange(false)
                  Alert.alert('Could not start pairing', err.message)
                },
              })
            }}
          />
        )}
      </Row>
    </Card>
  )
}

/* ------------------------------------------------------------- cloud card */

function CloudCard({ status }: { status: ProviderStatus }) {
  return (
    <Card>
      <Row align="flex-start">
        <Ionicons name="cloud" size={18} color={status.connected ? colors.accent : colors.textMuted} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.subheading}>WhatsApp Cloud API</Text>
          <Muted>Official Meta integration</Muted>
        </View>
        <Pill
          label={status.connected ? 'ready' : status.configured ? 'error' : 'not set up'}
          tone={status.connected ? 'active' : status.configured ? 'error' : 'paused'}
        />
      </Row>

      {status.account?.phone ? (
        <Body>
          {status.account.phone}
          {status.account.name ? ` · ${status.account.name}` : ''}
        </Body>
      ) : null}

      {status.detail ? <Muted>{status.detail}</Muted> : null}

      {!status.configured ? (
        <Banner tone="info" icon="information-circle">
          Add WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN to the server .env. You will also need Meta to
          approve each message template before it can send.
        </Banner>
      ) : null}
    </Card>
  )
}

/* -------------------------------------------------------------- test send */

function TestSendCard({ providers }: { providers: ProviderStatus[] }) {
  const send = useSendTest()
  const [phone, setPhone] = useState('')
  const usable = providers.filter((p) => p.connected)

  return (
    <Card>
      <Muted>
        Sends one message right now, outside any schedule. The fastest way to confirm a sender
        really works.
      </Muted>

      <Field label="Send to" hint="Include the country code, e.g. +91 98765 43210">
        <Input
          value={phone}
          onChangeText={setPhone}
          placeholder="+919876543210"
          keyboardType="phone-pad"
          autoCorrect={false}
        />
      </Field>

      {usable.length === 0 ? (
        <Muted>No sender is ready yet. Set one up above.</Muted>
      ) : (
        <View style={{ gap: space.sm }}>
          {usable.map((provider) => (
            <Button
              key={provider.id}
              title={`Send test via ${provider.label}`}
              variant="secondary"
              icon="send"
              loading={send.isPending && send.variables?.provider === provider.id}
              disabled={phone.trim().length < 6}
              onPress={() =>
                send.mutate(
                  { provider: provider.id, to: phone.trim() },
                  {
                    onSuccess: () => Alert.alert('Sent', 'Check the recipient\'s WhatsApp.'),
                    onError: (err) => Alert.alert('Could not send', err.message),
                  },
                )
              }
            />
          ))}
        </View>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  qrWrap: { alignItems: 'center', gap: space.md, paddingVertical: space.md },
  qr: {
    width: 220,
    height: 220,
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
  },
})
