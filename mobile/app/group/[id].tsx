import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { useDeleteGroup, useGroup, useRecipients, useSaveGroup } from '../../src/api/hooks'
import { Screen } from '../../src/components/Screen'
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Field,
  Heading,
  Input,
  Loading,
  Muted,
  Pill,
  Row,
} from '../../src/components/ui'
import { pluralize } from '../../src/lib/format'
import { space } from '../../src/theme'

export default function GroupEditor() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const isNew = id === 'new'

  const existing = useGroup(isNew ? '' : id)
  const recipients = useRecipients()
  const save = useSaveGroup()
  const remove = useDeleteGroup()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [memberIds, setMemberIds] = useState<string[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (isNew || loaded || !existing.data) return
    setName(existing.data.group.name)
    setDescription(existing.data.group.description ?? '')
    setMemberIds(existing.data.members.map((m) => m.id))
    setLoaded(true)
  }, [existing.data, isNew, loaded])

  const people = recipients.data ?? []

  function toggle(recipientId: string) {
    setMemberIds((current) =>
      current.includes(recipientId)
        ? current.filter((v) => v !== recipientId)
        : [...current, recipientId],
    )
  }

  function onSave() {
    if (!name.trim()) return Alert.alert('Name required', 'Give this group a name.')

    save.mutate(
      {
        ...(isNew ? {} : { id }),
        name: name.trim(),
        description: description.trim() || undefined,
        recipientIds: memberIds,
      },
      {
        onSuccess: () => router.back(),
        onError: (err) => Alert.alert('Could not save', err.message),
      },
    )
  }

  if (!isNew && existing.isLoading) return <Loading label="Loading group" />

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'New group' : name || 'Group' }} />

      <Card>
        <Field label="Group name">
          <Input value={name} onChangeText={setName} placeholder="Batch A" autoCapitalize="words" />
        </Field>
        <Field label="Description">
          <Input value={description} onChangeText={setDescription} placeholder="Optional" />
        </Field>
      </Card>

      <Card>
        <Row>
          <View style={{ flex: 1 }}>
            <Heading>Members</Heading>
            <Muted>Tap to add or remove</Muted>
          </View>
          <Pill label={pluralize(memberIds.length, 'member')} />
        </Row>

        {people.length === 0 ? (
          <EmptyState
            icon="person-add-outline"
            title="No contacts yet"
            message="Add contacts first, then group them here."
            action={<Button title="Add a contact" icon="add" onPress={() => router.push('/contact/new')} />}
          />
        ) : (
          <Row gap={space.sm} wrap>
            {people.map((person) => (
              <Chip
                key={person.id}
                compact
                label={person.name}
                selected={memberIds.includes(person.id)}
                onPress={() => toggle(person.id)}
              />
            ))}
          </Row>
        )}

        {people.length > 3 ? (
          <Row gap={space.sm}>
            <Chip compact label="Select all" onPress={() => setMemberIds(people.map((p) => p.id))} />
            <Chip compact label="Clear" onPress={() => setMemberIds([])} />
          </Row>
        ) : null}
      </Card>

      <Button
        title={isNew ? 'Create group' : 'Save changes'}
        icon="checkmark"
        loading={save.isPending}
        onPress={onSave}
      />

      {!isNew ? (
        <Button
          title="Delete group"
          variant="danger"
          icon="trash"
          onPress={() =>
            Alert.alert('Delete group?', 'Contacts themselves are not deleted.', [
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
        />
      ) : null}
    </Screen>
  )
}
