import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { env } from '../env.js'
import { logger } from '../lib/logger.js'
import { toWhatsAppJid } from '../lib/phone.js'
import {
  ProviderError,
  type ProviderStatus,
  type SendResult,
  type SendTextInput,
  type WhatsAppProvider,
} from './types.js'

/**
 * Personal-number bridge over the WhatsApp Web protocol (Baileys).
 *
 * This talks to WhatsApp the same way the desktop web client does: you scan a
 * QR code once and the server holds the linked-device session. It sends
 * free-form text to any number with no template approval, which is why it
 * exists — but it is NOT an official integration:
 *
 *   - It is against the WhatsApp Terms of Service.
 *   - Accounts that send at volume, or to people who have not opted in, get
 *     banned. The dispatcher throttles for this reason; do not remove it.
 *   - Protocol changes can break it without warning.
 *
 * Kept behind BRIDGE_ENABLED=true so it is never the accidental default.
 */

/**
 * Baileys is an optional dependency: the specifier is held in a variable so
 * TypeScript does not try to resolve it when the package is not installed.
 */
const BAILEYS_MODULE = '@whiskeysockets/baileys'

type Baileys = any
type ConnectionState = 'idle' | 'connecting' | 'qr' | 'open' | 'closed' | 'logged-out'

export class BridgeProvider implements WhatsAppProvider {
  readonly id = 'bridge' as const

  private sock: any = null
  private baileys: Baileys | null = null
  private state: ConnectionState = 'idle'
  private qrDataUrl: string | null = null
  private lastError: string | null = null
  private account: { name?: string; phone?: string } | undefined
  private connecting: Promise<void> | null = null
  private reconnectAttempts = 0
  private reconnectTimer: NodeJS.Timeout | null = null
  private stopped = false

  /**
   * Connection state changes from event handlers while `ensureOpen` awaits.
   * Reading through a getter keeps TypeScript from narrowing it across awaits.
   */
  private get currentState(): ConnectionState {
    return this.state
  }

  private get authDir() {
    return resolve(process.cwd(), env.bridge.authDir)
  }

  /* -------------------------------------------------------------- status */

  async status(): Promise<ProviderStatus> {
    return {
      id: this.id,
      label: 'Linked device (personal number)',
      configured: env.bridge.enabled,
      connected: this.state === 'open',
      qr: this.qrDataUrl,
      account: this.account,
      requiresApprovedTemplates: false,
      detail: !env.bridge.enabled
        ? 'Set BRIDGE_ENABLED=true and install @whiskeysockets/baileys to enable.'
        : this.describeState(),
    }
  }

  private describeState(): string {
    switch (this.state) {
      case 'idle':
        return 'Not started — open Settings and tap Link device.'
      case 'connecting':
        return 'Connecting to WhatsApp…'
      case 'qr':
        return 'Scan the QR code with WhatsApp → Linked devices.'
      case 'open':
        return 'Linked and ready.'
      case 'logged-out':
        return 'Device was unlinked. Link again to resume sending.'
      case 'closed':
        return this.lastError ? `Disconnected: ${this.lastError}` : 'Disconnected, retrying…'
    }
  }

  /* ------------------------------------------------------------- connect */

  async connect(): Promise<void> {
    if (!env.bridge.enabled) {
      throw new ProviderError('Bridge provider is disabled (set BRIDGE_ENABLED=true)')
    }
    if (this.state === 'open') return
    if (this.connecting) return this.connecting

    this.stopped = false
    this.connecting = this.openSocket().finally(() => {
      this.connecting = null
    })
    return this.connecting
  }

  private async loadBaileys(): Promise<Baileys> {
    if (this.baileys) return this.baileys
    try {
      this.baileys = (await import(BAILEYS_MODULE)) as Baileys
      return this.baileys
    } catch {
      throw new ProviderError(
        'Baileys is not installed. Run: npm install @whiskeysockets/baileys qrcode -w server',
      )
    }
  }

  private async openSocket(): Promise<void> {
    const baileys = await this.loadBaileys()
    const makeWASocket: any = baileys.default ?? baileys.makeWASocket
    const { useMultiFileAuthState, fetchLatestBaileysVersion, Browsers, DisconnectReason } = baileys

    const { state, saveCreds } = await useMultiFileAuthState(this.authDir)
    const { version } = await fetchLatestBaileysVersion()

    this.state = 'connecting'
    this.lastError = null

    const sock = makeWASocket({
      version,
      auth: state,
      printQRInTerminal: false,
      // Leave the phone's notification behaviour alone.
      markOnlineOnConnect: false,
      syncFullHistory: false,
      browser: Browsers.appropriate('Reminder Scheduler'),
      logger: logger.child({ module: 'baileys' }, { level: 'silent' }),
    })

    this.sock = sock
    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', async (update: any) => {
      const { connection, lastDisconnect, qr } = update

      if (qr) {
        this.state = 'qr'
        this.qrDataUrl = await this.renderQr(qr)
        logger.info('WhatsApp bridge is waiting for a QR scan')
      }

      if (connection === 'open') {
        this.state = 'open'
        this.qrDataUrl = null
        this.reconnectAttempts = 0
        const me = sock.user
        this.account = {
          name: me?.name ?? me?.verifiedName,
          phone: me?.id ? `+${String(me.id).split(':')[0]}` : undefined,
        }
        logger.info({ account: this.account }, 'WhatsApp bridge linked')
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode
        this.lastError = lastDisconnect?.error?.message ?? null

        if (statusCode === DisconnectReason.loggedOut) {
          this.state = 'logged-out'
          this.qrDataUrl = null
          this.account = undefined
          logger.warn('WhatsApp bridge was logged out; credentials cleared')
          await rm(this.authDir, { recursive: true, force: true }).catch(() => {})
          return
        }

        this.state = 'closed'
        if (!this.stopped) this.scheduleReconnect()
      }
    })
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return
    const delay = Math.min(60_000, 2 ** Math.min(this.reconnectAttempts, 5) * 1_000)
    this.reconnectAttempts += 1
    logger.info({ delay, attempt: this.reconnectAttempts }, 'Reconnecting WhatsApp bridge')

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.openSocket().catch((err) => {
        this.lastError = (err as Error).message
        this.scheduleReconnect()
      })
    }, delay)
    this.reconnectTimer.unref?.()
  }

  private async renderQr(text: string): Promise<string | null> {
    try {
      const qrcode = await import('qrcode')
      return await qrcode.toDataURL(text, { margin: 1, width: 320 })
    } catch {
      // qrcode is optional; fall back to the raw payload the app can encode.
      return `raw:${text}`
    }
  }

  /* ---------------------------------------------------------------- send */

  async sendText({ to, body }: SendTextInput): Promise<SendResult> {
    if (!env.bridge.enabled) {
      throw new ProviderError('Bridge provider is disabled (set BRIDGE_ENABLED=true)')
    }
    await this.ensureOpen()

    const jid = toWhatsAppJid(to)

    try {
      const [check] = await this.sock.onWhatsApp(jid)
      if (!check?.exists) {
        throw new ProviderError(`${to} is not registered on WhatsApp`, { retryable: false })
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err
      // A lookup failure is transient, not proof the number is bad.
      logger.warn({ err, to }, 'WhatsApp number lookup failed, sending anyway')
    }

    try {
      const sent = await this.sock.sendMessage(jid, { text: body })
      const messageId = sent?.key?.id
      if (!messageId) throw new ProviderError('WhatsApp did not acknowledge the message', { retryable: true })
      return { messageId }
    } catch (err) {
      if (err instanceof ProviderError) throw err
      throw new ProviderError(`Bridge send failed: ${(err as Error).message}`, { retryable: true })
    }
  }

  private async ensureOpen(timeoutMs = 30_000): Promise<void> {
    if (this.state === 'open') return
    if (this.state === 'logged-out') {
      throw new ProviderError('WhatsApp device is unlinked — scan the QR code again', {
        retryable: false,
      })
    }

    await this.connect()

    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (this.currentState === 'open') return
      if (this.currentState === 'logged-out') {
        throw new ProviderError('WhatsApp device is unlinked', { retryable: false })
      }
      await new Promise((r) => setTimeout(r, 500))
    }

    throw new ProviderError(
      this.currentState === 'qr'
        ? 'Waiting for the QR code to be scanned'
        : 'Timed out connecting to WhatsApp',
      { retryable: true },
    )
  }

  /* -------------------------------------------------------------- logout */

  async logout(): Promise<void> {
    this.stopped = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    try {
      await this.sock?.logout()
    } catch {
      /* already gone */
    }
    this.sock = null
    this.state = 'idle'
    this.qrDataUrl = null
    this.account = undefined
    await rm(this.authDir, { recursive: true, force: true }).catch(() => {})
  }
}
