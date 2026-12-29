import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query'
import { api } from './client'
import type {
  Group,
  PreviewResult,
  ProviderStatus,
  Recipient,
  Recurrence,
  Run,
  Schedule,
  Send,
  ServerMeta,
  Stats,
  Template,
  VariableDoc,
} from './types'

export const keys = {
  meta: ['meta'] as const,
  stats: ['stats'] as const,
  providers: ['providers'] as const,
  variables: ['variables'] as const,
  recipients: (q?: string) => ['recipients', q ?? ''] as const,
  recipient: (id: string) => ['recipient', id] as const,
  groups: ['groups'] as const,
  group: (id: string) => ['group', id] as const,
  templates: ['templates'] as const,
  template: (id: string) => ['template', id] as const,
  schedules: ['schedules'] as const,
  schedule: (id: string) => ['schedule', id] as const,
  history: (scheduleId?: string) => ['history', scheduleId ?? 'all'] as const,
}

/* ------------------------------------------------------------------ system */

export const useMeta = () =>
  useQuery({
    queryKey: keys.meta,
    queryFn: () => api.get<ServerMeta>('/v1/meta'),
    staleTime: 5 * 60_000,
  })

export const useStats = () =>
  useQuery({
    queryKey: keys.stats,
    queryFn: () => api.get<Stats>('/v1/stats'),
    refetchInterval: 30_000,
  })

export const useProviders = (pollWhilePairing = false) =>
  useQuery({
    queryKey: keys.providers,
    queryFn: () => api.get<{ providers: ProviderStatus[]; active: string }>('/v1/providers'),
    // While a QR is on screen it needs to refresh as the code rotates.
    refetchInterval: pollWhilePairing ? 3_000 : false,
  })

export const useVariables = () =>
  useQuery({
    queryKey: keys.variables,
    queryFn: () =>
      api.get<{
        variables: VariableDoc[]
        formats: { spec: string; example: string }[]
        examples: { token: string; meaning: string }[]
      }>('/v1/templates/variables'),
    staleTime: Number.POSITIVE_INFINITY,
  })

/* -------------------------------------------------------------- recipients */

export const useRecipients = (q?: string) =>
  useQuery({
    queryKey: keys.recipients(q),
    queryFn: () =>
      api.get<{ recipients: Recipient[] }>(
        `/v1/recipients${q ? `?q=${encodeURIComponent(q)}` : ''}`,
      ),
    select: (data) => data.recipients,
  })

export const useRecipient = (id: string) =>
  useQuery({
    queryKey: keys.recipient(id),
    queryFn: () =>
      api.get<{ recipient: Recipient; groupIds: string[]; recentSends: Send[] }>(
        `/v1/recipients/${id}`,
      ),
    enabled: Boolean(id),
  })

export const useSaveRecipient = () =>
  useInvalidating(
    (input: { id?: string; name: string; phone: string; defaultCountry?: string; notes?: string; vars?: Record<string, string> }) =>
      input.id
        ? api.patch<{ recipient: Recipient }>(`/v1/recipients/${input.id}`, input)
        : api.post<{ recipient: Recipient }>('/v1/recipients', input),
    ['recipients', 'stats', 'schedules'],
  )

export const useDeleteRecipient = () =>
  useInvalidating((id: string) => api.delete(`/v1/recipients/${id}`), [
    'recipients',
    'stats',
    'groups',
  ])

export const useImportRecipients = () =>
  useInvalidating(
    (input: { defaultCountry?: string; recipients: { name: string; phone: string }[] }) =>
      api.post<{ added: number; skipped: { name: string; phone: string; reason: string }[] }>(
        '/v1/recipients/import',
        input,
      ),
    ['recipients', 'stats'],
  )

/* ------------------------------------------------------------------ groups */

export const useGroups = () =>
  useQuery({
    queryKey: keys.groups,
    queryFn: () => api.get<{ groups: Group[] }>('/v1/groups'),
    select: (data) => data.groups,
  })

export const useGroup = (id: string) =>
  useQuery({
    queryKey: keys.group(id),
    queryFn: () => api.get<{ group: Group; members: Recipient[] }>(`/v1/groups/${id}`),
    enabled: Boolean(id),
  })

export const useSaveGroup = () =>
  useInvalidating(
    (input: { id?: string; name: string; description?: string; recipientIds: string[] }) =>
      input.id
        ? api.patch<{ group: Group }>(`/v1/groups/${input.id}`, input)
        : api.post<{ group: Group }>('/v1/groups', input),
    ['groups', 'group'],
  )

export const useDeleteGroup = () =>
  useInvalidating((id: string) => api.delete(`/v1/groups/${id}`), ['groups', 'schedules'])

/* --------------------------------------------------------------- templates */

export const useTemplates = () =>
  useQuery({
    queryKey: keys.templates,
    queryFn: () => api.get<{ templates: Template[] }>('/v1/templates'),
    select: (data) => data.templates,
  })

export const useTemplate = (id: string) =>
  useQuery({
    queryKey: keys.template(id),
    queryFn: () => api.get<{ template: Template }>(`/v1/templates/${id}`),
    select: (data) => data.template,
    enabled: Boolean(id),
  })

export const useSaveTemplate = () =>
  useInvalidating(
    (input: Partial<Template> & { name: string; body: string }) =>
      input.id
        ? api.patch<{ template: Template }>(`/v1/templates/${input.id}`, input)
        : api.post<{ template: Template }>('/v1/templates', input),
    ['templates', 'template', 'stats'],
  )

export const useDeleteTemplate = () =>
  useInvalidating((id: string) => api.delete(`/v1/templates/${id}`), ['templates', 'stats'])

/**
 * Live preview for the template editor.
 *
 * Rendering happens server-side so the editor shows exactly what the scheduler
 * will produce — there is no second implementation to drift out of sync.
 */
export const usePreview = () =>
  useMutation({
    mutationFn: (input: {
      body: string
      at?: number
      timezone?: string
      recipient?: { name: string; phone: string }
      vars?: Record<string, string>
      occurrence?: number
    }) => api.post<PreviewResult>('/v1/templates/preview', input),
  })

/* --------------------------------------------------------------- schedules */

export const useSchedules = () =>
  useQuery({
    queryKey: keys.schedules,
    queryFn: () => api.get<{ schedules: Schedule[] }>('/v1/schedules'),
    select: (data) => data.schedules,
    refetchInterval: 30_000,
  })

export const useSchedule = (id: string) =>
  useQuery({
    queryKey: keys.schedule(id),
    queryFn: () =>
      api.get<{ schedule: Schedule; recipients: Recipient[]; runs: Run[] }>(
        `/v1/schedules/${id}`,
      ),
    enabled: Boolean(id),
  })

export interface ScheduleInput {
  id?: string
  name: string
  templateId: string
  targets: { recipientIds: string[]; groupIds: string[] }
  timezone?: string
  recurrence: Recurrence
  startAt?: number
  endAt?: number | null
  maxRuns?: number | null
  provider?: string
  vars?: Record<string, string>
  catchUpPolicy?: 'skip' | 'fire'
  graceMinutes?: number
  throttleMs?: number | null
}

export const useSaveSchedule = () =>
  useInvalidating(
    (input: ScheduleInput) =>
      input.id
        ? api.patch<{ schedule: Schedule }>(`/v1/schedules/${input.id}`, input)
        : api.post<{ schedule: Schedule }>('/v1/schedules', input),
    ['schedules', 'schedule', 'stats'],
  )

export const useDeleteSchedule = () =>
  useInvalidating((id: string) => api.delete(`/v1/schedules/${id}`), ['schedules', 'stats'])

export const useScheduleAction = () =>
  useInvalidating(
    ({ id, action }: { id: string; action: 'pause' | 'resume' | 'run-now' }) =>
      api.post<{ schedule?: Schedule; queued?: number }>(`/v1/schedules/${id}/${action}`),
    ['schedules', 'schedule', 'stats', 'history'],
  )

/** Next fire times for a recurrence that has not been saved yet. */
export const useRecurrencePreview = () =>
  useMutation({
    mutationFn: (input: {
      recurrence: Recurrence
      timezone?: string
      startAt?: number
      endAt?: number | null
      count?: number
    }) =>
      api.post<{
        description: string
        timezone: string
        occurrences: { at: number; iso: string }[]
      }>('/v1/schedules/preview', input),
  })

/* ----------------------------------------------------------------- history */

export const useHistory = (scheduleId?: string) =>
  useQuery({
    queryKey: keys.history(scheduleId),
    queryFn: () =>
      api.get<{ history: Send[] }>(
        `/v1/history?limit=100${scheduleId ? `&scheduleId=${scheduleId}` : ''}`,
      ),
    select: (data) => data.history,
    refetchInterval: 30_000,
  })

/* --------------------------------------------------------------- providers */

export const useBridgeConnect = () =>
  useInvalidating(
    () => api.post<{ status: ProviderStatus }>('/v1/providers/bridge/connect'),
    ['providers'],
  )

export const useBridgeLogout = () =>
  useInvalidating(
    () => api.post<{ status: ProviderStatus }>('/v1/providers/bridge/logout'),
    ['providers'],
  )

export const useSendTest = () =>
  useMutation({
    mutationFn: ({ provider, to, body }: { provider: string; to: string; body?: string }) =>
      api.post<{ sent: boolean; messageId: string }>(`/v1/providers/${provider}/test`, {
        to,
        body,
      }),
  })

/* ------------------------------------------------------------------- utils */

/** A mutation that invalidates the given query-key prefixes when it settles. */
function useInvalidating<TInput, TResult>(
  mutationFn: (input: TInput) => Promise<TResult>,
  invalidate: string[],
  options?: Omit<UseMutationOptions<TResult, Error, TInput>, 'mutationFn'>,
) {
  const client = useQueryClient()
  return useMutation<TResult, Error, TInput>({
    mutationFn,
    ...options,
    onSettled: (...args) => {
      for (const prefix of invalidate) {
        void client.invalidateQueries({ queryKey: [prefix] })
      }
      options?.onSettled?.(...args)
    },
  })
}
