import { CATEGORY_INFO, type Category } from '../../shared/catalog.ts';
import { addDays, dayOfWeek } from '../../shared/dates.ts';
import { occurrencesBetween, type Frequency } from '../../shared/schedule.ts';

/**
 * The deterministic recommendation engine. Pure functions over a snapshot of the user's
 * data: no I/O, no randomness, fully unit-testable. Every recommendation carries the
 * evidence that produced it so the assistant can explain *why*.
 */

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface ActivitySnapshot {
  id: string;
  name: string;
  category: Category;
  frequency: Frequency;
  daysOfWeek: number[];
  durationMinutes: number;
  priority: 'low' | 'medium' | 'high';
  startTime: string | null;
  startDate: string;
  endDate: string | null;
}

export interface CompletionSnapshot {
  activityId: string;
  day: string;
  durationMinutes: number;
  category: Category;
  /** Local hour of day the completion was logged. */
  hour: number;
}

export interface AnalysisInput {
  today: string;
  activities: ActivitySnapshot[];
  completions: CompletionSnapshot[];
  goals: { title: string; category: Category }[];
  dailyBudgetMinutes: number;
  sleepHours: number[];
}

export interface ActivityInsight {
  id: string;
  name: string;
  category: Category;
  scheduled: number;
  completed: number;
  rate: number | null;
  missedWeekdays: string[];
  status: 'struggling' | 'steady' | 'thriving' | 'new';
}

export interface Analysis {
  windowDays: number;
  overall: { scheduled: number; completed: number; rate: number | null };
  lastWeekRate: number | null;
  prevWeekRate: number | null;
  perActivity: ActivityInsight[];
  load: { avgPlannedMinutes: number; maxPlannedMinutes: number; maxDay: string | null; budget: number; overloaded: boolean; overloadedDays: string[] };
  tomorrow: { day: string; items: { name: string; startTime: string | null; durationMinutes: number; priority: string }[]; minutes: number };
  bestTimeOfDay: 'morning' | 'afternoon' | 'evening' | null;
  weakestWeekday: string | null;
  strongestWeekday: string | null;
  minutesByCategory: Partial<Record<Category, number>>;
  thisMonth: { completions: number; minutes: number };
  lastMonth: { completions: number; minutes: number };
  avgSleep: number | null;
  goalsWithoutActivities: { title: string; category: Category }[];
}

export type RecommendationAction =
  | { type: 'update_activity'; activityId: string; patch: { durationMinutes?: number; frequency?: Frequency; daysOfWeek?: number[] } }
  | { type: 'create_activity'; activity: { name: string; category: Category; frequency: Frequency; daysOfWeek: number[]; durationMinutes: number; priority: 'low' | 'medium' | 'high' } }
  | { type: 'none' };

export interface Recommendation {
  kind: 'shorten' | 'reduce_frequency' | 'rest' | 'add_activity' | 'celebrate' | 'reschedule';
  title: string;
  rationale: string;
  action: RecommendationAction;
}

const WINDOW = 14;

function rate(done: number, scheduled: number): number | null {
  return scheduled === 0 ? null : done / scheduled;
}

export function analyze(input: AnalysisInput): Analysis {
  const from = addDays(input.today, -(WINDOW - 1));
  const doneByActivity = new Map<string, Set<string>>();
  for (const c of input.completions) {
    if (!doneByActivity.has(c.activityId)) doneByActivity.set(c.activityId, new Set());
    doneByActivity.get(c.activityId)!.add(c.day);
  }

  let scheduled = 0;
  let completed = 0;
  const weekdaySched = new Array(7).fill(0) as number[];
  const weekdayDone = new Array(7).fill(0) as number[];
  const lastWeek = { s: 0, d: 0 };
  const prevWeek = { s: 0, d: 0 };
  const perActivity: ActivityInsight[] = [];

  for (const a of input.activities) {
    const done = doneByActivity.get(a.id) ?? new Set<string>();
    const occ = a.frequency === 'once' ? [] : occurrencesBetween(a, from, input.today);
    let s = 0;
    let d = 0;
    const missed = new Map<number, number>();
    for (const day of occ) {
      // Today only counts if it is already done (the day isn't over yet).
      const isDone = done.has(day);
      if (day === input.today && !isDone) continue;
      s++;
      const dow = dayOfWeek(day);
      weekdaySched[dow]!++;
      const recent = day > addDays(input.today, -7);
      if (recent) lastWeek.s++;
      else prevWeek.s++;
      if (isDone) {
        d++;
        weekdayDone[dow]!++;
        if (recent) lastWeek.d++;
        else prevWeek.d++;
      } else missed.set(dow, (missed.get(dow) ?? 0) + 1);
    }
    scheduled += s;
    completed += d;
    const r = rate(d, s);
    const status: ActivityInsight['status'] = s < 3 ? 'new' : r! < 0.5 ? 'struggling' : r! >= 0.85 ? 'thriving' : 'steady';
    perActivity.push({
      id: a.id,
      name: a.name,
      category: a.category,
      scheduled: s,
      completed: d,
      rate: r,
      missedWeekdays: [...missed.entries()].sort((x, y) => y[1] - x[1]).filter(([, n]) => n >= 2).map(([dow]) => WEEKDAYS[dow]!),
      status,
    });
  }

  // Planned load for the next 7 days.
  const planned: Record<string, number> = {};
  for (let i = 0; i < 7; i++) planned[addDays(input.today, i)] = 0;
  for (const a of input.activities) {
    for (const day of occurrencesBetween(a, input.today, addDays(input.today, 6))) planned[day] = (planned[day] ?? 0) + a.durationMinutes;
  }
  const loads = Object.entries(planned);
  const maxEntry = loads.reduce<[string, number] | null>((m, e) => (!m || e[1] > m[1] ? e : m), null);
  const avgPlanned = loads.reduce((s, [, v]) => s + v, 0) / Math.max(1, loads.length);
  const overloadedDays = loads.filter(([, v]) => v > input.dailyBudgetMinutes).map(([d]) => d);

  const tomorrowDay = addDays(input.today, 1);
  const tomorrowItems = input.activities
    .filter((a) => occurrencesBetween(a, tomorrowDay, tomorrowDay).length > 0)
    .map((a) => ({ name: a.name, startTime: a.startTime, durationMinutes: a.durationMinutes, priority: a.priority }))
    .sort((x, y) => (x.startTime ?? '99').localeCompare(y.startTime ?? '99'));

  const hours = { morning: 0, afternoon: 0, evening: 0 };
  for (const c of input.completions.filter((c) => c.day >= from)) {
    if (c.hour < 12) hours.morning++;
    else if (c.hour < 17) hours.afternoon++;
    else hours.evening++;
  }
  const totalHours = hours.morning + hours.afternoon + hours.evening;
  const bestTimeOfDay = totalHours < 3 ? null : (Object.entries(hours).sort((a, b) => b[1] - a[1])[0]![0] as Analysis['bestTimeOfDay']);

  const weekdayRates = weekdaySched.map((s, i) => ({ i, s, r: s >= 2 ? weekdayDone[i]! / s : null })).filter((w) => w.r !== null);
  const sortedWd = [...weekdayRates].sort((a, b) => a.r! - b.r!);
  const weakest = sortedWd.length >= 2 && sortedWd[0]!.r! < 0.6 ? WEEKDAYS[sortedWd[0]!.i]! : null;
  const strongest = sortedWd.length >= 2 ? WEEKDAYS[sortedWd[sortedWd.length - 1]!.i]! : null;

  const minutesByCategory: Partial<Record<Category, number>> = {};
  for (const c of input.completions.filter((c) => c.day >= from)) minutesByCategory[c.category] = (minutesByCategory[c.category] ?? 0) + c.durationMinutes;

  const monthKey = input.today.slice(0, 7);
  const lastMonthKey = addDays(`${monthKey}-01`, -1).slice(0, 7);
  const monthAgg = (key: string) => {
    const list = input.completions.filter((c) => c.day.startsWith(key));
    return { completions: list.length, minutes: list.reduce((s, c) => s + c.durationMinutes, 0) };
  };

  const activeCats = new Set(input.activities.map((a) => a.category));

  return {
    windowDays: WINDOW,
    overall: { scheduled, completed, rate: rate(completed, scheduled) },
    lastWeekRate: rate(lastWeek.d, lastWeek.s),
    prevWeekRate: rate(prevWeek.d, prevWeek.s),
    perActivity,
    load: {
      avgPlannedMinutes: Math.round(avgPlanned),
      maxPlannedMinutes: maxEntry?.[1] ?? 0,
      maxDay: maxEntry && maxEntry[1] > 0 ? maxEntry[0] : null,
      budget: input.dailyBudgetMinutes,
      overloaded: overloadedDays.length > 0 || avgPlanned > input.dailyBudgetMinutes * 0.85,
      overloadedDays,
    },
    tomorrow: { day: tomorrowDay, items: tomorrowItems, minutes: tomorrowItems.reduce((s, i) => s + i.durationMinutes, 0) },
    bestTimeOfDay,
    weakestWeekday: weakest,
    strongestWeekday: strongest,
    minutesByCategory,
    thisMonth: monthAgg(monthKey),
    lastMonth: monthAgg(lastMonthKey),
    avgSleep: input.sleepHours.length ? input.sleepHours.reduce((a, b) => a + b, 0) / input.sleepHours.length : null,
    goalsWithoutActivities: input.goals.filter((g) => !activeCats.has(g.category)),
  };
}

const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`);
const round5 = (n: number) => Math.max(10, Math.round(n / 5) * 5);

/** Turn an analysis into concrete, approvable suggestions. */
export function recommend(an: Analysis, activities: ActivitySnapshot[]): Recommendation[] {
  const recs: Recommendation[] = [];
  const byId = new Map(activities.map((a) => [a.id, a]));

  for (const ins of an.perActivity.filter((p) => p.status === 'struggling')) {
    const a = byId.get(ins.id);
    if (!a) continue;
    if (a.durationMinutes >= 30) {
      const shorter = round5(a.durationMinutes * 0.6);
      recs.push({
        kind: 'shorten',
        title: `Shorten “${a.name}” to ${shorter} minutes`,
        rationale: `You completed ${ins.completed} of ${ins.scheduled} scheduled sessions (${pct(ins.rate)}) in the last ${an.windowDays} days. A shorter session that you actually do builds the habit faster than a long one you skip.`,
        action: { type: 'update_activity', activityId: a.id, patch: { durationMinutes: shorter } },
      });
    } else if (a.frequency === 'daily') {
      const missed = new Set(ins.missedWeekdays.map((w) => WEEKDAYS.indexOf(w)));
      const keep = [1, 2, 3, 4, 5, 6, 0].filter((d) => !missed.has(d)).slice(0, 3);
      const days = keep.length === 3 ? keep.sort() : [1, 3, 5];
      recs.push({
        kind: 'reduce_frequency',
        title: `Make “${a.name}” 3 days a week`,
        rationale: `Daily is proving hard (${pct(ins.rate)} completion${ins.missedWeekdays.length ? `, most often missed on ${ins.missedWeekdays.join(' and ')}` : ''}). Three fixed days — ${days.map((d) => WEEKDAYS[d]).join(', ')} — keeps the routine without the pressure.`,
        action: { type: 'update_activity', activityId: a.id, patch: { frequency: 'weekly', daysOfWeek: days } },
      });
    }
  }

  if (an.load.overloaded) {
    const lowest = activities
      .filter((a) => a.frequency === 'daily')
      .sort((x, y) => ({ low: 0, medium: 1, high: 2 })[x.priority] - ({ low: 0, medium: 1, high: 2 })[y.priority] || y.durationMinutes - x.durationMinutes)[0];
    recs.push({
      kind: 'rest',
      title: 'Leave room to rest',
      rationale: `Your next week averages ${an.load.avgPlannedMinutes} planned minutes a day against a ${an.load.budget}-minute budget${an.load.overloadedDays.length ? `, and ${an.load.overloadedDays.length} day(s) go over it` : ''}. Overfull days are the most common reason routines break.${lowest ? ` Your lowest-priority daily item is “${lowest.name}”.` : ''}`,
      action: lowest ? { type: 'update_activity', activityId: lowest.id, patch: { frequency: 'weekly', daysOfWeek: [1, 3, 5] } } : { type: 'none' },
    });
  }

  for (const g of an.goalsWithoutActivities.slice(0, 2)) {
    const info = CATEGORY_INFO[g.category];
    const duration = g.category === 'fitness' ? 30 : g.category === 'reading' ? 20 : 25;
    recs.push({
      kind: 'add_activity',
      title: `Start small on “${g.title}”`,
      rationale: `You set this as a goal, but there’s no ${info.label.toLowerCase()} activity yet. Three ${duration}-minute sessions a week is a realistic starting point you can grow later.`,
      action: {
        type: 'create_activity',
        activity: { name: `${info.label}: ${g.title}`.slice(0, 80), category: g.category, frequency: 'weekly', daysOfWeek: [1, 3, 5], durationMinutes: duration, priority: 'medium' },
      },
    });
  }

  for (const ins of an.perActivity.filter((p) => p.status === 'thriving').slice(0, 1)) {
    recs.push({
      kind: 'celebrate',
      title: `“${ins.name}” is going really well`,
      rationale: `${ins.completed} of ${ins.scheduled} sessions done (${pct(ins.rate)}). Keep it exactly as it is — consistency matters more than intensity.`,
      action: { type: 'none' },
    });
  }
  return recs;
}

// ---------------------------------------------------------------------------
// Conversational responses (deterministic)
// ---------------------------------------------------------------------------

export type Intent = 'study' | 'exercise' | 'routine' | 'tomorrow' | 'trend' | 'reflection' | 'sleep' | 'general';

export function detectIntent(message: string): Intent {
  const m = message.toLowerCase();
  if (/\b(reflect|reflection|recap|this week)\b/.test(m)) return 'reflection';
  if (/\b(tomorrow|manageable|overwhelm|too much|plan my)\b/.test(m)) return 'tomorrow';
  if (/\b(month|changed|trend|productiv|progress)\b/.test(m)) return 'trend';
  if (/\b(exercis|workout|gym|run|fitness|walk)\w*/.test(m)) return 'exercise';
  if (/\b(sleep|tired|bed)\w*/.test(m)) return 'sleep';
  if (/\b(why|missing|miss|routine|morning|evening|keep failing)\w*/.test(m)) return 'routine';
  if (/\b(study|studying|revise|exam|homework|focus|consisten)\w*/.test(m)) return 'study';
  return 'general';
}

export function respond(intent: Intent, an: Analysis, recs: Recommendation[], name: string): string {
  const lines: string[] = [];
  const struggling = an.perActivity.filter((p) => p.status === 'struggling');
  const study = an.perActivity.filter((p) => p.category === 'academics');
  const fitness = an.perActivity.filter((p) => p.category === 'fitness');

  if (an.perActivity.length === 0) {
    return `Hi ${name}! You don’t have any activities yet, so I don’t have patterns to look at. A good start is one small routine you can do almost every day — for example a 25-minute study block or a 10-minute stretch. Add it under My Activities and I’ll start tracking how it goes.`;
  }

  switch (intent) {
    case 'study': {
      if (study.length === 0) {
        lines.push('You don’t have a study activity yet. I’d start with one 25-minute focused session on weekdays — 25 minutes is also the minimum that counts as focused study and grows your bookshelf.');
      } else {
        for (const s of study) lines.push(`• “${s.name}”: ${s.completed} of ${s.scheduled} sessions in the last ${an.windowDays} days (${pct(s.rate)})${s.missedWeekdays.length ? `, most often missed on ${s.missedWeekdays.join(' and ')}` : ''}.`);
        if (an.bestTimeOfDay) lines.push(`You complete most things in the ${an.bestTimeOfDay}, so scheduling study then gives it the best chance.`);
      }
      break;
    }
    case 'exercise': {
      if (fitness.length === 0) {
        lines.push('There’s no fitness activity yet. Three 30-minute sessions on Monday, Wednesday and Friday is a realistic way to start, with rest days in between.');
      } else {
        for (const f of fitness) lines.push(`• “${f.name}”: ${f.completed}/${f.scheduled} (${pct(f.rate)}) over the last ${an.windowDays} days.`);
      }
      break;
    }
    case 'routine': {
      if (struggling.length === 0) lines.push(`None of your routines are below 50% right now — overall you completed ${pct(an.overall.rate)} of scheduled sessions in the last ${an.windowDays} days.`);
      for (const s of struggling) lines.push(`• “${s.name}” is at ${pct(s.rate)}${s.missedWeekdays.length ? ` and is mostly missed on ${s.missedWeekdays.join(' and ')}` : ''}.`);
      if (an.weakestWeekday) lines.push(`${an.weakestWeekday} is your hardest day overall${an.strongestWeekday ? `, ${an.strongestWeekday} your strongest` : ''}.`);
      if (an.bestTimeOfDay) lines.push(`Most of your completions are logged in the ${an.bestTimeOfDay}. If a routine is planned for a different part of the day, moving it can help.`);
      if (an.load.overloaded) lines.push(`Your plan is also quite full (${an.load.avgPlannedMinutes} min/day on average vs a ${an.load.budget}-minute budget), which makes it easy to drop things.`);
      break;
    }
    case 'tomorrow': {
      const t = an.tomorrow;
      if (t.items.length === 0) lines.push('Nothing is scheduled for tomorrow yet — a free day is a fine thing to have.');
      else {
        lines.push(`Tomorrow you have ${t.items.length} item(s), about ${t.minutes} minutes in total (budget ${an.load.budget}):`);
        for (const i of t.items) lines.push(`• ${i.startTime ?? 'any time'} — ${i.name} (${i.durationMinutes} min, ${i.priority} priority)`);
        if (t.minutes > an.load.budget) lines.push('That’s over your budget. I’d move the lowest-priority item to another day.');
        else if (t.items.length > 4) lines.push('That’s a lot of separate items. Doing the high-priority one first takes the pressure off the rest.');
        else lines.push('That looks manageable. Start with the high-priority item and leave short breaks between sessions.');
      }
      break;
    }
    case 'trend': {
      const tm = an.thisMonth;
      const lm = an.lastMonth;
      lines.push(`This month: ${tm.completions} completions, ${tm.minutes} minutes. Last month: ${lm.completions} completions, ${lm.minutes} minutes.`);
      if (an.lastWeekRate !== null && an.prevWeekRate !== null) {
        const delta = Math.round((an.lastWeekRate - an.prevWeekRate) * 100);
        lines.push(`Your completion rate was ${pct(an.lastWeekRate)} over the last 7 days vs ${pct(an.prevWeekRate)} the week before (${delta >= 0 ? '+' : ''}${delta} points).`);
      }
      const top = Object.entries(an.minutesByCategory).sort((a, b) => b[1] - a[1])[0];
      if (top) lines.push(`Most of your time recently went to ${CATEGORY_INFO[top[0] as Category].label.toLowerCase()} (${top[1]} minutes in ${an.windowDays} days).`);
      break;
    }
    case 'sleep': {
      if (an.avgSleep === null) lines.push('You haven’t logged sleep recently. Logging it each morning (from the bed in your room) lets me spot patterns.');
      else lines.push(`Your average logged sleep is ${an.avgSleep.toFixed(1)} hours. ${an.avgSleep < 7 ? 'That’s under the 7-hour mark — a fixed wind-down time 30 minutes before bed is the simplest lever.' : 'That’s in a healthy range — nice.'}`);
      break;
    }
    case 'reflection':
      return weeklyReflection(an, name);
    case 'general': {
      lines.push(`Over the last ${an.windowDays} days you completed ${an.overall.completed} of ${an.overall.scheduled} scheduled sessions (${pct(an.overall.rate)}).`);
      const thriving = an.perActivity.filter((p) => p.status === 'thriving');
      if (thriving.length) lines.push(`Going well: ${thriving.map((t) => `“${t.name}”`).join(', ')}.`);
      if (struggling.length) lines.push(`Could use a tweak: ${struggling.map((t) => `“${t.name}”`).join(', ')}.`);
      break;
    }
  }

  const actionable = recs.filter((r) => r.action.type !== 'none');
  if (actionable.length) lines.push('', `I’ve added ${actionable.length} suggestion(s) below. Nothing changes unless you accept it.`);
  return lines.join('\n');
}

export function weeklyReflection(an: Analysis, name: string): string {
  const lines = [`Weekly reflection for ${name}`, ''];
  lines.push(`Completion: ${pct(an.lastWeekRate)} of scheduled sessions in the last 7 days${an.prevWeekRate !== null ? ` (previous week ${pct(an.prevWeekRate)})` : ''}.`);
  const wins = an.perActivity.filter((p) => p.status === 'thriving').map((p) => p.name);
  const hard = an.perActivity.filter((p) => p.status === 'struggling').map((p) => p.name);
  if (wins.length) lines.push(`What went well: ${wins.join(', ')}.`);
  if (hard.length) lines.push(`What was hard: ${hard.join(', ')}.`);
  if (an.weakestWeekday) lines.push(`Toughest day: ${an.weakestWeekday}.`);
  if (an.avgSleep !== null) lines.push(`Average sleep: ${an.avgSleep.toFixed(1)} h.`);
  lines.push('', hard.length ? 'One idea for next week: make the hardest routine smaller rather than skipping it.' : 'One idea for next week: keep the same plan — it’s working.');
  lines.push('Question to journal on: what made the good days good?');
  return lines.join('\n');
}
