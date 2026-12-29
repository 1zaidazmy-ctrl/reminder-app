import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { useScheduleAction, useSchedules, useStats } from '../../src/api/hooks'
import type { Schedule } from '../../src/api/types'
import { Screen } from '../../src/components/Screen'
import {
  Body,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorNote,
  IconButton,
  Loading,
  Muted,
  Pill,
  Row,
  Section,
} from '../../src/components/ui'
import { formatDateTime, formatRelative, pluralize } from '../../src/lib/format'
import { colors, radius, space, type } from '../../src/theme'

export default function SchedulesScreen() {
  const router = useRouter()
  const schedules = useSchedules()
  const stats = useStats()

  const list = schedules.data ?? []
  const active = list.filter((s) => s.status === 'active')
  const inactive = list.filter((s) => s.status !== 'active')

  return (
    <Screen
      title="Schedules"
      subtitle={
        stats.data
          ? `${pluralize(stats.data.messages.sent24h, 'message')} sent in the last 24 hours`
          : undefined
      }
      action={
        <IconButton
          icon="add"
          size={24}
          color={colors.accent}
          onPress={() => router.push('/schedule/new')}
        />
      }
      onRefresh={() => {
        void schedules.refetch()
        void stats.refetch()
      }}
      refreshing={schedules.isRefetching}
    >
      {stats.data ? <StatStrip stats={stats.data} /> : null}

      {schedules.isLoading ? <Loading label="Loading schedules" /> : null}

      {schedules.isError ? (
        <ErrorNote
          message={(schedules.error as Error).message}
          onRetry={() => void schedules.refetch()}
        />
      ) : null}

      {schedules.isSuccess && list.length === 0 ? (
        <EmptyState
          icon="time-outline"
          title="No schedules yet"
          message="Create a message template, pick who gets it, and choose when it repeats."
          action={
            <Button
              title="Create your first schedule"
              icon="add"
              onPress={() => router.push('/schedule/new')}
            />
          }
        />
      ) : null}

      {active.length > 0 ? (
        <Section title="Active">
          <View style={{ gap: space.md }}>
            {active.map((schedule) => (
              <ScheduleCard key={schedule.id} schedule={schedule} />
            ))}
          </View>
        </Section>
      ) : null}

      {inactive.length > 0 ? (
        <Section title="Paused and finished">
          <View style={{ gap: space.md }}>
            {inactive.map((schedule) => (
              <ScheduleCard key={schedule.id} schedule={schedule} />
            ))}
          </View>
        </Section>
      ) : null}

      {list.length > 0 ? (
        <Button
          title="View message history"
          variant="secondary"
          icon="receipt-outline"
          onPress={() => router.push('/history')}
        />
      ) : null}
    </Screen>
  )
}

/* ------------------------------------------------------------------ cards */

function ScheduleCard({ schedule }: { schedule: Schedule }) {
  const router = useRouter()
  const action = useScheduleAction()

  const paused = schedule.status === 'paused'
  const broken = schedule.status === 'error'

  function runNow() {
    Alert.alert(
      'Send now?',
      `This sends "${schedule.name}" to ${pluralize(schedule.recipientCount, 'target')} immediately. The normal schedule is not affected.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send',
          style: 'destructive',
          onPress: () =>
            action.mutate(
              { id: schedule.id, action: 'run-now' },
              {
                onSuccess: (data) =>
                  Alert.alert('Queued', `${pluralize(data.queued ?? 0, 'message')} on the way.`),
                onError: (err) => Alert.alert('Could not send', err.message),
              },
            ),
        },
      ],
    )
  }

  return (
    <Card onPress={() => router.push(`/schedule/${schedule.id}`)}>
      <Row align="flex-start">
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={type.subheading} numberOfLines={1}>
            {schedule.name}
          </Text>
          <Muted numberOfLines={1}>{schedule.description}</Muted>
        </View>
        <Pill
          label={schedule.status}
          tone={schedule.status as 'active' | 'paused' | 'completed' | 'error'}
        />
      </Row>

      <Divider />

      <Row>
        <Ionicons
          name={broken ? 'alert-circle' : paused ? 'pause-circle' : 'arrow-forward-circle'}
          size={16}
          color={broken ? colors.danger : paused ? colors.textMuted : colors.accent}
        />
        <View style={{ flex: 1 }}>
          {broken ? (
            <Text style={[type.small, { color: colors.danger }]} numberOfLines={2}>
              {schedule.lastError ?? 'Something went wrong'}
            </Text>
          ) : paused ? (
            <Muted>Paused — nothing will send</Muted>
          ) : schedule.nextRunAt ? (
            <Text style={type.small}>
              <Text style={{ color: colors.text, fontWeight: '600' }}>
                {formatRelative(schedule.nextRunAt)}
              </Text>
              {`  ·  ${formatDateTime(schedule.nextRunAt, schedule.timezone)}`}
            </Text>
          ) : (
            <Muted>No more runs scheduled</Muted>
          )}
        </View>
      </Row>

      <Row wrap gap={space.sm}>
        <Pill label={pluralize(schedule.recipientCount, 'target')} icon="people" />
        <Pill label={`${schedule.runCount} sent`} icon="checkmark-done" />
        {schedule.provider === 'dry' ? <Pill label="Dry run" tone="warn" icon="flask" /> : null}
      </Row>

      <Row gap={space.sm}>
        <Button
          title={paused ? 'Resume' : 'Pause'}
          variant="secondary"
          icon={paused ? 'play' : 'pause'}
          style={{ flex: 1 }}
          loading={action.isPending}
          onPress={() => action.mutate({ id: schedule.id, action: paused ? 'resume' : 'pause' })}
        />
        <Button
          title="Send now"
          variant="secondary"
          icon="send"
          style={{ flex: 1 }}
          onPress={runNow}
        />
      </Row>
    </Card>
  )
}

/* ------------------------------------------------------------------ stats */

function StatStrip({ stats }: { stats: NonNullable<ReturnType<typeof useStats>['data']> }) {
  const items = [
    { label: 'Active', value: stats.schedules.active, tone: colors.accent },
    { label: 'Queued', value: stats.messages.queued, tone: colors.info },
    { label: 'Sent 7d', value: stats.messages.sent7d, tone: colors.text },
    { label: 'Failed 7d', value: stats.messages.failed7d, tone: stats.messages.failed7d > 0 ? colors.danger : colors.textMuted },
  ]

  return (
    <View style={styles.strip}>
      {items.map((item) => (
        <View key={item.label} style={styles.stat}>
          <Text style={[styles.statValue, { color: item.tone }]}>{item.value}</Text>
          <Text style={styles.statLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingVertical: space.md,
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 21, fontWeight: '700' },
  statLabel: { ...type.label, fontSize: 10 },
})
