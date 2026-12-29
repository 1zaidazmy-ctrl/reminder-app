import cors from '@fastify/cors'
import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify'
import { env } from './env.js'
import { HttpError } from './lib/http.js'
import { logger } from './lib/logger.js'
import { ProviderError } from './providers/types.js'
import { groupRoutes } from './routes/groups.js'
import { recipientRoutes } from './routes/recipients.js'
import { scheduleRoutes } from './routes/schedules.js'
import { systemRoutes } from './routes/system.js'
import { templateRoutes } from './routes/templates.js'

/** Endpoints reachable without the API key — enough to discover the server. */
const PUBLIC_PATHS = new Set(['/health', '/v1/meta'])

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    // Cast keeps the default FastifyInstance generics; pino's concrete Logger
    // type would otherwise leak into every route signature.
    loggerInstance: logger as unknown as FastifyBaseLogger,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: true,
  })

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })

  /* ------------------------------------------------------------------ auth */

  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'OPTIONS' || PUBLIC_PATHS.has(req.url.split('?')[0]!)) return

    const header = req.headers.authorization ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''

    if (!token || !timingSafeEqual(token, env.apiKey)) {
      reply.code(401)
      throw new HttpError(401, 'Invalid or missing API key')
    }
  })

  /* ---------------------------------------------------------------- errors */

  app.setErrorHandler((error: FastifyError, req, reply) => {
    if (error instanceof HttpError) {
      reply.code(error.statusCode)
      return reply.send({
        error: error.message,
        details: error.details ?? undefined,
        statusCode: error.statusCode,
      })
    }

    if (error instanceof ProviderError) {
      reply.code(502)
      return reply.send({
        error: error.message,
        code: error.code,
        retryable: error.retryable,
        statusCode: 502,
      })
    }

    if ((error as { validation?: unknown }).validation) {
      reply.code(400)
      return reply.send({ error: error.message, statusCode: 400 })
    }

    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500
    if (status >= 500) req.log.error({ err: error }, 'Unhandled error')

    reply.code(status)
    return reply.send({
      error: status >= 500 ? 'Internal server error' : error.message,
      statusCode: status,
    })
  })

  app.setNotFoundHandler((req, reply) => {
    reply.code(404).send({ error: `No route for ${req.method} ${req.url}`, statusCode: 404 })
  })

  /* ---------------------------------------------------------------- routes */

  await app.register(systemRoutes)
  await app.register(recipientRoutes)
  await app.register(groupRoutes)
  await app.register(templateRoutes)
  await app.register(scheduleRoutes)

  return app
}

/** Constant-time compare so the API key cannot be guessed byte by byte. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
