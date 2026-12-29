export type ProviderId = 'cloud' | 'bridge' | 'dry'

export const PROVIDER_IDS: ProviderId[] = ['cloud', 'bridge', 'dry']

export interface ProviderStatus {
  id: ProviderId
  label: string
  /** Credentials / settings are present. */
  configured: boolean
  /** Ready to actually deliver a message right now. */
  connected: boolean
  detail?: string
  /** Pairing QR as a data URL, only ever set by the bridge provider. */
  qr?: string | null
  account?: { name?: string; phone?: string }
  /** True for providers that need Meta-approved templates. */
  requiresApprovedTemplates: boolean
}

export interface SendTextInput {
  to: string
  body: string
}

export interface SendTemplateInput {
  to: string
  templateName: string
  language: string
  bodyParams: string[]
  headerParams?: string[]
  /** Rendered preview of the message, stored in history. */
  preview: string
}

export interface SendResult {
  messageId: string
}

/**
 * Distinguishes "try again in a minute" from "this will never work".
 * The dispatcher only burns retry attempts on retryable failures.
 */
export class ProviderError extends Error {
  readonly retryable: boolean
  readonly code: string | undefined

  constructor(message: string, opts: { retryable?: boolean; code?: string } = {}) {
    super(message)
    this.name = 'ProviderError'
    this.retryable = opts.retryable ?? false
    this.code = opts.code
  }
}

export interface WhatsAppProvider {
  readonly id: ProviderId
  status(): Promise<ProviderStatus>
  sendText(input: SendTextInput): Promise<SendResult>
  /** Only the Cloud API provider implements this. */
  sendTemplate?(input: SendTemplateInput): Promise<SendResult>
  connect?(): Promise<void>
  logout?(): Promise<void>
}
