import { env } from '../env.js'
import { logger } from '../lib/logger.js'
import { toCloudApiNumber } from '../lib/phone.js'
import {
  ProviderError,
  type ProviderStatus,
  type SendResult,
  type SendTemplateInput,
  type SendTextInput,
  type WhatsAppProvider,
} from './types.js'

/**
 * Official WhatsApp Business Cloud API (Meta Graph API).
 *
 * Business-initiated messages outside the 24-hour customer service window must
 * use a template Meta has approved. That is exactly the recurring-reminder
 * case, so `sendTemplate` is the primary path here and `sendText` only works
 * for a contact who messaged you in the last 24 hours.
 */

/** Meta error codes worth retrying rather than failing outright. */
const RETRYABLE_CODES = new Set([1, 2, 4, 368, 130429, 131000, 131016, 131048, 131056])

interface GraphError {
  message: string
  type?: string
  code?: number
  error_subcode?: number
  error_data?: { details?: string }
}

export class CloudProvider implements WhatsAppProvider {
  readonly id = 'cloud' as const

  private get base() {
    return `https://graph.facebook.com/${env.cloud.apiVersion}`
  }

  private get configured() {
    return Boolean(env.cloud.phoneNumberId && env.cloud.accessToken)
  }

  async status(): Promise<ProviderStatus> {
    const base: ProviderStatus = {
      id: this.id,
      label: 'WhatsApp Cloud API',
      configured: this.configured,
      connected: false,
      requiresApprovedTemplates: true,
    }

    if (!this.configured) {
      return { ...base, detail: 'Set WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN to enable.' }
    }

    try {
      const res = await this.graph(
        `/${env.cloud.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
        { method: 'GET' },
      )
      return {
        ...base,
        connected: true,
        account: { name: res.verified_name, phone: res.display_phone_number },
        detail: res.quality_rating ? `Quality rating: ${res.quality_rating}` : undefined,
      }
    } catch (err) {
      return { ...base, detail: (err as Error).message }
    }
  }

  async sendText({ to, body }: SendTextInput): Promise<SendResult> {
    const res = await this.graph(`/${env.cloud.phoneNumberId}/messages`, {
      method: 'POST',
      body: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toCloudApiNumber(to),
        type: 'text',
        text: { preview_url: false, body },
      },
    })
    return { messageId: res?.messages?.[0]?.id ?? 'unknown' }
  }

  async sendTemplate(input: SendTemplateInput): Promise<SendResult> {
    const components: unknown[] = []

    if (input.headerParams?.length) {
      components.push({
        type: 'header',
        parameters: input.headerParams.map((text) => ({ type: 'text', text })),
      })
    }
    if (input.bodyParams.length) {
      components.push({
        type: 'body',
        parameters: input.bodyParams.map((text) => ({ type: 'text', text })),
      })
    }

    const res = await this.graph(`/${env.cloud.phoneNumberId}/messages`, {
      method: 'POST',
      body: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toCloudApiNumber(input.to),
        type: 'template',
        template: {
          name: input.templateName,
          language: { code: input.language },
          ...(components.length ? { components } : {}),
        },
      },
    })
    return { messageId: res?.messages?.[0]?.id ?? 'unknown' }
  }

  /** Approved templates on the WABA — used to populate the template picker. */
  async listApprovedTemplates(): Promise<
    { name: string; language: string; status: string; category: string; bodyText: string; placeholders: number }[]
  > {
    if (!env.cloud.businessAccountId) {
      throw new ProviderError('Set WA_BUSINESS_ACCOUNT_ID to list approved templates')
    }
    const res = await this.graph(
      `/${env.cloud.businessAccountId}/message_templates?limit=200&fields=name,status,category,language,components`,
      { method: 'GET' },
    )
    return (res?.data ?? []).map((t: any) => {
      const bodyComponent = (t.components ?? []).find((c: any) => c.type === 'BODY')
      const bodyText: string = bodyComponent?.text ?? ''
      return {
        name: t.name,
        language: t.language,
        status: t.status,
        category: t.category,
        bodyText,
        placeholders: new Set(bodyText.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size,
      }
    })
  }

  /* --------------------------------------------------------------- graph */

  private async graph(path: string, init: { method: string; body?: unknown }): Promise<any> {
    if (!this.configured) {
      throw new ProviderError('Cloud API is not configured (WA_PHONE_NUMBER_ID / WA_ACCESS_TOKEN)')
    }

    const url = `${this.base}${path}`
    let res: Response
    try {
      res = await fetch(url, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${env.cloud.accessToken}`,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(init.body ? { body: JSON.stringify(init.body) } : {}),
        signal: AbortSignal.timeout(20_000),
      })
    } catch (err) {
      // Network-level failure: always worth another attempt.
      throw new ProviderError(`Network error reaching Meta: ${(err as Error).message}`, {
        retryable: true,
        code: 'network',
      })
    }

    const text = await res.text()
    let json: any = {}
    try {
      json = text ? JSON.parse(text) : {}
    } catch {
      /* non-JSON body, handled below */
    }

    if (!res.ok) {
      const gerr: GraphError = json?.error ?? { message: text || res.statusText }
      const retryable = res.status >= 500 || res.status === 429 || RETRYABLE_CODES.has(gerr.code ?? -1)
      const detail = gerr.error_data?.details ? ` — ${gerr.error_data.details}` : ''
      logger.warn({ status: res.status, code: gerr.code, url }, 'Cloud API error')
      throw new ProviderError(`Meta ${res.status} (${gerr.code ?? '?'}): ${gerr.message}${detail}`, {
        retryable,
        code: String(gerr.code ?? res.status),
      })
    }

    return json
  }
}
