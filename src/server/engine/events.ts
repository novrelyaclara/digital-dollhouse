import type { Category, StatKey, XpTrack } from '../../shared/catalog.ts';

/** Every domain event type in the system. Events are persisted in domain_events. */
export const EVENT_TYPES = [
  'ACTIVITY_CREATED',
  'ACTIVITY_UPDATED',
  'ACTIVITY_DELETED',
  'ACTIVITY_COMPLETED',
  'STUDY_SESSION_COMPLETED',
  'READING_SESSION_COMPLETED',
  'FITNESS_SESSION_COMPLETED',
  'CREATIVE_SESSION_COMPLETED',
  'SLEEP_LOGGED',
  'JOURNAL_ENTRY_CREATED',
  'HABIT_STREAK_UPDATED',
  'ACHIEVEMENT_UNLOCKED',
  'ITEM_UNLOCKED',
  'ROOM_OBJECT_UPGRADED',
  'LEVEL_UP',
  'QUEST_COMPLETED',
  'REWARD_CLAIMED',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

interface SessionPayload {
  activityId: string;
  durationMinutes: number;
  day: string;
}

export interface EventPayloads {
  ACTIVITY_CREATED: { activityId: string; name: string; category: Category };
  ACTIVITY_UPDATED: { activityId: string; name: string; category: Category };
  ACTIVITY_DELETED: { activityId: string; name: string; category: Category };
  ACTIVITY_COMPLETED: {
    activityId: string;
    completionId: string;
    name: string;
    category: Category;
    durationMinutes: number;
    recurring: boolean;
    occurrenceKey: string;
    day: string;
    /** Streak for this activity after this completion (0 for one-time activities). */
    streak: number;
  };
  STUDY_SESSION_COMPLETED: SessionPayload;
  READING_SESSION_COMPLETED: SessionPayload;
  FITNESS_SESSION_COMPLETED: SessionPayload;
  CREATIVE_SESSION_COMPLETED: SessionPayload;
  SLEEP_LOGGED: { sleepLogId: string; night: string; hours: number; day: string };
  JOURNAL_ENTRY_CREATED: { entryId: string; day: string };
  HABIT_STREAK_UPDATED: { activityId: string; streak: number; day: string };
  ACHIEVEMENT_UNLOCKED: { achievementId: string; name: string; rewardItemId: string | null; day: string };
  ITEM_UNLOCKED: { itemId: string; source: string };
  ROOM_OBJECT_UPGRADED: { objectKey: string; fromLevel: number; toLevel: number; day: string };
  LEVEL_UP: { from: number; to: number };
  QUEST_COMPLETED: { questId: string; templateId: string; title: string; day: string };
  REWARD_CLAIMED: { itemId: string };
}

export interface DomainEvent<T extends EventType = EventType> {
  id: string;
  userId: string;
  type: T;
  payload: EventPayloads[T];
  idempotencyKey: string;
  causedBy: string | null;
  createdAt: string;
}

/** Discriminated union: narrowing on `type` narrows `payload`. */
export type AnyEvent = { [K in EventType]: DomainEvent<K> }[EventType];

/** Side-effect descriptions produced by rules. Rules never touch the database. */
export type Effect =
  | { type: 'AWARD_XP'; track: XpTrack; amount: number; reason: string; dedupeKey?: string }
  | { type: 'INCREMENT_STAT'; stat: StatKey; by: number }
  | { type: 'MAX_STAT'; stat: StatKey; value: number }
  /** Marks `day` for `stat`; the stat increments by 1 only the first time a day is marked. */
  | { type: 'MARK_DAY'; stat: StatKey; day: string }
  | { type: 'EMIT'; event: { [K in EventType]: { type: K; payload: EventPayloads[K] } }[EventType] };

export function emit<K extends EventType>(type: K, payload: EventPayloads[K]): Effect {
  return { type: 'EMIT', event: { type, payload } as Extract<Effect, { type: 'EMIT' }>['event'] };
}
