import { addDays, dayOfWeek, daysBetween } from './dates.ts';

export type Frequency = 'once' | 'daily' | 'weekly';

export interface Schedulable {
  frequency: Frequency;
  daysOfWeek: number[];
  startDate: string;
  endDate: string | null;
}

/** Is the activity scheduled on this calendar day? */
export function isScheduledOn(a: Schedulable, day: string): boolean {
  if (day < a.startDate) return false;
  if (a.endDate && day > a.endDate) return false;
  switch (a.frequency) {
    case 'once':
      return day === a.startDate;
    case 'daily':
      return true;
    case 'weekly':
      return a.daysOfWeek.includes(dayOfWeek(day));
  }
}

export function occurrencesBetween(a: Schedulable, from: string, to: string): string[] {
  if (to < from) return [];
  return daysBetween(from, to).filter((d) => isScheduledOn(a, d));
}

/** The occurrence key a completion on `day` maps to, or null if nothing is scheduled. */
export function occurrenceKeyFor(a: Schedulable, day: string): string | null {
  if (a.frequency === 'once') return day >= a.startDate ? 'once' : null;
  return isScheduledOn(a, day) ? day : null;
}

/** The scheduled occurrence strictly before `day` (searching up to a year back). */
export function previousOccurrence(a: Schedulable, day: string): string | null {
  for (let i = 1; i <= 366; i++) {
    const d = addDays(day, -i);
    if (d < a.startDate) return null;
    if (isScheduledOn(a, d)) return d;
  }
  return null;
}

/**
 * Current streak ending at `day`: the number of consecutive scheduled occurrences,
 * walking backwards from `day`, that all have completions. Computed from history so
 * back-filled or out-of-order completions always give the correct answer.
 */
export function computeStreak(a: Schedulable, completedDays: ReadonlySet<string>, day: string): number {
  if (a.frequency === 'once') return 0;
  let streak = 0;
  let cursor: string | null = isScheduledOn(a, day) ? day : previousOccurrence(a, day);
  while (cursor && completedDays.has(cursor)) {
    streak++;
    cursor = previousOccurrence(a, cursor);
  }
  return streak;
}

export function longestStreak(a: Schedulable, completedDays: ReadonlySet<string>): number {
  if (a.frequency === 'once' || completedDays.size === 0) return 0;
  const sorted = [...completedDays].sort();
  let best = 0;
  for (const d of sorted) best = Math.max(best, computeStreak(a, completedDays, d));
  return best;
}
