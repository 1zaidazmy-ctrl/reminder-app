import { Stack, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { useImportRecipients } from '../../src/api/hooks'
import { Screen } from '../../src/components/Screen'
import {
  Banner,
  Button,
  Card,
  Divider,
  Field,
  Heading,
  Input,
  Muted,
  Pill,
  Row,
} from '../../src/components/ui'
import { pluralize } from '../../src/lib/format'
import { colors, space, type } from '../../src/theme'

/**
 * Bulk contact import.
 *
 * Paste-based rather than address-book based: people already keep these lists
 * in a spreadsheet or a note, and pasting avoids asking for contacts
 * permission just to add a handful of numbers.
 */
export default function ImportContacts() {
  const router = useRouter()
  const importer = useImportRecipients()

  const [raw, setRaw] = useState('')
  const [country, setCountry] = useState('')

  const parsed = useMemo(() => parseLines(raw), [raw])

  function onImport() {
    if (parsed.valid.length === 0) {
      return Alert.alert('Nothing to import', 'Add at least one "Name, +number" line.')
    }

    importer.mutate(
      {
        defaultCountry: country.trim().toUpperCase() || undefined,
        recipients: parsed.valid,
      },
      {
        onSuccess: (data) => {
          const skippedNote =
            data.skipped.length > 0
              ? `\n\nSkipped ${data.skipped.length}:\n${data.skipped
                  .slice(0, 8)
                  .map((s) => `· ${s.name || s.phone} — ${s.reason}`)
                  .join('\n')}`
              : ''
          Alert.alert(
            'Import finished',
            `Added ${pluralize(data.added, 'contact')}.${skippedNote}`,
            [{ text: 'Done', onPress: () => router.back() }],
          )
        },
        onError: (err) => Alert.alert('Import failed', err.message),
      },
    )
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Import contacts' }} />

      <Card>
        <Heading>Paste your list</Heading>
        <Muted>One contact per line, as "Name, number". Commas or tabs both work.</Muted>

        <Field label="Contacts">
          <Input
            value={raw}
            onChangeText={setRaw}
            placeholder={'Priya Sharma, +91 98765 43210\nAarav Patel, +91 98765 43211'}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            style={{ minHeight: 160 }}
          />
        </Field>

        <Field
          label="Default country"
          hint="Two-letter code used for numbers with no country code, e.g. IN, US, GB"
        >
          <Input
            value={country}
            onChangeText={setCountry}
            placeholder="IN"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={2}
          />
        </Field>
      </Card>

      {raw.trim().length > 0 ? (
        <Card>
          <Row>
            <View style={{ flex: 1 }}>
              <Heading>Preview</Heading>
            </View>
            <Pill label={`${parsed.valid.length} ready`} tone={parsed.valid.length ? 'active' : 'paused'} />
          </Row>

          {parsed.invalid.length > 0 ? (
            <Banner tone="warn" icon="warning">
              {`${parsed.invalid.length} line(s) could not be read and will be ignored.`}
            </Banner>
          ) : null}

          {parsed.valid.slice(0, 20).map((entry, index) => (
            <View key={`${entry.phone}-${index}`}>
              {index > 0 ? <Divider /> : null}
              <Row style={{ paddingVertical: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Text style={type.body}>{entry.name}</Text>
                </View>
                <Text style={type.small}>{entry.phone}</Text>
              </Row>
            </View>
          ))}

          {parsed.valid.length > 20 ? (
            <Muted>{`…and ${parsed.valid.length - 20} more`}</Muted>
          ) : null}
        </Card>
      ) : null}

      <Button
        title={`Import ${pluralize(parsed.valid.length, 'contact')}`}
        icon="cloud-upload"
        loading={importer.isPending}
        disabled={parsed.valid.length === 0}
        onPress={onImport}
      />
    </Screen>
  )
}

/** Splits "Name, +9198…" lines; a line with only a number becomes its own name. */
function parseLines(raw: string): {
  valid: { name: string; phone: string }[]
  invalid: string[]
} {
  const valid: { name: string; phone: string }[] = []
  const invalid: string[] = []

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue

    const parts = trimmed.split(/[,\t;]/).map((p) => p.trim()).filter(Boolean)

    if (parts.length >= 2) {
      valid.push({ name: parts[0]!, phone: parts.slice(1).join(' ') })
      continue
    }
    if (parts.length === 1 && /\d{6,}/.test(parts[0]!)) {
      valid.push({ name: parts[0]!, phone: parts[0]! })
      continue
    }
    invalid.push(trimmed)
  }

  return { valid, invalid }
}
