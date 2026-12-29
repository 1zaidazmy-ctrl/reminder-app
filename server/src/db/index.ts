import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { env } from '../env.js'
import { DDL } from './ddl.js'
import * as schema from './schema.js'

export type DB = ReturnType<typeof createDb>['db']

export function createDb(path = env.databaseUrl) {
  const file = path === ':memory:' ? path : resolve(process.cwd(), path)
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })

  const sqlite = new Database(file)
  sqlite.exec(DDL)

  const db = drizzle(sqlite, { schema })
  return { db, sqlite }
}

const instance = createDb()

export const db = instance.db
export const sqlite = instance.sqlite
export { schema }
