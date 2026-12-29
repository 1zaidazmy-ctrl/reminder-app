import { Ionicons } from '@expo/vector-icons'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native'
import {
  useDeleteTemplate,
  usePreview,
  useSaveTemplate,
  useTemplate,
  useVariables,
} from '../../src/api/hooks'
import type { VariableDoc } from '../../src/api/types'
import { Screen } from '../../src/components/Screen'
import {
  Banner,
  Button,
  Card,
  Chip,
  ChipScroller,
  Divider,
  Field,
  Heading,
  Input,
  Label,
  Loading,
  Muted,
  Row,
  SegmentedControl,
} from '../../src/components/ui'
import { deviceTimezone } from '../../src/lib/format'
import { colors, font, radius, space, type } from '../../src/theme'

const GROUP_LABELS: Record<VariableDoc['group'], string> = {
  date: 'Date & time',
  recipient: 'Recipient',
  run: 'This run',
  custom: 'Custom',
}

/**
 * Template editor.
 *
 * The preview is rendered by the server, not re-implemented here, so what the
 * user sees while typing is byte-for-byte what the scheduler will send.
 */
export default function TemplateEditor() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const isNew = id === 'new'

  const existing = useTemplate(isNew ? '' : id)
  const variables = useVariables()
  const save = useSaveTemplate()
  const remove = useDeleteTemplate()
  const preview = usePreview()

  const [name, setName] = useState('')
  const [body, setBody] = useState('')
  const [cloudTemplateName, setCloudTemplateName] = useState('')
  const [cloudLanguage, setCloudLanguage] = useState('en_US')
  const [showCloud, setShowCloud] = useState(false)
  const [group, setGroup] = useState<VariableDoc['group']>('date')

  // Where an inserted variable lands in the body.
  const selection = useRef({ start: 0, end: 0 })
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (isNew || loaded || !existing.data) return
    setName(existing.data.name)
    setBody(existing.data.body)
    setCloudTemplateName(existing.data.cloudTemplateName ?? '')
    setCloudLanguage(existing.data.cloudLanguage)
    setShowCloud(Boolean(existing.data.cloudTemplateName))
    setLoaded(true)
  }, [existing.data, isNew, loaded])

  // Debounced live preview: one request per pause in typing, not per keystroke.
  useEffect(() => {
    if (!body.trim()) return
    const timer = setTimeout(() => {
      preview.mutate({ body, timezone: deviceTimezone(), occurrence: 3 })
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body])

  const catalog = variables.data?.variables ?? []
  const grouped = useMemo(() => catalog.filter((v) => v.group === group), [catalog, group])
  const result = preview.data

  function insert(token: string) {
    const snippet = `{{${token}}}`
    const { start, end } = selection.current
    const next = body.slice(0, start) + snippet + body.slice(end)
    setBody(next)
    selection.current = { start: start + snippet.length, end: start + snippet.length }
  }

  function onSave() {
    if (!name.trim()) return Alert.alert('Name required', 'Give this template a short name.')
    if (!body.trim()) return Alert.alert('Message required', 'Write the message body.')

    save.mutate(
      {
        ...(isNew ? {} : { id }),
        name: name.trim(),
        body,
        cloudTemplateName: cloudTemplateName.trim() || null,
        cloudLanguage,
      },
      {
        onSuccess: () => router.back(),
        onError: (err) => Alert.alert('Could not save', err.message),
      },
    )
  }

  function onDelete() {
    Alert.alert('Delete template?', 'This cannot be undone.', [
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

  if (!isNew && existing.isLoading) return <Loading label="Loading template" />

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <Stack.Screen options={{ title: isNew ? 'New template' : 'Edit template' }} />

      <Screen>
        <Card>
          <Field label="Template name">
            <Input
              value={name}
              onChangeText={setName}
              placeholder="Class reminder"
              autoCapitalize="sentences"
            />
          </Field>

          <Field label="Message">
            <Input
              value={body}
              onChangeText={setBody}
              onSelectionChange={(e) => {
                selection.current = e.nativeEvent.selection
              }}
              placeholder={'Hi {{firstname}}, your class is on {{day+1d}} at {{time}}.'}
              multiline
              autoCapitalize="sentences"
              style={styles.bodyInput}
            />
          </Field>

          <Row>
            <View style={{ flex: 1 }}>
              <Muted>
                {`${body.length} / 4096 characters`}
                {result ? `  ·  sends as ${result.characterCount}` : ''}
              </Muted>
            </View>
          </Row>
        </Card>

        {/* ------------------------------------------------ variable picker */}

        <Card>
          <Row>
            <Ionicons name="code-slash" size={16} color={colors.accent} />
            <Heading>Insert a variable</Heading>
          </Row>
          <Muted>
            Values are filled in when the message actually sends, not when you write it.
          </Muted>

          <SegmentedControl
            value={group}
            onChange={setGroup}
            options={(['date', 'recipient', 'run', 'custom'] as const).map((g) => ({
              value: g,
              label: GROUP_LABELS[g],
            }))}
          />

          <View style={styles.varGrid}>
            {grouped.map((variable) => (
              <VariableButton key={variable.token} variable={variable} onPress={insert} />
            ))}
          </View>

          {group === 'date' ? (
            <>
              <Divider />
              <Label>Shift the date</Label>
              <Muted>
                Add an offset to point at another day: tomorrow, next week, an hour from now.
              </Muted>
              <ChipScroller>
                {OFFSET_PRESETS.map((preset) => (
                  <Chip
                    key={preset.suffix}
                    compact
                    label={preset.label}
                    onPress={() => insert(`date${preset.suffix}`)}
                  />
                ))}
              </ChipScroller>
            </>
          ) : null}

          {group === 'custom' ? (
            <Banner tone="info" icon="information-circle">
              Custom variables are defined per schedule or per contact. Insert
              {' {{custom.yourKey}} '}
              here, then set the value where you use it.
            </Banner>
          ) : null}
        </Card>

        {/* ------------------------------------------------------- preview */}

        <Card>
          <Row>
            <Ionicons name="eye" size={16} color={colors.info} />
            <Heading>Preview</Heading>
          </Row>

          {!body.trim() ? (
            <Muted>Write a message above to see how it will look.</Muted>
          ) : preview.isPending && !result ? (
            <Loading />
          ) : result ? (
            <>
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{result.text}</Text>
              </View>
              <Muted>
                {`Rendered for a sample contact, sending now in ${result.timezone}.`}
              </Muted>

              {result.unknown.length > 0 ? (
                <Banner tone="warn" icon="alert-circle">
                  {`Unrecognised: ${result.unknown.map((t) => `{{${t}}}`).join(', ')}. These render as empty text unless you set them as custom variables.`}
                </Banner>
              ) : null}

              {result.issues.length > 0 ? (
                <Banner tone="danger" icon="warning">
                  {result.issues.join('\n')}
                </Banner>
              ) : null}
            </>
          ) : preview.isError ? (
            <Banner tone="danger" icon="alert-circle">
              {(preview.error as Error).message}
            </Banner>
          ) : null}
        </Card>

        {/* ------------------------------------------------- cloud api bits */}

        <Card>
          <Row>
            <View style={{ flex: 1 }}>
              <Heading>WhatsApp Cloud API</Heading>
              <Muted>Only needed if this template sends through the official Meta API.</Muted>
            </View>
            <Button
              title={showCloud ? 'Hide' : 'Set up'}
              variant="ghost"
              onPress={() => setShowCloud((v) => !v)}
            />
          </Row>

          {showCloud ? (
            <>
              <Banner tone="info" icon="information-circle">
                Meta must approve the wording before you can send it. Create the template in
                WhatsApp Manager, then enter its exact name here. The message above is used for
                previews and for the linked-device sender.
              </Banner>

              <Field label="Approved template name" hint="Exactly as it appears in WhatsApp Manager">
                <Input
                  value={cloudTemplateName}
                  onChangeText={setCloudTemplateName}
                  placeholder="class_reminder"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </Field>

              <Field label="Language code">
                <Input
                  value={cloudLanguage}
                  onChangeText={setCloudLanguage}
                  placeholder="en_US"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </Field>
            </>
          ) : null}
        </Card>

        <Button
          title={isNew ? 'Create template' : 'Save changes'}
          icon="checkmark"
          loading={save.isPending}
          onPress={onSave}
        />

        {!isNew ? (
          <Button title="Delete template" variant="danger" icon="trash" onPress={onDelete} />
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  )
}

/* ---------------------------------------------------------------- pieces */

const OFFSET_PRESETS = [
  { label: 'Tomorrow', suffix: '+1d' },
  { label: 'In 2 days', suffix: '+2d' },
  { label: 'Next week', suffix: '+1w' },
  { label: 'Yesterday', suffix: '-1d' },
  { label: 'Next month', suffix: '+1mo' },
]

function VariableButton({
  variable,
  onPress,
}: {
  variable: VariableDoc
  onPress: (token: string) => void
}) {
  return (
    <View style={styles.varItem}>
      <Chip label={`{{${variable.token}}}`} onPress={() => onPress(variable.token)} compact />
      <Text style={styles.varExample} numberOfLines={1}>
        {variable.example}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  bodyInput: { minHeight: 140, fontSize: 16, lineHeight: 23 },
  varGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  varItem: { gap: 3, alignItems: 'flex-start' },
  varExample: { ...type.small, fontSize: 11, color: colors.textFaint, paddingLeft: 4 },

  bubble: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.lg,
    borderTopLeftRadius: radius.sm,
    padding: space.md,
    borderWidth: 1,
    borderColor: 'rgba(37, 211, 102, 0.25)',
  },
  bubbleText: { fontSize: 15, lineHeight: 22, color: colors.text },
})
