# Reminder App — scheduled recurring WhatsApp messages

Write a message template once, drop in variables that resolve at send time
(`{{date}}`, `{{day+1d}}`, `{{firstname}}`), pick who gets it and how often, and
let it send itself.

```
 ┌─────────────┐         ┌──────────────────────────┐        ┌────────────┐
 │  Expo app   │  HTTPS  │   Node scheduler server  │        │  WhatsApp  │
 │  (control)  ├────────►│  SQLite · recurrence     ├───────►│            │
 │             │         │  engine · send queue     │        │            │
 └─────────────┘         └──────────────────────────┘        └────────────┘
      phone                 always-on, does the sending
```

**The phone is a remote control, not the sender.** Android and iOS kill
background apps, so a phone-side scheduler misses the 7am message. Everything
that matters — the clock, the queue, the retries — lives on the server.

---

## Two ways to reach WhatsApp

You choose per schedule. Both are built in.

| | **Cloud API** (`cloud`) | **Linked device** (`bridge`) |
|---|---|---|
| Number | Dedicated WhatsApp Business number | Your existing personal number |
| Wording | Each template must be **approved by Meta** | Anything you like |
| Setup | Meta Business account, ~30 min | Scan a QR code, ~1 min |
| Cost | Per-conversation pricing | Free |
| Reliability | High, documented, supported | Good, but unofficial |
| Terms of service | Compliant | **Violates WhatsApp's ToS** |

There is also `dry` — the default — which renders and records messages without
sending anything. Build your schedules against it first and read the history to
confirm the wording and timing are right.

> **On the bridge.** It speaks the WhatsApp Web protocol the way the desktop
> client does. It is genuinely useful for personal reminders from your own
> number, and it is also how accounts get banned when misused. Send only to
> people who expect your messages, keep the throttle on, and treat a ban as a
> real possibility. If the messages matter, use the Cloud API.

---

## Quick start

### 1. Server

```bash
npm install
```

Copy `server/.env.example` to `server/.env`, then generate a key and set it as
`API_KEY`. Do this before the first run: without it the server falls back to a
key that is visible in this repo.

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

```bash
npm run dev
```

The log prints the address your phone should use:

```
Reminder server listening on http://0.0.0.0:4000
Reachable from your phone at http://192.168.1.5:4000
```

`server/.env.example` lists every option.

### 2. App

```bash
npm --prefix mobile install
```

```bash
npm run mobile
```

Scan the QR with Expo Go. On first launch it asks for the server address and
the `API_KEY` from `server/.env`. Phone and computer must be on the same Wi‑Fi.

### 3. First schedule

1. **Contacts** → add someone (include the country code).
2. **Templates** → write a message, tap variables to insert them, watch the
   preview.
3. **Schedules** → new schedule, pick the template and recipients, choose when.
4. Leave the sender on **Dry run**, hit **Send now**, and read the history.
5. When it looks right, set up a real sender in **Settings** and switch over.

---

## Template variables

Values resolve **when the message sends**, in the schedule's timezone — that is
the whole point of `{{date}}`.

```
{{ token [+N unit] [| format] }}
```

| Example | Renders |
|---|---|
| `{{date}}` | `21 Aug 2026` |
| `{{day}}` | `Friday` |
| `{{time}}` | `5:30 PM` |
| `{{date+1d}}` | `22 Aug 2026` |
| `{{day+2d}}` | `Sunday` |
| `{{date+1w \| cccc, d LLLL}}` | `Friday, 28 August` |
| `{{time \| HH:mm}}` | `17:30` |
| `{{date \| ordinal}}` | `21st` |
| `{{date+1d \| relative}}` | `in 1 day` |
| `{{firstname}}` | `Priya` |
| `{{name}}` / `{{phone}}` | full name / `+919876543210` |
| `{{n}}` | `7` — how many times this schedule has run |
| `{{custom.invoice}}` | whatever you set on the schedule or contact |

**Offsets** — `+1d` `-2w` `+3h` `+30m` `+1mo` `+1y`; a bare `+3` means days.
Chain them: `{{datetime+1d+30m}}`.

**Formats** — any [Luxon](https://moment.github.io/luxon/#/formatting) pattern
(`cccc`, `dd/LL/yyyy`, `h:mm a`), a named preset (`long`, `full`, `24h`), or a
transform (`upper`, `lower`, `title`, `ordinal`, `relative`). Chain a format
then a transform: `{{date+1d | cccc | upper}}` → `SATURDAY`.

Write `\{{date}}` to render literal braces.

A real one:

```
Hi {{firstname}}! Reminder #{{n}}: your session is on
{{day+1d}}, {{date+1d}} at {{time}}. Reply STOP to opt out.
```

```
Hi Priya! Reminder #1: your session is on
Saturday, 22 Aug 2026 at 6:40 PM. Reply STOP to opt out.
```

---

## Recurrence

| Type | Example |
|---|---|
| `once` | a single send at the start time |
| `daily` | every day, or every N days, at one or more times |
| `weekly` | chosen weekdays, optionally every N weeks |
| `monthly` | chosen dates or the last day, optionally every N months |
| `interval` | every N minutes / hours / days |
| `cron` | `0 9 * * 1-5` |

All maths run in the schedule's IANA timezone, so **09:00 stays 09:00 across
daylight saving** instead of drifting an hour twice a year. Day 31 in a 30-day
month clamps to the last day rather than being skipped. "Every 2 weeks on
Monday" created on a Friday fires the *next* Monday, then fortnightly.

The editor shows the next five real fire times before you save.

---

## Behaviour worth knowing

**Missed runs.** If the server was off when a slot passed, the schedule's
catch-up policy decides: `skip` (default) records it as skipped once it is more
than an hour late; `fire` sends it anyway. Either way it appears in history, so
a gap is never silent.

**Resume does not replay.** Resuming a paused schedule picks up from now.
Waking to a burst of stale reminders would be worse than missing them — use
**Send now** if you actually want one sent.

**Retries.** A transient failure (rate limit, network) retries with backoff at
roughly 30s, 2m, 8m. A permanent one ("not on WhatsApp", unapproved template)
fails immediately rather than burning attempts.

**Throttling.** Messages go out with a gap between them (`SEND_THROTTLE_MS`,
default 1.2s), and the bridge is pinned to one at a time. This is what keeps a
number from being flagged — don't set it to zero for real sending.

**No double sends.** A unique index on (schedule, slot) means overlapping ticks
or a restart mid-run can't fire the same slot twice.

**History is immutable.** The rendered text is stored on the send row. Deleting
a contact or editing a template never rewrites what already went out.

---

## Deploying

Anywhere that stays on: a Raspberry Pi, a €4 VPS, a spare laptop.

```bash
docker compose up -d --build
```

Put `API_KEY` (and any WhatsApp credentials) in a `.env` beside
`docker-compose.yml`. The `reminder-data` volume holds the database and the
linked-device session — **back it up**, and note that losing it means
re-scanning the QR.

Exposing this to the internet? Terminate TLS in front of it (Caddy, nginx,
Cloudflare Tunnel). The API key is sent as a bearer token and deserves HTTPS.

---

## Project layout

```
server/
  src/
    lib/template.ts      variable engine  ({{date+1d | cccc}})
    lib/recurrence.ts    next-fire-time maths, DST-correct
    lib/compose.ts       template + recipient -> final text
    providers/           cloud.ts · bridge.ts · dry.ts behind one interface
    scheduler/
      engine.ts          the tick loop
      planner.ts         turns a due slot into queued sends
      dispatcher.ts      delivery, throttling, retries
    routes/              REST API
  test/                  75 tests
mobile/
  app/                   expo-router screens
  src/api/               typed client + React Query hooks
  src/components/        UI kit, recurrence builder, date pickers
```

```bash
npm test
```

---

## API

Everything except `/health` and `/v1/meta` needs `Authorization: Bearer <API_KEY>`.

| Method | Path | |
|---|---|---|
| GET | `/health` | liveness, unauthenticated |
| GET | `/v1/meta` | server version, timezone, defaults |
| GET | `/v1/stats` | dashboard counters |
| GET/POST | `/v1/recipients` | list / create |
| PATCH/DELETE | `/v1/recipients/:id` | update / delete |
| POST | `/v1/recipients/import` | bulk add |
| GET/POST | `/v1/groups` | list / create |
| GET/POST | `/v1/templates` | list / create |
| GET | `/v1/templates/variables` | variable catalog for the picker |
| POST | `/v1/templates/preview` | render a body exactly as the scheduler will |
| GET | `/v1/templates/approved` | Meta-approved templates on your WABA |
| GET/POST | `/v1/schedules` | list / create |
| POST | `/v1/schedules/preview` | next fire times for an unsaved recurrence |
| POST | `/v1/schedules/:id/pause`&nbsp;`/resume`&nbsp;`/run-now` | |
| GET | `/v1/runs/:id` | one firing, message by message |
| GET | `/v1/history` | every send, filterable |
| GET | `/v1/providers` | sender status |
| POST | `/v1/providers/bridge/connect` | start QR pairing |
| POST | `/v1/providers/:id/test` | send one message right now |

---

## Setting up a real sender

### Cloud API

1. [Meta for Developers](https://developers.facebook.com/) → create an app →
   add **WhatsApp**.
2. Copy the **Phone number ID**, a permanent **access token**, and the
   **WhatsApp Business Account ID** into `server/.env`
   (`WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, `WA_BUSINESS_ACCOUNT_ID`).
3. In WhatsApp Manager create a message template. Its variables are positional
   — `{{1}}`, `{{2}}`. Submit it for approval.
4. In the app's template editor, open **WhatsApp Cloud API** and enter the
   approved template's exact name and language.
5. Set the schedule's sender to **Cloud API**.

Recurring reminders are always outside the 24-hour service window, so an
approved template is mandatory. The server says so plainly rather than failing
obscurely if one is missing.

### Linked device

```bash
npm install @whiskeysockets/baileys qrcode -w server
```

Set `BRIDGE_ENABLED=true` in `server/.env`, restart, then **Settings → Link
device** and scan the QR with WhatsApp → Linked devices. The session persists
in `server/data/wa-session`; keep it and you won't rescan.

