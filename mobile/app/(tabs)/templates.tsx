import { useRouter } from 'expo-router'
import { Text, View } from 'react-native'
import { useTemplates } from '../../src/api/hooks'
import { Screen } from '../../src/components/Screen'
import {
  Button,
  Card,
  ChipScroller,
  EmptyState,
  ErrorNote,
  IconButton,
  Loading,
  Muted,
  Pill,
  Row,
} from '../../src/components/ui'
import { colors, space, type } from '../../src/theme'

export default function TemplatesScreen() {
  const router = useRouter()
  const templates = useTemplates()
  const list = templates.data ?? []

  return (
    <Screen
      title="Templates"
      subtitle="The messages your schedules send"
      action={
        <IconButton
          icon="add"
          size={24}
          color={colors.accent}
          onPress={() => router.push('/template/new')}
        />
      }
      onRefresh={() => void templates.refetch()}
      refreshing={templates.isRefetching}
    >
      {templates.isLoading ? <Loading label="Loading templates" /> : null}

      {templates.isError ? (
        <ErrorNote
          message={(templates.error as Error).message}
          onRetry={() => void templates.refetch()}
        />
      ) : null}

      {templates.isSuccess && list.length === 0 ? (
        <EmptyState
          icon="document-text-outline"
          title="No templates yet"
          message="Write a message once, drop in variables like {{date}} and {{firstname}}, and reuse it across schedules."
          action={
            <Button title="Write a template" icon="add" onPress={() => router.push('/template/new')} />
          }
        />
      ) : null}

      <View style={{ gap: space.md }}>
        {list.map((template) => (
          <Card key={template.id} onPress={() => router.push(`/template/${template.id}`)}>
            <Row align="flex-start">
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={type.subheading} numberOfLines={1}>
                  {template.name}
                </Text>
                <Text style={type.small} numberOfLines={3}>
                  {template.body}
                </Text>
              </View>
            </Row>

            {template.tokens && template.tokens.length > 0 ? (
              <ChipScroller>
                {template.tokens.map((token) => (
                  <Pill key={token} label={`{{${token}}}`} />
                ))}
              </ChipScroller>
            ) : (
              <Muted>No variables — this message is the same every time</Muted>
            )}

            <Row gap={space.sm}>
              {template.cloudTemplateName ? (
                <Pill label="Cloud API ready" tone="active" icon="cloud-done" />
              ) : null}
              <Pill
                label={
                  template.scheduleCount === 1
                    ? 'Used by 1 schedule'
                    : `Used by ${template.scheduleCount ?? 0} schedules`
                }
              />
            </Row>
          </Card>
        ))}
      </View>
    </Screen>
  )
}
