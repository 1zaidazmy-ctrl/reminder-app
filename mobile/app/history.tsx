import { useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useHistory } from '../src/api/hooks'
import type { Send } from '../src/api/types'
import { Screen } from '../src/components/Screen'
import {
  Banner,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorNote,
  Loading,
  Muted,
  Pill,
  Row,
} from '../src/components/ui'
import { formatDateTime } from '../src/lib/format'
import { colors, radius, space, type } from '../src/theme'

type Filter = 'all' | 'sent' | 'failed' | 'queued'

export default function HistoryScreen() {
  const { scheduleId } = useLocalSearchParams<{ scheduleId?: string }>()
  const history = useHistory(scheduleId)
  const [filter, setFilter] = useState<Filter>('all')

  const list = history.data ?? []
  const filtered = useMemo(
    () => (filter === 'all' ? list : list.filter((s) => s.status === filter)),
    [list, filter],
  )

  // Group by calendar day so scrolling back through time stays legible.
  const days = useMemo(() => groupByDay(filtered), [filtered])

  return (
    <Screen onRefresh={() => void history.refetch()} refreshing={history.isRefetching}>
      <Row gap={space.sm} wrap>
        {(['all', 'sent', 'failed', 'queued'] as Filter[]).map((value) => (
          <Chip
            key={value}
            compact
            label={value === 'all' ? `All (${list.length})` : value}
            selected={filter === value}
            onPress={() => setFilter(value)}
          />
        ))}
      </Row>

      {history.isLoading ? <Loading label="Loading history" /> : null}

      {history.isError ? (
        <ErrorNote message={(history.error as Error).message} onRetry={() => void history.refetch()} />
      ) : null}

      {history.isSuccess && filtered.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title={filter === 'all' ? 'Nothing sent yet' : `No ${filter} messages`}
          message={
            filter === 'all'
              ? 'Once a schedule fires, every message it sends is recorded here with its exact text.'
              : 'Try a different filter.'
          }
        />
      ) : null}

      {days.map(([day, sends]) => (
        <View key={day} style={{ gap: space.sm }}>
          <Text style={type.label}>{day}</Text>
          <Card style={{ padding: 0, gap: 0 }}>
            {sends.map((send, index) => (
              <View key={send.id}>
                {index > 0 ? <Divider /> : null}
                <SendRow send={send} />
              </View>
            ))}
          </Card>
        </View>
      ))}
    </Screen>
  )
}

function SendRow({ send }: { send: Send }) {
  const [open, setOpen] = useState(false)

  return (
    <View style={{ padding: space.lg, gap: space.sm }}>
      <Row align="flex-start">
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.subheading}>{send.recipientName}</Text>
          <Muted>
            {`${send.phone}  ·  ${formatDateTime(send.sentAt ?? send.scheduledFor)}`}
          </Muted>
        </View>
        <Pill label={send.status} tone={send.status} />
      </Row>

      <View style={styles.bubble} onTouchEnd={() => setOpen((v) => !v)}>
        <Text style={styles.bubbleText} numberOfLines={open ? undefined : 3}>
          {send.body}
        </Text>
      </View>

      {send.scheduleName ? <Muted>{`via ${send.scheduleName}`}</Muted> : null}

      {send.error ? (
        <Banner tone="danger" icon="alert-circle">
          {`${send.error}${send.attempts > 1 ? ` (after ${send.attempts} attempts)` : ''}`}
        </Banner>
      ) : null}
    </View>
  )
}

function groupByDay(sends: Send[]): [string, Send[]][] {
  const map = new Map<string, Send[]>()
  const formatter = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  for (const send of sends) {
    const key = formatter.format(new Date(send.sentAt ?? send.scheduledFor))
    const list = map.get(key) ?? []
    list.push(send)
    map.set(key, list)
  }
  return [...map.entries()]
}

const styles = StyleSheet.create({
  bubble: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    borderTopLeftRadius: radius.sm,
    padding: space.md,
  },
  bubbleText: { fontSize: 14, lineHeight: 20, color: colors.text },
})
