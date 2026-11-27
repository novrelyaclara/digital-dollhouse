import { CATEGORIES, TRACK_INFO, XP_TRACKS, type Category, type XpTrack } from '../../shared/catalog.ts';
import { addDays, daysBetween, diffDays, isValidDay, isoWeekKey, localDay } from '../../shared/dates.ts';
import { occurrencesBetween, type Frequency } from '../../shared/schedule.ts';
import type { Database } from '../db/database.ts';
import { HttpError } from '../http/router.ts';
import { findConflicts, suggestSlots, type Availability, type BusyBlock, type SlotRequest } from './scheduler.ts';

interface ScheduleRow {
  id: string;
  name: string;
  category: Category;
  frequency: Frequency;
  days_of_week: string;
  duration_minutes: number;
  priority: 'low' | 'medium' | 'high';
  start_time: string | null;
  start_date: string;
  end_date: string | null;
  due_date: string | null;
  archived: number;
  updated_at: string;
}

export interface Occurrence {
  activityId: string;
  name: string;
  category: Category;
  day: string;
  startTime: string | null;
  durationMinutes: number;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
  isDeadline: boolean;
}

export type Granularity = 'day' | 'week' | 'month';

/** Calendar, scheduling and analytics — all computed from persisted records. */
export class InsightsService {
  constructor(private readonly db: Database) {}

  tz(userId: string): string {
    return this.db.get<{ timezone: string }>('SELECT timezone FROM user_preferences WHERE user_id = ?', userId)?.timezone ?? 'UTC';
  }

  today(userId: string): string {
    return localDay(this.tz(userId));
  }

  private activities(userId: string, includeArchived: boolean): ScheduleRow[] {
    return this.db.all<ScheduleRow>(`SELECT * FROM activities WHERE user_id = ? ${includeArchived ? '' : 'AND archived = 0'}`, userId);
  }

  private schedOf(r: ScheduleRow) {
    // Archived activities stop being scheduled from the day they were archived.
    const archivedDay = r.archived ? addDays(r.updated_at.slice(0, 10), -1) : null;
    const end = archivedDay && (!r.end_date || archivedDay < r.end_date) ? archivedDay : r.end_date;
    return { frequency: r.frequency, daysOfWeek: JSON.parse(r.days_of_week) as number[], startDate: r.start_date, endDate: end };
  }

  occurrences(userId: string, from: string, to: string, includeArchived = false): Occurrence[] {
    checkRange(from, to, 120);
    const done = new Set(
      this.db.all<{ activity_id: string; occurrence_key: string }>(
        'SELECT activity_id, occurrence_key FROM activity_completions WHERE user_id = ?',
        userId,
      ).map((c) => `${c.activity_id}:${c.occurrence_key}`),
    );
    const out: Occurrence[] = [];
    for (const a of this.activities(userId, includeArchived)) {
      for (const day of occurrencesBetween(this.schedOf(a), from, to)) {
        const key = a.frequency === 'once' ? 'once' : day;
        out.push({
          activityId: a.id, name: a.name, category: a.category, day, startTime: a.start_time, durationMinutes: a.duration_minutes,
          priority: a.priority, completed: done.has(`${a.id}:${key}`), isDeadline: false,
        });
      }
      if (!a.archived && a.due_date && a.due_date >= from && a.due_date <= to) {
        out.push({
          activityId: a.id, name: `Due: ${a.name}`, category: a.category, day: a.due_date, startTime: null, durationMinutes: 0,
          priority: a.priority, completed: done.has(`${a.id}:once`), isDeadline: true,
        });
      }
    }
    return out.sort((x, y) => x.day.localeCompare(y.day) || (x.startTime ?? '99').localeCompare(y.startTime ?? '99'));
  }

  calendar(userId: string, from: string, to: string) {
    const occ = this.occurrences(userId, from, to);
    const conflicts = findConflicts(occ.filter((o) => !o.isDeadline).map((o) => ({ id: o.activityId, name: o.name, day: o.day, startTime: o.startTime, durationMinutes: o.durationMinutes })));
    const budget = this.preferences(userId).dailyLoadMinutes;
    const load: Record<string, number> = {};
    for (const o of occ) load[o.day] = (load[o.day] ?? 0) + o.durationMinutes;
    return { from, to, today: this.today(userId), occurrences: occ, conflicts, dailyLoad: load, dailyBudget: budget };
  }

  preferences(userId: string): { availability: Availability; dailyLoadMinutes: number } {
    const p = this.db.get<{ availability_json: string; daily_load_minutes: number }>('SELECT availability_json, daily_load_minutes FROM user_preferences WHERE user_id = ?', userId)!;
    return { availability: JSON.parse(p.availability_json) as Availability, dailyLoadMinutes: p.daily_load_minutes };
  }

  suggest(userId: string, req: Omit<SlotRequest, 'fromDay'> & { fromDay?: string }) {
    const fromDay = req.fromDay ?? this.today(userId);
    const to = addDays(fromDay, req.days - 1);
    const busy: BusyBlock[] = this.occurrences(userId, fromDay, to)
      .filter((o) => !o.isDeadline)
      .map((o) => ({ day: o.day, startTime: o.startTime, durationMinutes: o.durationMinutes }));
    const { availability, dailyLoadMinutes } = this.preferences(userId);
    return suggestSlots({ ...req, fromDay }, availability, busy, dailyLoadMinutes);
  }

  // --- Analytics ---------------------------------------------------------------

  analytics(userId: string, from: string, to: string, granularity: Granularity) {
    checkRange(from, to, 400);
    const bucketOf = (day: string) => (granularity === 'day' ? day : granularity === 'week' ? isoWeekKey(day) : day.slice(0, 7));
    const buckets = [...new Set(daysBetween(from, to).map(bucketOf))];
    const occ = this.occurrencesForAnalytics(userId, from, to);

    const scheduled: Record<string, number> = {};
    const completedScheduled: Record<string, number> = {};
    for (const o of occ) {
      const b = bucketOf(o.day);
      scheduled[b] = (scheduled[b] ?? 0) + 1;
      if (o.completed) completedScheduled[b] = (completedScheduled[b] ?? 0) + 1;
    }

    const completions = this.db.all<{ day: string; category: Category; duration_minutes: number }>(
      'SELECT day, category, duration_minutes FROM activity_completions WHERE user_id = ? AND day BETWEEN ? AND ?',
      userId, from, to,
    );
    const minutesByCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
    const series: Record<string, { completions: number; studyMinutes: number; fitnessMinutes: number; readingMinutes: number; minutes: number }> = {};
    for (const b of buckets) series[b] = { completions: 0, studyMinutes: 0, fitnessMinutes: 0, readingMinutes: 0, minutes: 0 };
    for (const c of completions) {
      minutesByCategory[c.category] += c.duration_minutes;
      const s = series[bucketOf(c.day)]!;
      s.completions++;
      s.minutes += c.duration_minutes;
      if (c.category === 'academics') s.studyMinutes += c.duration_minutes;
      if (c.category === 'fitness') s.fitnessMinutes += c.duration_minutes;
      if (c.category === 'reading') s.readingMinutes += c.duration_minutes;
    }

    const xpRows = this.db.all<{ day: string; track: XpTrack; amount: number }>(
      'SELECT day, track, amount FROM xp_transactions WHERE user_id = ? AND day BETWEEN ? AND ?',
      userId, from, to,
    );
    const xpSeries: Record<string, Record<XpTrack, number>> = {};
    for (const b of buckets) xpSeries[b] = Object.fromEntries(XP_TRACKS.map((t) => [t, 0])) as Record<XpTrack, number>;
    for (const x of xpRows) xpSeries[bucketOf(x.day)]![x.track] += x.amount;

    const sleep = this.db.get<{ n: number; avg: number | null }>('SELECT COUNT(*) AS n, AVG(hours) AS avg FROM sleep_logs WHERE user_id = ? AND night BETWEEN ? AND ?', userId, from, to)!;
    const totalScheduled = Object.values(scheduled).reduce((a, b) => a + b, 0);
    const totalDone = Object.values(completedScheduled).reduce((a, b) => a + b, 0);

    const streaks = this.db.all<{ name: string; current_streak: number; longest_streak: number; category: Category }>(
      `SELECT a.name, a.category, h.current_streak, h.longest_streak FROM habit_streaks h JOIN activities a ON a.id = h.activity_id
       WHERE h.user_id = ? AND a.archived = 0 ORDER BY h.longest_streak DESC LIMIT 8`,
      userId,
    );
    const goals = this.db.get<{ total: number; achieved: number | null }>('SELECT COUNT(*) AS total, SUM(achieved) AS achieved FROM user_goals WHERE user_id = ?', userId)!;

    return {
      from,
      to,
      granularity,
      empty: completions.length === 0 && totalScheduled === 0,
      completionRate: totalScheduled ? totalDone / totalScheduled : null,
      totals: {
        completions: completions.length,
        minutes: completions.reduce((s, c) => s + c.duration_minutes, 0),
        studyMinutes: minutesByCategory.academics,
        fitnessMinutes: minutesByCategory.fitness,
        readingMinutes: minutesByCategory.reading,
        xp: xpRows.reduce((s, x) => s + x.amount, 0),
        sleepNights: sleep.n,
        avgSleepHours: sleep.avg,
        scheduled: totalScheduled,
        completedScheduled: totalDone,
      },
      buckets: buckets.map((b) => ({
        key: b,
        scheduled: scheduled[b] ?? 0,
        completedScheduled: completedScheduled[b] ?? 0,
        rate: scheduled[b] ? (completedScheduled[b] ?? 0) / scheduled[b]! : null,
        ...series[b]!,
        xp: xpSeries[b]!,
      })),
      minutesByCategory,
      streaks: streaks.map((s) => ({ name: s.name, category: s.category, current: s.current_streak, longest: s.longest_streak })),
      goals: { total: goals.total, achieved: goals.achieved ?? 0 },
      trackColors: Object.fromEntries(XP_TRACKS.map((t) => [t, TRACK_INFO[t].color])),
    };
  }

  /** Occurrences for completion-rate maths: includes archived activities' past schedule, never future days. */
  occurrencesForAnalytics(userId: string, from: string, to: string): Occurrence[] {
    const today = this.today(userId);
    const end = to > today ? today : to;
    if (end < from) return [];
    const out: Occurrence[] = [];
    // Chunk to respect the occurrences() range guard.
    for (let start = from; start <= end; start = addDays(start, 120)) {
      const chunkEnd = addDays(start, 119) < end ? addDays(start, 119) : end;
      out.push(...this.occurrences(userId, start, chunkEnd, true).filter((o) => !o.isDeadline));
    }
    return out;
  }
}

function checkRange(from: string, to: string, maxDays: number): void {
  if (!isValidDay(from) || !isValidDay(to)) throw new HttpError(400, 'BAD_DAY', 'Invalid date range');
  if (to < from) throw new HttpError(400, 'BAD_RANGE', '“to” is before “from”');
  if (diffDays(to, from) > maxDays) throw new HttpError(400, 'RANGE_TOO_LARGE', `Range can be at most ${maxDays} days`);
}
