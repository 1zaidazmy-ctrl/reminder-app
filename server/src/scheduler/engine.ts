import { and, eq, isNotNull, isNull, lte } from 'drizzle-orm'
import { db } from '../db/index.js'
import { type Schedule, schedules } from '../db/schema.js'
import { env } from '../env.js'
import { logger } from '../lib/logger.js'
import { dispatchPending, finalizeRuns } from './dispatcher.js'
import { advanceSchedule, materializeRun, rescheduleNextRun } from './planner.js'

/**
 * The tick loop.
 *
 * One pass = find every schedule whose slot has arrived, turn each into queued
 * sends, then drain the queue. Ticks never overlap: a long dispatch simply
 * delays the next pass rather than double-firing anything.
 */

/** Ceiling on how many missed slots one schedule replays in a single tick. */
const MAX_CATCHUP_SLOTS = 100

export class SchedulerEngine {
  private timer: NodeJS.Timeout | null = null
  private ticking = false
  private stopped = true

  start(): void {
    if (!env.scheduler.enabled) {
      logger.warn('Scheduler is disabled (SCHEDULER_ENABLED=false)')
      return
    }
    this.stopped = false
    this.recoverOnBoot()

    const loop = async () => {
      if (this.stopped) return
      await this.tick()
      if (this.stopped) return
      this.timer = setTimeout(loop, env.scheduler.tickMs)
      this.timer.unref?.()
    }

    logger.info({ everyMs: env.scheduler.tickMs }, 'Scheduler started')
    void loop()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /**
   * A restart may land mid-flight: schedules can be missing `nextRunAt` and
   * runs can be stuck in `running`. Put both back into a coherent state.
   */
  private recoverOnBoot(): void {
    const orphaned = db
      .select()
      .from(schedules)
      .where(and(eq(schedules.status, 'active'), isNull(schedules.nextRunAt)))
      .all()

    for (const schedule of orphaned) {
      try {
        const next = rescheduleNextRun(schedule)
        logger.info({ schedule: schedule.name, next }, 'Recomputed next run after restart')
      } catch (err) {
        logger.error({ schedule: schedule.name, err }, 'Could not recompute next run')
      }
    }

    finalizeRuns()
  }

  async tick(now = Date.now()): Promise<void> {
    if (this.ticking) return
    this.ticking = true

    try {
      const due = db
        .select()
        .from(schedules)
        .where(
          and(
            eq(schedules.status, 'active'),
            isNotNull(schedules.nextRunAt),
            lte(schedules.nextRunAt, now),
          ),
        )
        .all()

      for (const schedule of due) {
        try {
          this.fireDueSlots(schedule, now)
        } catch (err) {
          logger.error({ schedule: schedule.name, err }, 'Schedule failed to fire')
          db.update(schedules)
            .set({
              status: 'error',
              lastError: (err as Error).message,
              updatedAt: Date.now(),
            })
            .where(eq(schedules.id, schedule.id))
            .run()
        }
      }

      await dispatchPending(now)
    } catch (err) {
      logger.error({ err }, 'Scheduler tick failed')
    } finally {
      this.ticking = false
    }
  }

  /**
   * Replays every slot a schedule owes, oldest first.
   *
   * After downtime a daily schedule may owe several slots. Each is
   * materialized so history stays honest about what was missed; the catch-up
   * policy decides whether it is actually sent or recorded as skipped.
   */
  private fireDueSlots(initial: Schedule, now: number): void {
    let schedule = initial

    for (let i = 0; i < MAX_CATCHUP_SLOTS; i++) {
      const slot = schedule.nextRunAt
      if (slot == null || slot > now || schedule.status !== 'active') return

      const outcome = materializeRun(schedule, slot, { now })
      if (outcome.kind === 'created') {
        logger.info(
          { schedule: schedule.name, at: new Date(slot).toISOString(), total: outcome.total },
          'Run queued',
        )
      }

      schedule = advanceSchedule(schedule, slot)
    }

    logger.warn(
      { schedule: schedule.name },
      `Stopped after ${MAX_CATCHUP_SLOTS} catch-up slots; remaining slots fire next tick`,
    )
  }

  /** Fires a schedule immediately without touching its recurrence state. */
  runNow(schedule: Schedule): { runId: string; total: number } {
    const now = Date.now()
    const outcome = materializeRun(schedule, now, { manual: true, now })

    if (outcome.kind === 'duplicate') throw new Error('That run is already in flight')
    if (outcome.kind === 'no-recipients') {
      return { runId: outcome.runId, total: 0 }
    }
    if (outcome.kind === 'skipped') throw new Error('Run was skipped')

    void dispatchPending(now).catch((err) => logger.error({ err }, 'Manual dispatch failed'))
    return { runId: outcome.runId, total: outcome.total }
  }
}

export const scheduler = new SchedulerEngine()
