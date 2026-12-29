import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

/**
 * Talks to the reminder server.
 *
 * The connection (host + API key) is entered once on the Connect screen and
 * kept in the secure store, so the app is not tied to a hardcoded address —
 * the same build works against a laptop on the LAN or a hosted instance.
 */

const KEY_URL = 'reminder.serverUrl'
const KEY_TOKEN = 'reminder.apiKey'

export interface Connection {
  baseUrl: string
  apiKey: string
}

let connection: Connection | null = null

/* ------------------------------------------------------------ persistence */

// SecureStore has no web implementation; fall back to localStorage there.
const store = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null
    return SecureStore.getItemAsync(key)
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(key, value)
      return
    }
    await SecureStore.setItemAsync(key, value)
  },
  async remove(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.removeItem(key)
      return
    }
    await SecureStore.deleteItemAsync(key)
  },
}

export async function loadConnection(): Promise<Connection | null> {
  const [baseUrl, apiKey] = await Promise.all([store.get(KEY_URL), store.get(KEY_TOKEN)])
  if (!baseUrl || !apiKey) return null
  connection = { baseUrl, apiKey }
  return connection
}

export async function saveConnection(next: Connection): Promise<void> {
  connection = { baseUrl: normalizeUrl(next.baseUrl), apiKey: next.apiKey.trim() }
  await Promise.all([
    store.set(KEY_URL, connection.baseUrl),
    store.set(KEY_TOKEN, connection.apiKey),
  ])
}

export async function clearConnection(): Promise<void> {
  connection = null
  await Promise.all([store.remove(KEY_URL), store.remove(KEY_TOKEN)])
}

export function getConnection(): Connection | null {
  return connection
}

/** Accepts "192.168.1.5:4000" and turns it into a usable origin. */
export function normalizeUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`
  return url
}

/* ----------------------------------------------------------------- errors */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/* ------------------------------------------------------------------ fetch */

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Overrides the stored connection — used while testing a new one. */
  using?: Connection
  timeoutMs?: number
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const conn = options.using ?? connection
  if (!conn) throw new ApiError(0, 'Not connected to a server yet')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)

  let response: Response
  try {
    response = await fetch(`${conn.baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${conn.apiKey}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    })
  } catch (err) {
    const aborted = (err as Error).name === 'AbortError'
    throw new ApiError(
      0,
      aborted
        ? 'The server did not respond in time'
        : `Cannot reach ${conn.baseUrl} — check the address and that both devices are on the same network`,
    )
  } finally {
    clearTimeout(timer)
  }

  const text = await response.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    /* server sent something that is not JSON */
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      json?.error ?? `Request failed with ${response.status}`,
      json?.details,
    )
  }

  return json as T
}

export const api = {
  get: <T,>(path: string, using?: Connection) => request<T>(path, { using }),
  post: <T,>(path: string, body?: unknown, using?: Connection) =>
    request<T>(path, { method: 'POST', body, using }),
  patch: <T,>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T,>(path: string) => request<T>(path, { method: 'DELETE' }),
}
