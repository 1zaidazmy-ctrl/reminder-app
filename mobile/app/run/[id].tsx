import { Stack, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { StyleSheet, Text, View } from 'react-native'
import { api } from '../../src/api/client'
import type { Run, Send } from '../../src/api/types'
import { Screen } from '../../src/components/Screen'
import {
  Banner,
  Card,
  Divider,
  ErrorNote,
  Heading,
  Loading,
  Muted,
  Pill,
  Row,
} from '../../src/components/ui'
import { formatDateTime, pluralize } from '../../src/lib/format'
import { colors, radius, space, type } from '../../src/theme'

/**
 * One firing of a schedule, message by message.
 *
 * Useful precisely when something went wrong: it shows the rendered text and
 * the per-recipient error, rather than a single aggregate "failed".
 */
export default function RunDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()

  const run = useQuery({
    queryKey: ['run', id],
    queryFn: () =>
      api.get<{ run: Run; sends: Send[]; scheduleName: string; timezone: string }>(
        `/v1/runs/${id}`,
      ),
    enabled: Boolean(id),
    refetchInterval: (query) =>
      query.state.data?.sends.some((s) => s.status === 'queued') ? 5_000 : false,
  })

  if (run.isLoading) return <Loading label="Loading run" />

  if (run.isError) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Run' }} />
        <ErrorNote message={(run.error as Error).message} onRetry={() => void run.refetch()} />
      </Screen>
    )
  }

  const data = run.data!

  return (
    <Screen onRefresh={() => void run.refetch()} refreshing={run.isRefetching}>
      <Stack.Screen options={{ title: `Run #${data.run.occurrence}` }} />

      <Card>
        <Row>
          <View style={{ flex: 1, gap: 2 }}>
            <Heading>{formatDateTime(data.run.scheduledFor, data.timezone)}</Heading>
            <Muted>
              {`${data.scheduleName} · ${data.run.manual ? 'sent manually' : 'scheduled run'}`}
            </Muted>
          </View>
          <Pill label={data.run.status} tone={data.run.status} />
        </Row>

        <Divider />

        <Row gap={space.lg}>
          <Stat label="Total" value={data.run.total} />
          <Stat label="Sent" value={data.run.sent} tone={colors.accent} />
          <Stat
            label="Failed"
            value={data.run.failed}
            tone={data.run.failed > 0 ? colors.danger : colors.textMuted}
          />
        </Row>

        {data.run.error ? (
          <Banner tone="warn" icon="warning">
            {data.run.error}
          </Banner>
        ) : null}
      </Card>

      <View style={{ gap: space.sm }}>
        <Text style={type.label}>{pluralize(data.sends.length, 'message')}</Text>
        <Card style={{ padding: 0, gap: 0 }}>
          {data.sends.map((send, index) => (
            <View key={send.id}>
              {index > 0 ? <Divider /> : null}
              <View style={{ padding: space.lg, gap: space.sm }}>
                <Row>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={type.subheading}>{send.recipientName}</Text>
                    <Muted>{send.phone}</Muted>
                  </View>
                  <Pill label={send.status} tone={send.status} />
                </Row>

                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>{send.body}</Text>
                </View>

                {send.error ? (
                  <Banner tone="danger" icon="alert-circle">
                    {send.error}
                  </Banner>
                ) : null}
              </View>
            </View>
          ))}
        </Card>
      </View>
    </Screen>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={[styles.statValue, tone ? { color: tone } : null]}>{value}</Text>
      <Text style={type.label}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  statValue: { fontSize: 22, fontWeight: '700', color: colors.text },
  bubble: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    borderTopLeftRadius: radius.sm,
    padding: space.md,
  },
  bubbleText: { fontSize: 14, lineHeight: 20, color: colors.text },
})
