import { networkInterfaces } from 'node:os'
import { buildApp } from './app.js'
import { env } from './env.js'
import { logger } from './lib/logger.js'
import { bridgeProvider } from './providers/index.js'
import { scheduler } from './scheduler/engine.js'

async function main() {
  const app = await buildApp()

  await app.listen({ host: env.host, port: env.port })
  scheduler.start()

  // Re-link a previously paired device without waiting for the first send.
  if (env.bridge.enabled) {
    bridgeProvider.connect().catch((err) => {
      logger.warn({ err: err.message }, 'WhatsApp bridge did not start')
    })
  }

  logger.info(
    { provider: env.defaultProvider, timezone: env.defaultTimezone },
    `Reminder server listening on http://${env.host}:${env.port}`,
  )
  for (const address of lanAddresses()) {
    logger.info(`Reachable from your phone at http://${address}:${env.port}`)
  }
  if (env.apiKey === 'dev-local-key-change-me') {
    logger.warn('Using the default API_KEY — set a real one before exposing this server')
  }

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down')
    scheduler.stop()
    await app.close()
    process.exit(0)
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

/** LAN IPs, so the phone knows what host to point at during development. */
function lanAddresses(): string[] {
  const out: string[] = []
  for (const addresses of Object.values(networkInterfaces())) {
    for (const addr of addresses ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) out.push(addr.address)
    }
  }
  return out
}

main().catch((err) => {
  logger.error({ err }, 'Server failed to start')
  process.exit(1)
})
