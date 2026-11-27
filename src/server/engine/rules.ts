import { CATEGORY_INFO, XP_CONFIG, sessionXp, type Stats } from '../../shared/catalog.ts';
import { emit, type AnyEvent, type Effect, type EventType } from './events.ts';

export interface RuleContext {
  /** Stats snapshot taken before this event's effects are applied. */
  stats: Readonly<Stats>;
}

/**
 * A rule is pure: given an event and a read-only context it either does not match,
 * or returns a list of effects. The processor decides how effects hit the database.
 */
export interface Rule {
  id: string;
  version: number;
  description: string;
  triggers: readonly EventType[];
  when?: (event: AnyEvent, ctx: RuleContext) => boolean;
  then: (event: AnyEvent, ctx: RuleContext) => Effect[];
}

/** Helper so each rule gets payload narrowing for its single trigger type. */
function on<K extends EventType>(
  trigger: K,
  def: Omit<Rule, 'triggers' | 'when' | 'then'> & {
    when?: (event: Extract<AnyEvent, { type: K }>, ctx: RuleContext) => boolean;
    then: (event: Extract<AnyEvent, { type: K }>, ctx: RuleContext) => Effect[];
  },
): Rule {
  return {
    id: def.id,
    version: def.version,
    description: def.description,
    triggers: [trigger],
    when: def.when ? (e, c) => e.type === trigger && def.when!(e as Extract<AnyEvent, { type: K }>, c) : (e) => e.type === trigger,
    then: (e, c) => def.then(e as Extract<AnyEvent, { type: K }>, c),
  };
}

// ---------------------------------------------------------------------------
// Rule 0 — classify completions into specialised session events
// ---------------------------------------------------------------------------

const classifyCompletion = on('ACTIVITY_COMPLETED', {
  id: 'classify_completion',
  version: 1,
  description:
    'Records the completion in general stats and emits a category-specific session event (study sessions must be at least 25 minutes).',
  then: (e) => {
    const p = e.payload;
    const effects: Effect[] = [
      { type: 'INCREMENT_STAT', stat: 'total_completions', by: 1 },
      { type: 'MARK_DAY', stat: 'active_days', day: p.day },
    ];
    const session = { activityId: p.activityId, durationMinutes: p.durationMinutes, day: p.day };
    if (p.category === 'academics' && p.durationMinutes >= XP_CONFIG.studyMinMinutes) {
      effects.push(emit('STUDY_SESSION_COMPLETED', session));
    } else if (p.category === 'reading') {
      effects.push(emit('READING_SESSION_COMPLETED', session));
    } else if (p.category === 'fitness') {
      effects.push(emit('FITNESS_SESSION_COMPLETED', session));
    } else if (p.category === 'creativity') {
      effects.push(emit('CREATIVE_SESSION_COMPLETED', session));
    }
    return effects;
  },
});

// ---------------------------------------------------------------------------
// Rule — base XP for completions that have no specialised session rule
// ---------------------------------------------------------------------------

const SPECIALISED = new Set(['reading', 'fitness', 'creativity']);

const baseCompletionXp = on('ACTIVITY_COMPLETED', {
  id: 'base_completion_xp',
  version: 1,
  description:
    'Awards XP to the category’s track for completions not covered by a session rule. Short academic sessions (< 25 min) earn half XP.',
  when: (e) =>
    !SPECIALISED.has(e.payload.category) &&
    !(e.payload.category === 'academics' && e.payload.durationMinutes >= XP_CONFIG.studyMinMinutes),
  then: (e) => {
    const p = e.payload;
    const track = CATEGORY_INFO[p.category].track;
    const short = p.category === 'academics';
    const amount = Math.round(sessionXp(p.durationMinutes) * (short ? XP_CONFIG.shortSessionMultiplier : 1));
    return [{ type: 'AWARD_XP', track, amount, reason: `Completed “${p.name}”` }];
  },
});

// ---------------------------------------------------------------------------
// RULE 1 — Study progression
// ---------------------------------------------------------------------------

const studyProgression = on('STUDY_SESSION_COMPLETED', {
  id: 'study_progression',
  version: 1,
  description: 'Focused study (academics, ≥ 25 min): academic XP, study minutes/sessions, distinct study days.',
  then: (e) => [
    { type: 'AWARD_XP', track: 'academic', amount: sessionXp(e.payload.durationMinutes), reason: `Focused study (${e.payload.durationMinutes} min)` },
    { type: 'INCREMENT_STAT', stat: 'study_minutes', by: e.payload.durationMinutes },
    { type: 'INCREMENT_STAT', stat: 'study_sessions', by: 1 },
    { type: 'MARK_DAY', stat: 'study_days', day: e.payload.day },
    { type: 'MARK_DAY', stat: 'learning_days', day: e.payload.day },
  ],
});

// ---------------------------------------------------------------------------
// RULE 2 — Exercise progression
// ---------------------------------------------------------------------------

const fitnessProgression = on('FITNESS_SESSION_COMPLETED', {
  id: 'fitness_progression',
  version: 1,
  description: 'Workouts: fitness XP, exercise minutes/sessions, distinct exercise days.',
  then: (e) => [
    { type: 'AWARD_XP', track: 'fitness', amount: sessionXp(e.payload.durationMinutes), reason: `Workout (${e.payload.durationMinutes} min)` },
    { type: 'INCREMENT_STAT', stat: 'fitness_minutes', by: e.payload.durationMinutes },
    { type: 'INCREMENT_STAT', stat: 'fitness_sessions', by: 1 },
    { type: 'MARK_DAY', stat: 'fitness_days', day: e.payload.day },
  ],
});

// ---------------------------------------------------------------------------
// RULE 3 — Consistency progression
// ---------------------------------------------------------------------------

const consistencyProgression = on('ACTIVITY_COMPLETED', {
  id: 'consistency_progression',
  version: 1,
  description:
    'Completing a scheduled occurrence of a recurring activity: consistency XP (+ streak bonus), routine days, best streak, and a streak event.',
  when: (e) => e.payload.recurring,
  then: (e) => {
    const p = e.payload;
    const bonus = XP_CONFIG.consistencyBonus + Math.min(p.streak, XP_CONFIG.streakBonusCap) * XP_CONFIG.streakBonusPerDay;
    return [
      { type: 'AWARD_XP', track: 'general', amount: bonus, reason: `Kept your routine “${p.name}” (streak ${p.streak})` },
      { type: 'INCREMENT_STAT', stat: 'recurring_completions', by: 1 },
      { type: 'MARK_DAY', stat: 'consistency_days', day: p.day },
      { type: 'MAX_STAT', stat: 'best_streak', value: p.streak },
      emit('HABIT_STREAK_UPDATED', { activityId: p.activityId, streak: p.streak, day: p.day }),
    ];
  },
});

// ---------------------------------------------------------------------------
// RULE 4 — Reading progression
// ---------------------------------------------------------------------------

const readingProgression = on('READING_SESSION_COMPLETED', {
  id: 'reading_progression',
  version: 1,
  description: 'Reading sessions: academic XP, reading minutes/sessions, distinct learning days (books appear on the shelf at thresholds).',
  then: (e) => [
    { type: 'AWARD_XP', track: 'academic', amount: sessionXp(e.payload.durationMinutes), reason: `Reading (${e.payload.durationMinutes} min)` },
    { type: 'INCREMENT_STAT', stat: 'reading_minutes', by: e.payload.durationMinutes },
    { type: 'INCREMENT_STAT', stat: 'reading_sessions', by: 1 },
    { type: 'MARK_DAY', stat: 'learning_days', day: e.payload.day },
  ],
});

// ---------------------------------------------------------------------------
// RULE 5 — Sleep progression
// ---------------------------------------------------------------------------

const sleepProgression = on('SLEEP_LOGGED', {
  id: 'sleep_progression',
  version: 1,
  description: 'Sleep logs: count nights; nights of 7–9.5 h count as good nights and earn wellness XP.',
  then: (e) => {
    const good = e.payload.hours >= XP_CONFIG.goodSleepMin && e.payload.hours <= XP_CONFIG.goodSleepMax;
    const effects: Effect[] = [{ type: 'INCREMENT_STAT', stat: 'sleep_logs', by: 1 }];
    if (good) {
      effects.push(
        { type: 'INCREMENT_STAT', stat: 'good_sleep_nights', by: 1 },
        { type: 'AWARD_XP', track: 'wellness', amount: XP_CONFIG.sleepGoodNightXp, reason: `Good night of sleep (${e.payload.hours} h)`, dedupeKey: `sleep:${e.payload.night}` },
      );
    }
    return effects;
  },
});

// ---------------------------------------------------------------------------
// Additional rules
// ---------------------------------------------------------------------------

const creativeProgression = on('CREATIVE_SESSION_COMPLETED', {
  id: 'creative_progression',
  version: 1,
  description: 'Creative sessions: creativity XP, creative minutes/sessions.',
  then: (e) => [
    { type: 'AWARD_XP', track: 'creativity', amount: sessionXp(e.payload.durationMinutes), reason: `Creative session (${e.payload.durationMinutes} min)` },
    { type: 'INCREMENT_STAT', stat: 'creativity_minutes', by: e.payload.durationMinutes },
    { type: 'INCREMENT_STAT', stat: 'creativity_sessions', by: 1 },
  ],
});

const journalReflection = on('JOURNAL_ENTRY_CREATED', {
  id: 'journal_reflection',
  version: 1,
  description: 'Journal entries: count entries; the first entry each day earns a little wellness XP.',
  then: (e) => [
    { type: 'INCREMENT_STAT', stat: 'journal_entries', by: 1 },
    { type: 'AWARD_XP', track: 'wellness', amount: XP_CONFIG.journalXp, reason: 'Wrote a reflection', dedupeKey: `journal:${e.payload.day}` },
  ],
});

const achievementCounter = on('ACHIEVEMENT_UNLOCKED', {
  id: 'achievement_counter',
  version: 1,
  description: 'Counts achievements so the trophy shelf can grow.',
  then: () => [{ type: 'INCREMENT_STAT', stat: 'achievements_unlocked', by: 1 }],
});

const questReward = on('QUEST_COMPLETED', {
  id: 'quest_reward',
  version: 1,
  description: 'Completed quests award general XP once per quest.',
  then: (e) => [
    { type: 'INCREMENT_STAT', stat: 'quests_completed', by: 1 },
    {
      type: 'AWARD_XP',
      track: 'general',
      amount: e.payload.templateId.startsWith('w_') ? XP_CONFIG.weeklyQuestXp : XP_CONFIG.questXp,
      reason: `Quest complete: ${e.payload.title}`,
      dedupeKey: `quest:${e.payload.questId}`,
    },
  ],
});

/** The registry. Order matters only for readability; effects are applied per rule. */
export const RULES: Rule[] = [
  classifyCompletion,
  baseCompletionXp,
  studyProgression,
  fitnessProgression,
  consistencyProgression,
  readingProgression,
  sleepProgression,
  creativeProgression,
  journalReflection,
  achievementCounter,
  questReward,
];
