import { randomUUID } from 'node:crypto';
import type { Category } from '../../shared/catalog.ts';
import { addDays, diffDays, isValidDay, localDay } from '../../shared/dates.ts';
import { computeStreak, longestStreak, occurrenceKeyFor, type Frequency } from '../../shared/schedule.ts';
import type { Database } from '../db/database.ts';
import { EventProcessor, type ProcessOutcome } from '../engine/processor.ts';
import { HttpError, notFound } from '../http/router.ts';

export interface Activity {
  id: string;
  name: string;
  description: string;
  category: Category;
  frequency: Frequency;
  daysOfWeek: number[];
  durationMinutes: number;
  target: string;
  priority: 'low' | 'medium' | 'high';
  startTime: string | null;
  startDate: string;
  endDate: string | null;
  dueDate: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
  streak: { current: number; longest: number };
  completedToday: boolean;
  totalCompletions: number;
}

export interface ActivityInput {
  name: string;
  description?: string;
  category: Category;
  frequency: Frequency;
  daysOfWeek?: number[];
  durationMinutes: number;
  target?: string;
  priority?: 'low' | 'medium' | 'high';
  startTime?: string | null;
  startDate?: string;
  endDate?: string | null;
  dueDate?: string | null;
  notes?: string;
}

interface ActivityRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  category: Category;
  frequency: Frequency;
  days_of_week: string;
  duration_minutes: number;
  target: string;
  priority: 'low' | 'medium' | 'high';
  start_time: string | null;
  start_date: string;
  end_date: string | null;
  due_date: string | null;
  notes: string;
  archived: number;
  created_at: string;
  updated_at: string;
}

/** How far back a completion may be logged (forgot to tick it yesterday), in days. */
export const BACKFILL_DAYS = 7;

export class ActivityService {
  private readonly processor: EventProcessor;

  constructor(private readonly db: Database) {
    this.processor = new EventProcessor(db);
  }

  today(userId: string): string {
    const tz = this.db.get<{ timezone: string }>('SELECT timezone FROM user_preferences WHERE user_id = ?', userId)?.timezone ?? 'UTC';
    return localDay(tz);
  }

  list(userId: string, includeArchived = false): Activity[] {
    const rows = this.db.all<ActivityRow>(
      `SELECT * FROM activities WHERE user_id = ? ${includeArchived ? '' : 'AND archived = 0'} ORDER BY created_at`,
      userId,
    );
    const today = this.today(userId);
    return rows.map((r) => this.toDto(r, today));
  }

  get(userId: string, id: string): Activity {
    return this.toDto(this.row(userId, id), this.today(userId));
  }

  /** Every query is scoped by user_id: another user's id behaves exactly like a missing id. */
  private row(userId: string, id: string, allowArchived = false): ActivityRow {
    const row = this.db.get<ActivityRow>('SELECT * FROM activities WHERE id = ? AND user_id = ?', id, userId);
    if (!row || (!allowArchived && row.archived)) throw notFound('Activity');
    return row;
  }

  create(userId: string, input: ActivityInput): Activity {
    const id = randomUUID();
    const now = new Date().toISOString();
    const startDate = input.startDate ?? this.today(userId);
    this.validateSchedule(input, startDate);
    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO activities (id, user_id, name, description, category, frequency, days_of_week, duration_minutes, target, priority,
          start_time, start_date, end_date, due_date, notes, archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        id, userId, input.name, input.description ?? '', input.category, input.frequency, JSON.stringify(normaliseDays(input)),
        input.durationMinutes, input.target ?? '', input.priority ?? 'medium', input.startTime ?? null, startDate,
        input.endDate ?? null, input.dueDate ?? null, input.notes ?? '', now, now,
      );
      this.processor.process(userId, {
        type: 'ACTIVITY_CREATED',
        payload: { activityId: id, name: input.name, category: input.category },
        idempotencyKey: `activity-created:${id}`,
      });
    });
    return this.get(userId, id);
  }

  update(userId: string, id: string, patch: Partial<ActivityInput>): Activity {
    const current = this.toDto(this.row(userId, id), this.today(userId));
    const merged: ActivityInput = { ...current, ...patch };
    const startDate = merged.startDate ?? current.startDate;
    this.validateSchedule(merged, startDate);
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.run(
        `UPDATE activities SET name = ?, description = ?, category = ?, frequency = ?, days_of_week = ?, duration_minutes = ?, target = ?,
          priority = ?, start_time = ?, start_date = ?, end_date = ?, due_date = ?, notes = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
        merged.name, merged.description ?? '', merged.category, merged.frequency, JSON.stringify(normaliseDays(merged)), merged.durationMinutes,
        merged.target ?? '', merged.priority ?? 'medium', merged.startTime ?? null, startDate, merged.endDate ?? null, merged.dueDate ?? null,
        merged.notes ?? '', now, id, userId,
      );
      this.processor.process(userId, {
        type: 'ACTIVITY_UPDATED',
        payload: { activityId: id, name: merged.name, category: merged.category },
        idempotencyKey: `activity-updated:${id}:${now}`,
      });
    });
    return this.get(userId, id);
  }

  /**
   * Deleting archives the activity: it disappears from schedules and lists, but its
   * completion history stays so analytics and earned progress remain truthful.
   */
  remove(userId: string, id: string): void {
    const row = this.row(userId, id);
    this.db.transaction(() => {
      this.db.run('UPDATE activities SET archived = 1, updated_at = ? WHERE id = ? AND user_id = ?', new Date().toISOString(), id, userId);
      this.processor.process(userId, {
        type: 'ACTIVITY_DELETED',
        payload: { activityId: id, name: row.name, category: row.category },
        idempotencyKey: `activity-deleted:${id}`,
      });
    });
  }

  /**
   * The completion pipeline. Everything below runs in one transaction:
   *   completion row → streak → ACTIVITY_COMPLETED event → rules → progression → rewards.
   * The idempotency key is derived from (activity, occurrence), so retries, double clicks
   * and concurrent requests can never produce a second reward.
   */
  complete(
    userId: string,
    id: string,
    opts: { day?: string; durationMinutes?: number; notes?: string } = {},
  ): { duplicate: boolean; completionId: string; outcome: ProcessOutcome | null; activity: Activity } {
    const row = this.row(userId, id);
    const a = this.toDto(row, this.today(userId));
    const today = this.today(userId);
    const day = opts.day ?? today;
    if (!isValidDay(day)) throw new HttpError(400, 'BAD_DAY', 'Invalid date');
    if (day > today) throw new HttpError(422, 'FUTURE_COMPLETION', 'You can’t complete an activity in the future');
    if (diffDays(today, day) > BACKFILL_DAYS) throw new HttpError(422, 'TOO_OLD', `Completions can be logged up to ${BACKFILL_DAYS} days back`);
    const occurrenceKey = occurrenceKeyFor(a, day);
    if (!occurrenceKey) throw new HttpError(422, 'NOT_SCHEDULED', 'This activity is not scheduled on that day');
    const duration = opts.durationMinutes ?? a.durationMinutes;

    const result = this.db.transaction(() => {
      const existing = this.db.get<{ id: string }>('SELECT id FROM activity_completions WHERE activity_id = ? AND occurrence_key = ?', id, occurrenceKey);
      if (existing) return { duplicate: true, completionId: existing.id, outcome: null };

      const completionId = randomUUID();
      const idempotencyKey = `completion:${id}:${occurrenceKey}`;
      this.db.run(
        `INSERT INTO activity_completions (id, user_id, activity_id, occurrence_key, day, category, duration_minutes, notes, completed_at, event_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        completionId, userId, id, occurrenceKey, day, a.category, duration, opts.notes ?? '', new Date().toISOString(), idempotencyKey,
      );

      const recurring = a.frequency !== 'once';
      let streak = 0;
      if (recurring) {
        const days = this.completedDays(id);
        streak = computeStreak(a, days, day);
        const current = computeStreak(a, days, today);
        this.db.run(
          `INSERT INTO habit_streaks (activity_id, user_id, current_streak, longest_streak, last_occurrence, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(activity_id) DO UPDATE SET current_streak = excluded.current_streak, longest_streak = MAX(longest_streak, excluded.longest_streak),
             last_occurrence = MAX(COALESCE(last_occurrence, ''), excluded.last_occurrence), updated_at = excluded.updated_at`,
          id, userId, current, longestStreak(a, days), day, new Date().toISOString(),
        );
      }

      const outcome = this.processor.process(userId, {
        type: 'ACTIVITY_COMPLETED',
        payload: {
          activityId: id,
          completionId,
          name: a.name,
          category: a.category,
          durationMinutes: duration,
          recurring,
          occurrenceKey,
          day,
          streak,
        },
        idempotencyKey,
      });
      this.db.run('UPDATE activity_completions SET event_id = ? WHERE id = ?', outcome.event.id, completionId);
      return { duplicate: outcome.duplicate, completionId, outcome };
    });
    return { ...result, activity: this.get(userId, id) };
  }

  history(userId: string, id: string, limit = 60): { id: string; day: string; durationMinutes: number; notes: string; completedAt: string }[] {
    this.row(userId, id, true);
    return this.db
      .all<{ id: string; day: string; duration_minutes: number; notes: string; completed_at: string }>(
        'SELECT id, day, duration_minutes, notes, completed_at FROM activity_completions WHERE activity_id = ? AND user_id = ? ORDER BY day DESC LIMIT ?',
        id, userId, limit,
      )
      .map((r) => ({ id: r.id, day: r.day, durationMinutes: r.duration_minutes, notes: r.notes, completedAt: r.completed_at }));
  }

  private completedDays(activityId: string): Set<string> {
    return new Set(this.db.all<{ day: string }>('SELECT day FROM activity_completions WHERE activity_id = ?', activityId).map((r) => r.day));
  }

  private validateSchedule(input: ActivityInput, startDate: string): void {
    if (!isValidDay(startDate)) throw new HttpError(400, 'BAD_DAY', 'Invalid start date');
    if (input.endDate && input.endDate < startDate) throw new HttpError(400, 'BAD_RANGE', 'End date is before start date');
    if (input.frequency === 'weekly' && normaliseDays(input).length === 0) {
      throw new HttpError(400, 'NO_DAYS', 'Pick at least one day of the week for a weekly activity');
    }
  }

  toDto(r: ActivityRow, today: string): Activity {
    const daysOfWeek = JSON.parse(r.days_of_week) as number[];
    const base = {
      frequency: r.frequency,
      daysOfWeek,
      startDate: r.start_date,
      endDate: r.end_date,
    };
    const days = this.completedDays(r.id);
    const occ = occurrenceKeyFor(base, today);
    const completedToday = occ === 'once' ? days.size > 0 : occ ? days.has(today) : false;
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      category: r.category,
      ...base,
      durationMinutes: r.duration_minutes,
      target: r.target,
      priority: r.priority,
      startTime: r.start_time,
      dueDate: r.due_date,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      streak: { current: computeStreak(base, days, today) || computeStreak(base, days, addDays(today, -1)), longest: longestStreak(base, days) },
      completedToday,
      totalCompletions: days.size,
    };
  }
}

function normaliseDays(input: Pick<ActivityInput, 'frequency' | 'daysOfWeek'>): number[] {
  if (input.frequency !== 'weekly') return [];
  return [...new Set(input.daysOfWeek ?? [])].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
}
