import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import type {
  ProviderStatus,
  SendResult,
  SendTemplateInput,
  SendTextInput,
  WhatsAppProvider,
} from './types.js'

/**
 * Delivers nothing, logs everything, always succeeds.
 *
 * The default provider, deliberately: a fresh install can build schedules,
 * watch them fire, and read the exact rendered text in history before any real
 * WhatsApp credentials exist. Also the right provider for staging.
 */
export class DryRunProvider implements WhatsAppProvider {
  readonly id = 'dry' as const

  /** Kept in memory so the app can show what "would have" been sent. */
  readonly outbox: { to: string; body: string; at: number }[] = []

  async status(): Promise<ProviderStatus> {
    return {
      id: this.id,
      label: 'Dry run (nothing is sent)',
      configured: true,
      connected: true,
      requiresApprovedTemplates: false,
      detail: `Messages are logged only. ${this.outbox.length} captured this session.`,
    }
  }

  async sendText({ to, body }: SendTextInput): Promise<SendResult> {
    this.capture(to, body)
    return { messageId: newId('dry') }
  }

  async sendTemplate(input: SendTemplateInput): Promise<SendResult> {
    this.capture(input.to, input.preview)
    return { messageId: newId('dry') }
  }

  private capture(to: string, body: string) {
    this.outbox.push({ to, body, at: Date.now() })
    if (this.outbox.length > 500) this.outbox.shift()
    logger.info({ to, body }, '[dry-run] would send WhatsApp message')
  }
}
