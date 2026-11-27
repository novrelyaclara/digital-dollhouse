import { addDays, dayOfWeek, minutesToTime, timeToMinutes } from '../../shared/dates.ts';

/**
 * Pure scheduling algorithm. Given the user's availability, existing occurrences and a
 * daily load budget, propose realistic slots for a new activity — never overcrowding a day.
 */

export interface Availability {
  weekday: { start: string; end: string };
  weekend: { start: string; end: string };
}

export interface BusyBlock {
  day: string;
  /** null = untimed: counts toward the day's load but blocks no specific time. */
  startTime: string | null;
  durationMinutes: number;
}

export interface SlotRequest {
  durationMinutes: number;
  fromDay: string;
  days: number;
  priority: 'low' | 'medium' | 'high';
  preferred?: 'morning' | 'afternoon' | 'evening' | 'any';
}

export interface SlotSuggestion {
  day: string;
  startTime: string;
  endTime: string;
  dayLoadMinutes: number;
  score: number;
  reason: string;
}

/** Rest between back-to-back activities. */
export const BUFFER_MINUTES = 15;

const PREFERRED: Record<string, [number, number]> = {
  morning: [6 * 60, 12 * 60],
  afternoon: [12 * 60, 17 * 60],
  evening: [17 * 60, 23 * 60],
  any: [0, 24 * 60],
};

export function windowFor(av: Availability, day: string): [number, number] {
  const dow = dayOfWeek(day);
  const w = dow === 0 || dow === 6 ? av.weekend : av.weekday;
  return [timeToMinutes(w.start), timeToMinutes(w.end)];
}

export function dayLoad(busy: BusyBlock[], day: string): number {
  return busy.filter((b) => b.day === day).reduce((s, b) => s + b.durationMinutes, 0);
}

/** Free gaps within [start,end] after removing busy blocks padded by the rest buffer. */
export function freeGaps(busy: BusyBlock[], day: string, window: [number, number]): [number, number][] {
  const blocks = busy
    .filter((b) => b.day === day && b.startTime)
    .map((b) => {
      const s = timeToMinutes(b.startTime!);
      return [s - BUFFER_MINUTES, s + b.durationMinutes + BUFFER_MINUTES] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let cursor = window[0];
  for (const [s, e] of blocks) {
    if (s > cursor) gaps.push([cursor, Math.min(s, window[1])]);
    cursor = Math.max(cursor, e);
    if (cursor >= window[1]) break;
  }
  if (cursor < window[1]) gaps.push([cursor, window[1]]);
  return gaps.filter(([s, e]) => e > s);
}

export function suggestSlots(req: SlotRequest, av: Availability, busy: BusyBlock[], dailyBudget: number, limit = 3): SlotSuggestion[] {
  const out: SlotSuggestion[] = [];
  const pref = PREFERRED[req.preferred ?? 'any']!;
  for (let i = 0; i < req.days; i++) {
    const day = addDays(req.fromDay, i);
    const load = dayLoad(busy, day);
    if (load + req.durationMinutes > dailyBudget) continue; // would overcrowd the day
    const window = windowFor(av, day);
    const gaps = freeGaps(busy, day, window);
    // Earliest start inside the preferred part of the day, snapped to 15 minutes.
    let best: number | null = null;
    for (const [gs, ge] of gaps) {
      const s = Math.max(gs, pref[0]);
      const snapped = Math.ceil(s / 15) * 15;
      if (snapped + req.durationMinutes <= Math.min(ge, pref[1])) {
        best = snapped;
        break;
      }
    }
    if (best === null) {
      // Fall back to any free gap if the preferred window is full.
      for (const [gs, ge] of gaps) {
        const snapped = Math.ceil(gs / 15) * 15;
        if (snapped + req.durationMinutes <= ge) {
          best = snapped;
          break;
        }
      }
    }
    if (best === null) continue;
    const loadRatio = (load + req.durationMinutes) / dailyBudget;
    const urgency = req.priority === 'high' ? 0.08 : req.priority === 'low' ? 0.01 : 0.04;
    const inPref = best >= pref[0] && best + req.durationMinutes <= pref[1];
    const score = Math.round((1 - loadRatio + (inPref ? 0.2 : 0) - i * urgency) * 1000) / 1000;
    out.push({
      day,
      startTime: minutesToTime(best),
      endTime: minutesToTime(best + req.durationMinutes),
      dayLoadMinutes: load,
      score,
      reason: `${load === 0 ? 'Nothing else planned' : `${load} min already planned`} — this keeps the day at ${Math.round(loadRatio * 100)}% of your ${dailyBudget}-minute budget${inPref ? '' : ' (outside your preferred time)'}.`,
    });
  }
  return out.sort((a, b) => b.score - a.score || a.day.localeCompare(b.day)).slice(0, limit);
}

export interface Conflict {
  day: string;
  a: { id: string; name: string; start: string; end: string };
  b: { id: string; name: string; start: string; end: string };
}

export function findConflicts(items: { id: string; name: string; day: string; startTime: string | null; durationMinutes: number }[]): Conflict[] {
  const byDay = new Map<string, typeof items>();
  for (const it of items) {
    if (!it.startTime) continue;
    byDay.set(it.day, [...(byDay.get(it.day) ?? []), it]);
  }
  const out: Conflict[] = [];
  for (const [day, list] of byDay) {
    const sorted = [...list].sort((x, y) => timeToMinutes(x.startTime!) - timeToMinutes(y.startTime!));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const x = sorted[i]!;
        const y = sorted[j]!;
        const xs = timeToMinutes(x.startTime!);
        const xe = xs + x.durationMinutes;
        const ys = timeToMinutes(y.startTime!);
        if (ys >= xe) break;
        out.push({
          day,
          a: { id: x.id, name: x.name, start: x.startTime!, end: minutesToTime(xe) },
          b: { id: y.id, name: y.name, start: y.startTime!, end: minutesToTime(ys + y.durationMinutes) },
        });
      }
    }
  }
  return out;
}
