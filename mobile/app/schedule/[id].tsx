import { Ionicons } from '@expo/vector-icons'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import {
  useDeleteSchedule,
  useGroups,
  useRecipients,
  useRecurrencePreview,
  useSaveSchedule,
  useSchedule,
  useScheduleAction,
  useTemplates,
} from '../../src/api/hooks'
import type { ProviderId, Recurrence, Targets } from '../../src/api/types'
import { NextRuns, RecurrenceBuilder } from '../../src/components/RecurrenceBuilder'
import { Screen } from '../../src/components/Screen'
import { usePicker } from '../../src/components/datetime'
import {
  Banner,
  Body,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  Field,
  Heading,
  Input,
  Label,
  Loading,
  Muted,
  Pill,
  Row,
  Section,
} from '../../src/components/ui'
import { deviceTimezone, formatDate, formatDateTime, pluralize } from '../../src/lib/format'
import { colors, radius, space, type } from '../../src/theme'

export default function ScheduleEditor() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const isNew = id === 'new'

  const existing = useSchedule(isNew ? '' : id)
  const templates = useTemplates()
  const recipients = useRecipients()
  const groups = useGroups()

  const save = useSaveSchedule()
  const remove = useDeleteSchedule()
  const action = useScheduleAction()
  const previewRuns = useRecurrencePreview()
  const picker = usePicker()

  /* --------------------------------------------------------------- state */

  const [name, setName] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [targets, setTargets] = useState<Targets>({ recipientIds: [], groupIds: [] })
  const [recurrence, setRecurrence] = useState<Recurrence>({ type: 'daily', times: ['09:00'] })
  const [startAt, setStartAt] = useState(() => Date.now() + 60_000)
  const [endAt, setEndAt] = useState<number | null>(null)
  const [provider, setProvider] = useState<ProviderId>('dry')
  const [timezone] = useState(deviceTimezone())
  const [vars, setVars] = useState<Record<string, string>>({})
  const [catchUpPolicy, setCatchUpPolicy] = useState<'skip' | 'fire'>('skip')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const schedule = existing.data?.schedule

  useEffect(() => {
    if (isNew || loaded || !schedule) return
    setName(schedule.name)
    setTemplateId(schedule.templateId)
    setTargets(schedule.targets)
    setRecurrence(schedule.recurrence)
    setStartAt(schedule.startAt)
    setEndAt(schedule.endAt)
    setProvider(schedule.provider)
    setVars(schedule.vars ?? {})
    setCatchUpPolicy(schedule.catchUpPolicy)
    setLoaded(true)
  }, [schedule, isNew, loaded])

  // Pick a sensible default template as soon as the list arrives.
  useEffect(() => {
    if (!isNew || templateId || !templates.data?.length) return
    setTemplateId(templates.data[0]!.id)
  }, [isNew, templateId, templates.data])

  // Refresh the "next runs" list whenever the timing inputs change.
  useEffect(() => {
    const timer = setTimeout(() => {
      previewRuns.mutate({ recurrence, timezone, startAt, endAt, count: 5 })
    }, 250)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recurrence, startAt, endAt, timezone])

  const targetCount = useMemo(() => {
    const direct = targets.recipientIds.length
    const viaGroups = (groups.data ?? [])
      .filter((g) => targets.groupIds.includes(g.id))
      .reduce((sum, g) => sum + (g.memberCount ?? 0), 0)
    return direct + viaGroups
  }, [targets, groups.data])

  /* ------------------------------------------------------------- actions */

  function onSave() {
    if (!name.trim()) return Alert.alert('Name required', 'Give this schedule a name.')
    if (!templateId) return Alert.alert('Template required', 'Pick the message to send.')
    if (targets.recipientIds.length + targets.groupIds.length === 0) {
      return Alert.alert('No recipients', 'Pick at least one contact or group.')
    }

    save.mutate(
      {
        ...(isNew ? {} : { id }),
        name: name.trim(),
        templateId,
        targets,
        recurrence,
        timezone,
        startAt,
        endAt,
        provider,
        vars,
        catchUpPolicy,
      },
      {
        onSuccess: () => router.back(),
        onError: (err) => Alert.alert('Could not save', err.message),
      },
    )
  }

  function onDelete() {
    Alert.alert('Delete schedule?', 'Past message history is kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          remove.mutate(id, {
            onSuccess: () => router.back(),
            onError: (err) => Alert.alert('Could not delete', err.message),
          }),
      },
    ])
  }

  function toggle(list: 'recipientIds' | 'groupIds', value: string) {
    setTargets((current) => {
      const has = current[list].includes(value)
      return {
        ...current,
        [list]: has ? current[list].filter((v) => v !== value) : [...current[list], value],
      }
    })
  }

  if (!isNew && existing.isLoading) return <Loading label="Loading schedule" />

  if (templates.isSuccess && templates.data.length === 0) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'New schedule' }} />
        <EmptyState
          icon="document-text-outline"
          title="Write a template first"
          message="A schedule needs a message to send. Create one, then come back."
          action={<Button title="Create a template" icon="add" onPress={() => router.replace('/template/new')} />}
        />
      </Screen>
    )
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'New schedule' : 'Edit schedule' }} />
      {picker.element}

      {schedule?.status === 'error' && schedule.lastError ? (
        <Banner tone="danger" icon="alert-circle">{schedule.lastError}</Banner>
      ) : null}

      {/* ------------------------------------------------------- basics */}

      <Card>
        <Field label="Schedule name">
          <Input
            value={name}
            onChangeText={setName}
            placeholder="Morning class reminder"
            autoCapitalize="sentences"
          />
        </Field>

        <Field label="Message template">
          <View style={{ gap: space.sm }}>
            {(templates.data ?? []).map((template) => {
              const selected = template.id === templateId
              return (
                <Pressable
                  key={template.id}
                  style={({ pressed }) => [
                    styles.option,
                    selected && styles.optionSelected,
                    pressed && { opacity: 0.7 },
                  ]}
                  onPress={() => setTemplateId(template.id)}
                >
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={selected ? colors.accent : colors.textMuted}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={type.subheading}>{template.name}</Text>
                    <Text style={type.small} numberOfLines={2}>
                      {template.body}
                    </Text>
                  </View>
                </Pressable>
              )
            })}
          </View>
        </Field>
      </Card>

      {/* ---------------------------------------------------- recipients */}

      <Card>
        <Row>
          <Ionicons name="people" size={16} color={colors.accent} />
          <View style={{ flex: 1 }}>
            <Heading>Who gets it</Heading>
          </View>
          <Pill label={pluralize(targetCount, 'person', 'people')} />
        </Row>

        {(groups.data ?? []).length > 0 ? (
          <View style={{ gap: space.sm }}>
            <Label>Groups</Label>
            <Row gap={space.sm} wrap>
              {(groups.data ?? []).map((group) => (
                <Chip
                  key={group.id}
                  compact
                  label={`${group.name} · ${group.memberCount ?? 0}`}
                  selected={targets.groupIds.includes(group.id)}
                  onPress={() => toggle('groupIds', group.id)}
                />
              ))}
            </Row>
          </View>
        ) : null}

        <View style={{ gap: space.sm }}>
          <Label>Contacts</Label>
          {(recipients.data ?? []).length === 0 ? (
            <Muted>No contacts yet — add them on the Contacts tab.</Muted>
          ) : (
            <Row gap={space.sm} wrap>
              {(recipients.data ?? []).map((person) => (
                <Chip
                  key={person.id}
                  compact
                  label={person.name}
                  selected={targets.recipientIds.includes(person.id)}
                  onPress={() => toggle('recipientIds', person.id)}
                />
              ))}
            </Row>
          )}
        </View>
      </Card>

      {/* ------------------------------------------------------- timing */}

      <Card>
        <Row>
          <Ionicons name="repeat" size={16} color={colors.accent} />
          <Heading>When</Heading>
        </Row>

        <RecurrenceBuilder value={recurrence} onChange={setRecurrence} />

        <Divider />

        <Row gap={space.md}>
          <View style={{ flex: 1, gap: space.xs }}>
            <Label>Starts</Label>
            <Chip
              label={formatDateTime(startAt)}
              onPress={() =>
                picker.open({
                  mode: 'date',
                  value: new Date(startAt),
                  onPick: (date) => {
                    const merged = new Date(startAt)
                    merged.setFullYear(date.getFullYear(), date.getMonth(), date.getDate())
                    setStartAt(merged.getTime())
                  },
                })
              }
            />
          </View>
          <View style={{ flex: 1, gap: space.xs }}>
            <Label>Ends</Label>
            <Chip
              label={endAt ? formatDate(endAt) : 'Never'}
              onPress={() =>
                endAt
                  ? setEndAt(null)
                  : picker.open({
                      mode: 'date',
                      value: new Date(Date.now() + 30 * 86_400_000),
                      minimumDate: new Date(startAt),
                      onPick: (date) => {
                        date.setHours(23, 59, 59, 0)
                        setEndAt(date.getTime())
                      },
                    })
              }
            />
          </View>
        </Row>
        <Muted>{`All times are in ${timezone}. Daylight saving is handled for you.`}</Muted>
      </Card>

      {/* --------------------------------------------------- next runs */}

      <Card>
        <Row>
          <Ionicons name="calendar" size={16} color={colors.info} />
          <Heading>Next runs</Heading>
        </Row>
        <NextRuns
          loading={previewRuns.isPending}
          occurrences={(previewRuns.data?.occurrences ?? []).map((o) => o.at)}
          timezone={timezone}
          description={previewRuns.data?.description}
        />
        {previewRuns.isError ? (
          <Banner tone="danger" icon="alert-circle">
            {(previewRuns.error as Error).message}
          </Banner>
        ) : null}
      </Card>

      {/* --------------------------------------------------- how to send */}

      <Card>
        <Row>
          <Ionicons name="send" size={16} color={colors.accent} />
          <Heading>How to send</Heading>
        </Row>
        <Row gap={space.sm} wrap>
          {(
            [
              { id: 'dry', label: 'Dry run' },
              { id: 'bridge', label: 'Linked device' },
              { id: 'cloud', label: 'Cloud API' },
            ] as const
          ).map((option) => (
            <Chip
              key={option.id}
              label={option.label}
              selected={provider === option.id}
              onPress={() => setProvider(option.id)}
            />
          ))}
        </Row>
        {provider === 'dry' ? (
          <Banner tone="warn" icon="flask">
            Nothing is actually delivered. Messages are recorded in history so you can check the
            wording and timing before going live.
          </Banner>
        ) : null}
        <Muted>Set up and test senders on the Settings tab.</Muted>
      </Card>

      {/* ---------------------------------------------------- advanced */}

      <Card>
        <Row>
          <View style={{ flex: 1 }}>
            <Heading>Advanced</Heading>
            <Muted>Custom variables and missed-run behaviour</Muted>
          </View>
          <Button
            title={showAdvanced ? 'Hide' : 'Show'}
            variant="ghost"
            onPress={() => setShowAdvanced((v) => !v)}
          />
        </Row>

        {showAdvanced ? (
          <>
            <VarEditor vars={vars} onChange={setVars} />

            <Divider />

            <Field
              label="If the server was offline"
              hint="A run more than an hour late is either skipped or sent anyway."
            >
              <Row gap={space.sm}>
                <Chip
                  label="Skip it"
                  selected={catchUpPolicy === 'skip'}
                  onPress={() => setCatchUpPolicy('skip')}
                />
                <Chip
                  label="Send late"
                  selected={catchUpPolicy === 'fire'}
                  onPress={() => setCatchUpPolicy('fire')}
                />
              </Row>
            </Field>
          </>
        ) : null}
      </Card>

      {/* ------------------------------------------------------ actions */}

      <Button
        title={isNew ? 'Create schedule' : 'Save changes'}
        icon="checkmark"
        loading={save.isPending}
        onPress={onSave}
      />

      {!isNew && schedule ? (
        <>
          <Row gap={space.sm}>
            <Button
              title={schedule.status === 'paused' ? 'Resume' : 'Pause'}
              variant="secondary"
              icon={schedule.status === 'paused' ? 'play' : 'pause'}
              style={{ flex: 1 }}
              onPress={() =>
                action.mutate({
                  id,
                  action: schedule.status === 'paused' ? 'resume' : 'pause',
                })
              }
            />
            <Button
              title="Send now"
              variant="secondary"
              icon="send"
              style={{ flex: 1 }}
              onPress={() =>
                action.mutate(
                  { id, action: 'run-now' },
                  {
                    onSuccess: (data) =>
                      Alert.alert('Queued', `${pluralize(data.queued ?? 0, 'message')} on the way.`),
                    onError: (err) => Alert.alert('Could not send', err.message),
                  },
                )
              }
            />
          </Row>

          <RunHistory runs={existing.data?.runs ?? []} timezone={schedule.timezone} />

          <Button title="Delete schedule" variant="danger" icon="trash" onPress={onDelete} />
        </>
      ) : null}
    </Screen>
  )
}

/* ----------------------------------------------------------- sub-screens */

function RunHistory({
  runs,
  timezone,
}: {
  runs: { id: string; scheduledFor: number; status: string; sent: number; failed: number; total: number }[]
  timezone: string
}) {
  const router = useRouter()
  if (runs.length === 0) return null

  return (
    <Section title="Recent runs">
      <Card>
        {runs.slice(0, 8).map((run, index) => (
          <View key={run.id}>
            {index > 0 ? <Divider /> : null}
            <Pressable
              onPress={() => router.push(`/run/${run.id}`)}
              style={({ pressed }) => [pressed && { opacity: 0.7 }]}
            >
              <Row style={{ paddingVertical: space.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Body>{formatDateTime(run.scheduledFor, timezone)}</Body>
                  <Muted>
                    {run.status === 'skipped'
                      ? 'Skipped'
                      : `${run.sent} sent${run.failed > 0 ? `, ${run.failed} failed` : ''}`}
                  </Muted>
                </View>
                <Pill label={run.status} tone={run.status as 'done'} />
              </Row>
            </Pressable>
          </View>
        ))}
      </Card>
    </Section>
  )
}

/** Key/value editor for schedule-level {{custom.*}} variables. */
function VarEditor({
  vars,
  onChange,
}: {
  vars: Record<string, string>
  onChange: (next: Record<string, string>) => void
}) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const entries = Object.entries(vars)

  function add() {
    const trimmed = key.trim()
    if (!trimmed) return
    onChange({ ...vars, [trimmed]: value })
    setKey('')
    setValue('')
  }

  return (
    <View style={{ gap: space.sm }}>
      <Label>Custom variables</Label>
      <Muted>Use them in a template as {'{{custom.key}}'}.</Muted>

      {entries.map(([k, v]) => (
        <Row key={k} gap={space.sm}>
          <View style={{ flex: 1 }}>
            <Body>
              {'{{custom.'}
              {k}
              {'}}'} → {v || '(empty)'}
            </Body>
          </View>
          <Ionicons
            name="close-circle"
            size={18}
            color={colors.textMuted}
            onPress={() => {
              const next = { ...vars }
              delete next[k]
              onChange(next)
            }}
          />
        </Row>
      ))}

      <Row gap={space.sm}>
        <View style={{ flex: 1 }}>
          <Input value={key} onChangeText={setKey} placeholder="key" autoCapitalize="none" />
        </View>
        <View style={{ flex: 1 }}>
          <Input value={value} onChangeText={setValue} placeholder="value" />
        </View>
        <Button title="Add" variant="secondary" onPress={add} />
      </Row>
    </View>
  )
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  optionSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
})
