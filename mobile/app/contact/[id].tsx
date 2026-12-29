import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import {
  useDeleteRecipient,
  useRecipient,
  useSaveRecipient,
} from '../../src/api/hooks'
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
import { formatDateTime } from '../../src/lib/format'
import { colors, space } from '../../src/theme'

export default function ContactEditor() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const isNew = id === 'new'

  const existing = useRecipient(isNew ? '' : id)
  const save = useSaveRecipient()
  const remove = useDeleteRecipient()

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [vars, setVars] = useState<Record<string, string>>({})
  const [varKey, setVarKey] = useState('')
  const [varValue, setVarValue] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (isNew || loaded || !existing.data) return
    const person = existing.data.recipient
    setName(person.name)
    setPhone(person.phone)
    setNotes(person.notes ?? '')
    setVars(person.vars ?? {})
    setLoaded(true)
  }, [existing.data, isNew, loaded])

  function onSave() {
    if (!name.trim()) return Alert.alert('Name required', 'Who is this contact?')
    if (!phone.trim()) return Alert.alert('Number required', 'Add a WhatsApp number.')

    save.mutate(
      {
        ...(isNew ? {} : { id }),
        name: name.trim(),
        phone: phone.trim(),
        notes: notes.trim() || undefined,
        vars,
      },
      {
        onSuccess: () => router.back(),
        onError: (err) => Alert.alert('Could not save', err.message),
      },
    )
  }

  function onDelete() {
    Alert.alert('Delete contact?', 'They are removed from every schedule. History is kept.', [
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

  if (!isNew && existing.isLoading) return <Loading label="Loading contact" />

  const recent = existing.data?.recentSends ?? []

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'New contact' : name || 'Contact' }} />

      <Card>
        <Field label="Name">
          <Input
            value={name}
            onChangeText={setName}
            placeholder="Priya Sharma"
            autoCapitalize="words"
          />
        </Field>

        <Field
          label="WhatsApp number"
          hint="Include the country code. Stored in international format."
        >
          <Input
            value={phone}
            onChangeText={setPhone}
            placeholder="+91 98765 43210"
            keyboardType="phone-pad"
            autoCorrect={false}
          />
        </Field>

        <Field label="Notes" hint="Only for you — never sent">
          <Input value={notes} onChangeText={setNotes} placeholder="Optional" multiline />
        </Field>
      </Card>

      <Card>
        <Heading>Personal variables</Heading>
        <Muted>
          Values that differ per contact. A template using {'{{custom.slot}}'} picks up the value
          set here, overriding the schedule's own.
        </Muted>

        {Object.entries(vars).map(([key, value]) => (
          <Row key={key}>
            <View style={{ flex: 1 }}>
              <Body>
                {'{{custom.'}
                {key}
                {'}}'} → {value || '(empty)'}
              </Body>
            </View>
            <Button
              title="Remove"
              variant="ghost"
              onPress={() => {
                const next = { ...vars }
                delete next[key]
                setVars(next)
              }}
            />
          </Row>
        ))}

        <Row gap={space.sm}>
          <View style={{ flex: 1 }}>
            <Input value={varKey} onChangeText={setVarKey} placeholder="key" autoCapitalize="none" />
          </View>
          <View style={{ flex: 1 }}>
            <Input value={varValue} onChangeText={setVarValue} placeholder="value" />
          </View>
          <Button
            title="Add"
            variant="secondary"
            onPress={() => {
              if (!varKey.trim()) return
              setVars({ ...vars, [varKey.trim()]: varValue })
              setVarKey('')
              setVarValue('')
            }}
          />
        </Row>
      </Card>

      <Button
        title={isNew ? 'Add contact' : 'Save changes'}
        icon="checkmark"
        loading={save.isPending}
        onPress={onSave}
      />

      {recent.length > 0 ? (
        <Section title="Recent messages">
          <Card style={{ padding: 0, gap: 0 }}>
            {recent.slice(0, 10).map((send, index) => (
              <View key={send.id}>
                {index > 0 ? <Divider /> : null}
                <View style={{ padding: space.lg, gap: space.sm }}>
                  <Row>
                    <View style={{ flex: 1 }}>
                      <Muted>{formatDateTime(send.sentAt ?? send.scheduledFor)}</Muted>
                    </View>
                    <Pill label={send.status} tone={send.status} />
                  </Row>
                  <Body>{send.body}</Body>
                </View>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {!isNew ? (
        <Button title="Delete contact" variant="danger" icon="trash" onPress={onDelete} />
      ) : null}
    </Screen>
  )
}
