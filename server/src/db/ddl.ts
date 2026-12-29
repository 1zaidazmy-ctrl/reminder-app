/**
 * Authoritative DDL, applied idempotently at boot.
 *
 * Keeping schema creation in plain SQL means the server is self-installing:
 * no migration CLI has to run before `npm start` on a fresh machine. The
 * Drizzle schema in `schema.ts` mirrors this and provides the typed query API.
 */
export const DDL = /* sql */ `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS recipients (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  notes       TEXT,
  vars        TEXT NOT NULL DEFAULT '{}',
  archived    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS recipients_phone_uq ON recipients (phone);

CREATE TABLE IF NOT EXISTS groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id     TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES recipients (id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, recipient_id)
);

CREATE TABLE IF NOT EXISTS templates (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  description         TEXT,
  body                TEXT NOT NULL,
  cloud_template_name TEXT,
  cloud_language      TEXT NOT NULL DEFAULT 'en_US',
  cloud_body_params   TEXT NOT NULL DEFAULT '[]',
  cloud_header_params TEXT NOT NULL DEFAULT '[]',
  created_at          INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at          INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS schedules (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  template_id     TEXT NOT NULL REFERENCES templates (id) ON DELETE RESTRICT,
  targets         TEXT NOT NULL DEFAULT '{"recipientIds":[],"groupIds":[]}',
  timezone        TEXT NOT NULL,
  recurrence      TEXT NOT NULL,
  start_at        INTEGER NOT NULL,
  end_at          INTEGER,
  max_runs        INTEGER,
  run_count       INTEGER NOT NULL DEFAULT 0,
  next_run_at     INTEGER,
  last_run_at     INTEGER,
  status          TEXT NOT NULL DEFAULT 'active',
  provider        TEXT NOT NULL,
  vars            TEXT NOT NULL DEFAULT '{}',
  catch_up_policy TEXT NOT NULL DEFAULT 'skip',
  grace_minutes   INTEGER NOT NULL DEFAULT 60,
  throttle_ms     INTEGER,
  last_error      TEXT,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS schedules_due_idx ON schedules (status, next_run_at);
CREATE INDEX IF NOT EXISTS schedules_template_idx ON schedules (template_id);

CREATE TABLE IF NOT EXISTS runs (
  id            TEXT PRIMARY KEY,
  schedule_id   TEXT NOT NULL REFERENCES schedules (id) ON DELETE CASCADE,
  scheduled_for INTEGER NOT NULL,
  occurrence    INTEGER NOT NULL,
  started_at    INTEGER,
  finished_at   INTEGER,
  status        TEXT NOT NULL DEFAULT 'pending',
  total         INTEGER NOT NULL DEFAULT 0,
  sent          INTEGER NOT NULL DEFAULT 0,
  failed        INTEGER NOT NULL DEFAULT 0,
  manual        INTEGER NOT NULL DEFAULT 0,
  error         TEXT,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS runs_schedule_idx ON runs (schedule_id, scheduled_for);
-- Guarantees a scheduled slot can never fire twice, even if two ticks overlap.
CREATE UNIQUE INDEX IF NOT EXISTS runs_schedule_slot_uq
  ON runs (schedule_id, scheduled_for) WHERE manual = 0;

CREATE TABLE IF NOT EXISTS sends (
  id                  TEXT PRIMARY KEY,
  run_id              TEXT NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  schedule_id         TEXT NOT NULL REFERENCES schedules (id) ON DELETE CASCADE,
  recipient_id        TEXT REFERENCES recipients (id) ON DELETE SET NULL,
  recipient_name      TEXT NOT NULL,
  phone               TEXT NOT NULL,
  body                TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'queued',
  attempts            INTEGER NOT NULL DEFAULT 0,
  next_attempt_at     INTEGER,
  provider            TEXT NOT NULL,
  provider_message_id TEXT,
  error               TEXT,
  scheduled_for       INTEGER NOT NULL,
  sent_at             INTEGER,
  created_at          INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS sends_run_idx ON sends (run_id);
CREATE INDEX IF NOT EXISTS sends_schedule_idx ON sends (schedule_id, scheduled_for);
CREATE INDEX IF NOT EXISTS sends_status_idx ON sends (status, next_attempt_at);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
`
