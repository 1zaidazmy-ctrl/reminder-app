import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { useGroups, useRecipients } from '../../src/api/hooks'
import { Screen } from '../../src/components/Screen'
import {
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorNote,
  IconButton,
  Input,
  Loading,
  Muted,
  Pill,
  Row,
  SegmentedControl,
  Section,
} from '../../src/components/ui'
import { pluralize } from '../../src/lib/format'
import { colors, radius, space, type } from '../../src/theme'

export default function ContactsScreen() {
  const router = useRouter()
  const [tab, setTab] = useState<'people' | 'groups'>('people')
  const [query, setQuery] = useState('')

  const recipients = useRecipients(query || undefined)
  const groups = useGroups()

  const people = recipients.data ?? []
  const groupList = groups.data ?? []

  return (
    <Screen
      title="Contacts"
      subtitle="Who your schedules can send to"
      action={
        <IconButton
          icon="add"
          size={24}
          color={colors.accent}
          onPress={() => router.push(tab === 'people' ? '/contact/new' : '/group/new')}
        />
      }
      onRefresh={() => {
        void recipients.refetch()
        void groups.refetch()
      }}
      refreshing={recipients.isRefetching}
    >
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: 'people', label: `People (${people.length})` },
          { value: 'groups', label: `Groups (${groupList.length})` },
        ]}
      />

      {tab === 'people' ? (
        <>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name or number"
            autoCapitalize="none"
            autoCorrect={false}
          />

          {recipients.isLoading ? <Loading /> : null}
          {recipients.isError ? (
            <ErrorNote
              message={(recipients.error as Error).message}
              onRetry={() => void recipients.refetch()}
            />
          ) : null}

          {recipients.isSuccess && people.length === 0 ? (
            <EmptyState
              icon="person-add-outline"
              title={query ? 'No matches' : 'No contacts yet'}
              message={
                query
                  ? 'Try a different name or number.'
                  : 'Add the people you send reminders to. Numbers need a country code.'
              }
              action={
                query ? undefined : (
                  <Button title="Add a contact" icon="add" onPress={() => router.push('/contact/new')} />
                )
              }
            />
          ) : null}

          {people.length > 0 ? (
            <Card style={{ padding: 0, gap: 0 }}>
              {people.map((person, index) => (
                <View key={person.id}>
                  {index > 0 ? <Divider /> : null}
                  <Row
                    style={{ padding: space.lg }}
                    gap={space.md}
                    // Whole row is the target; Card's Pressable is not used here
                    // because rows need individual destinations.
                  >
                    <View style={styles_avatar}>
                      <Text style={styles_avatarText}>{initials(person.name)}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.subheading}>{person.name}</Text>
                      <Muted>{person.phone}</Muted>
                    </View>
                    <IconButton
                      icon="chevron-forward"
                      onPress={() => router.push(`/contact/${person.id}`)}
                    />
                  </Row>
                </View>
              ))}
            </Card>
          ) : null}
        </>
      ) : (
        <>
          {groups.isLoading ? <Loading /> : null}

          {groups.isSuccess && groupList.length === 0 ? (
            <EmptyState
              icon="people-outline"
              title="No groups yet"
              message="Group contacts together so one schedule can reach a whole class or team."
              action={<Button title="Create a group" icon="add" onPress={() => router.push('/group/new')} />}
            />
          ) : null}

          <View style={{ gap: space.md }}>
            {groupList.map((group) => (
              <Card key={group.id} onPress={() => router.push(`/group/${group.id}`)}>
                <Row>
                  <Ionicons name="people" size={18} color={colors.accent} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={type.subheading}>{group.name}</Text>
                    {group.description ? <Muted numberOfLines={1}>{group.description}</Muted> : null}
                  </View>
                  <Pill label={pluralize(group.memberCount ?? 0, 'member')} />
                </Row>
              </Card>
            ))}
          </View>
        </>
      )}

      <Section title="Bulk">
        <Button
          title="Import several contacts"
          variant="secondary"
          icon="cloud-upload-outline"
          onPress={() => router.push('/contact/import')}
        />
      </Section>
    </Screen>
  )
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

const styles_avatar = {
  width: 40,
  height: 40,
  borderRadius: radius.pill,
  backgroundColor: colors.surfaceRaised,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
}

const styles_avatarText = {
  fontSize: 14,
  fontWeight: '700' as const,
  color: colors.textMuted,
}
