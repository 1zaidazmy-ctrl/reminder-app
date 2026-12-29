import type { TypeOf, ZodTypeAny } from 'zod'

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, message, details)
export const notFound = (what: string) => new HttpError(404, `${what} not found`)
export const conflict = (message: string) => new HttpError(409, message)

/**
 * Parses a payload or throws a 400 carrying field-level messages.
 *
 * Inferring from `TypeOf<S>` rather than a bare `ZodSchema<T>` keeps defaults
 * and transforms applied: callers get the post-parse type, not the input one.
 */
export function parse<S extends ZodTypeAny>(schema: S, data: unknown): TypeOf<S> {
  const result = schema.safeParse(data)
  if (result.success) return result.data

  const details = result.error.issues.map((i) => ({
    field: i.path.join('.') || '(root)',
    message: i.message,
  }))
  throw badRequest(details.map((d) => `${d.field}: ${d.message}`).join('; '), details)
}
