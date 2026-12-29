import { Ionicons } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'
import type { Recurrence, RecurrenceType } from '../api/types'
import { formatTimeOfDay, fromTimeOfDay, ordinalDay, toTimeOfDay, weekdayLabel } from '../lib/format'
import { colors, radius, space, type } from '../theme'
import { usePicker } from './datetime'
import { Banner, Chip, Field, Heading, Input, Label, Muted, Row, SegmentedControl } from './ui'

const TYPE_OPTIONS: { value: RecurrenceType; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

const MORE_OPTIONS: { value: RecurrenceType; label: string }[] = [
  { value: 'interval', label: 'Every N' },
  { value: 'once', label: 'Once' },
  { value: 'cron', label: 'Cron' },
]

/** Guards against an empty `times` array, which can never fire. */
function withTimes(rec: Recurrence, times: string[]): Recurrence {
  return { ...rec, times: times.length > 0 ? times : ['09:00'] } as Recurrence
}

export function RecurrenceBuilder({
  value,
  onChange,
}: {
  value: Recurrence
  onChange: (next: Recurrence) => void
}) {
  const picker = usePicker()

  function setType(next: RecurrenceType) {
    if (next === value.type) return
    // Carry the times across so switching daily -> weekly keeps the schedule.
    const times = 'times' in value ? value.times : ['09:00']

    switch (next) {
      case 'once':
        return onChange({ type: 'once' })
      case 'daily':
        return onChange({ type: 'daily', times })
      case 'weekly':
        return onChange({ type: 'weekly', times, weekdays: [1, 2, 3, 4, 5] })
      case 'monthly':
        return onChange({ type: 'monthly', times, daysOfMonth: [1] })
      case 'interval':
        return onChange({ type: 'interval', every: 6, unit: 'hours' })
      case 'cron':
        return onChange({ type: 'cron', expression: '0 9 * * 1-5' })
    }
  }

  const times = 'times' in value ? value.times : []

  function addTime() {
    picker.open({
      mode: 'time',
      value: fromTimeOfDay('09:00'),
      onPick: (date) => {
        const next = toTimeOfDay(date)
        if (times.includes(next)) return
        onChange(withTimes(value, [...times, next].sort()))
      },
    })
  }

  function editTime(current: string) {
    picker.open({
      mode: 'time',
      value: fromTimeOfDay(current),
      onPick: (date) => {
        const next = toTimeOfDay(date)
        const updated = times.filter((t) => t !== current)
        if (!updated.includes(next)) updated.push(next)
        onChange(withTimes(value, updated.sort()))
      },
    })
  }

  function removeTime(current: string) {
    if (times.length <= 1) return
    onChange(withTimes(value, times.filter((t) => t !== current)))
  }

  function toggleWeekday(day: number) {
    if (value.type !== 'weekly') return
    const has = value.weekdays.includes(day)
    const next = has ? value.weekdays.filter((d) => d !== day) : [...value.weekdays, day]
    if (next.length === 0) return
    onChange({ ...value, weekdays: next.sort() })
  }

  function toggleDayOfMonth(day: number) {
    if (value.type !== 'monthly') return
    const has = value.daysOfMonth.includes(day)
    const next = has ? value.daysOfMonth.filter((d) => d !== day) : [...value.daysOfMonth, day]
    if (next.length === 0) return
    onChange({ ...value, daysOfMonth: next.sort((a, b) => a - b) })
  }

  return (
    <View style={{ gap: space.lg }}>
      {picker.element}

      <View style={{ gap: space.sm }}>
        <Label>Repeats</Label>
        <SegmentedControl
          value={TYPE_OPTIONS.some((o) => o.value === value.type) ? value.type : 'daily'}
          onChange={setType}
          options={TYPE_OPTIONS}
        />
        <Row gap={space.sm}>
          {MORE_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              compact
              label={option.label}
              selected={value.type === option.value}
              onPress={() => setType(option.value)}
            />
          ))}
        </Row>
      </View>

      {/* ------------------------------------------------------- weekdays */}

      {value.type === 'weekly' ? (
        <View style={{ gap: space.sm }}>
          <Label>On these days</Label>
          <Row gap={6} wrap>
            {[1, 2, 3, 4, 5, 6, 7].map((day) => (
              <Chip
                key={day}
                compact
                label={weekdayLabel(day)}
                selected={value.weekdays.includes(day)}
                onPress={() => toggleWeekday(day)}
              />
            ))}
          </Row>
          <Row gap={space.sm}>
            <Chip
              compact
              label="Weekdays"
              onPress={() => onChange({ ...value, weekdays: [1, 2, 3, 4, 5] })}
            />
            <Chip
              compact
              label="Weekend"
              onPress={() => onChange({ ...value, weekdays: [6, 7] })}
            />
            <Chip
              compact
              label="Every day"
              onPress={() => onChange({ ...value, weekdays: [1, 2, 3, 4, 5, 6, 7] })}
            />
          </Row>
        </View>
      ) : null}

      {/* --------------------------------------------------- days of month */}

      {value.type === 'monthly' ? (
        <View style={{ gap: space.sm }}>
          <Label>On these dates</Label>
          <Row gap={6} wrap>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
              <Chip
                key={day}
                compact
                label={String(day)}
                selected={value.daysOfMonth.includes(day)}
                onPress={() => toggleDayOfMonth(day)}
              />
            ))}
            <Chip
              compact
              label="Last day"
              selected={value.daysOfMonth.includes(-1)}
              onPress={() => toggleDayOfMonth(-1)}
            />
          </Row>
          {value.daysOfMonth.some((d) => d > 28 && d !== -1) ? (
            <Banner tone="info" icon="information-circle">
              Months that are too short fall back to their last day, so a 31st schedule still
              sends in February.
            </Banner>
          ) : null}
        </View>
      ) : null}

      {/* ---------------------------------------------------------- times */}

      {'times' in value ? (
        <View style={{ gap: space.sm }}>
          <Row>
            <View style={{ flex: 1 }}>
              <Label>At</Label>
            </View>
            <Chip compact label="+ Add time" onPress={addTime} />
          </Row>
          <Row gap={space.sm} wrap>
            {times.map((time) => (
              <View key={time} style={styles.timeChip}>
                <Text style={styles.timeText} onPress={() => editTime(time)}>
                  {formatTimeOfDay(time)}
                </Text>
                {times.length > 1 ? (
                  <Ionicons
                    name="close"
                    size={14}
                    color={colors.textMuted}
                    onPress={() => removeTime(time)}
                  />
                ) : null}
              </View>
            ))}
          </Row>
          {times.length > 1 ? (
            <Muted>{`Sends ${times.length} times on each matching day.`}</Muted>
          ) : null}
        </View>
      ) : null}

      {/* ------------------------------------------------------- interval */}

      {value.type === 'interval' ? (
        <View style={{ gap: space.sm }}>
          <Label>Every</Label>
          <Row gap={space.sm}>
            <View style={{ width: 90 }}>
              <Input
                value={String(value.every)}
                onChangeText={(text) => {
                  const n = Number.parseInt(text.replace(/\D/g, ''), 10)
                  onChange({ ...value, every: Number.isFinite(n) && n > 0 ? n : 1 })
                }}
                keyboardType="number-pad"
                inputMode="numeric"
              />
            </View>
            <Row gap={space.sm}>
              {(['minutes', 'hours', 'days'] as const).map((unit) => (
                <Chip
                  key={unit}
                  compact
                  label={unit}
                  selected={value.unit === unit}
                  onPress={() => onChange({ ...value, unit })}
                />
              ))}
            </Row>
          </Row>
          {value.unit === 'minutes' && value.every < 5 ? (
            <Banner tone="warn" icon="warning">
              Intervals under 5 minutes are rejected — WhatsApp flags numbers that send that
              fast.
            </Banner>
          ) : null}
        </View>
      ) : null}

      {/* ----------------------------------------------------------- cron */}

      {value.type === 'cron' ? (
        <Field
          label="Cron expression"
          hint="minute hour day-of-month month day-of-week — e.g. 0 9 * * 1-5 is 9am on weekdays"
        >
          <Input
            value={value.expression}
            onChangeText={(expression) => onChange({ type: 'cron', expression })}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.cronInput}
          />
        </Field>
      ) : null}

      {/* ----------------------------------------------------------- once */}

      {value.type === 'once' ? (
        <Banner tone="info" icon="information-circle">
          This sends a single time, at the start date and time set below.
        </Banner>
      ) : null}

      {/* -------------------------------------------------- every-N repeat */}

      {value.type === 'daily' || value.type === 'weekly' || value.type === 'monthly' ? (
        <View style={{ gap: space.sm }}>
          <Label>Frequency</Label>
          <Row gap={space.sm} wrap>
            {[1, 2, 3, 4].map((n) => (
              <Chip
                key={n}
                compact
                label={
                  n === 1
                    ? `Every ${UNIT_NOUN[value.type]}`
                    : `Every ${n} ${UNIT_NOUN[value.type]}s`
                }
                selected={(value.interval ?? 1) === n}
                onPress={() => onChange({ ...value, interval: n } as Recurrence)}
              />
            ))}
          </Row>
        </View>
      ) : null}
    </View>
  )
}

const UNIT_NOUN: Record<'daily' | 'weekly' | 'monthly', string> = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
}

/** Shows the concrete instants a recurrence will fire — the trust builder. */
export function NextRuns({
  occurrences,
  timezone,
  description,
  loading,
}: {
  occurrences: number[]
  timezone?: string
  description?: string
  loading?: boolean
}) {
  if (loading) return <Muted>Working out the next runs…</Muted>

  if (occurrences.length === 0) {
    return (
      <Banner tone="warn" icon="warning">
        This never fires. Check the times, days and end date.
      </Banner>
    )
  }

  return (
    <View style={{ gap: space.sm }}>
      {description ? <Muted>{description}</Muted> : null}
      {occurrences.map((at, index) => (
        <Row key={at} gap={space.md}>
          <View style={[styles.dot, index === 0 && styles.dotFirst]} />
          <View style={{ flex: 1 }}>
            <Text style={[type.body, index === 0 && { fontWeight: '600' }]}>
              {new Intl.DateTimeFormat(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
                ...(timezone ? { timeZone: timezone } : {}),
              }).format(new Date(at))}
            </Text>
          </View>
          {index === 0 ? <Text style={styles.nextTag}>next</Text> : null}
        </Row>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  timeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  timeText: { fontSize: 14, fontWeight: '700', color: colors.accent },
  cronInput: { fontFamily: undefined, letterSpacing: 1 },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.border,
    marginLeft: 3,
  },
  dotFirst: { backgroundColor: colors.accent },
  nextTag: {
    ...type.label,
    fontSize: 10,
    color: colors.accent,
  },
})
