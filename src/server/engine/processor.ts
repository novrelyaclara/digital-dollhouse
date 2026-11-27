import { randomUUID } from 'node:crypto';
import {
  ACHIEVEMENTS,
  ITEM_MAP,
  MAX_DAILY_QUESTS,
  PROGRESSIONS,
  QUEST_TEMPLATES,
  STAT_KEYS,
  XP_CONFIG,
  computeObjectLevel,
  emptyStats,
  levelForXp,
  type Category,
  type StatKey,
  type Stats,
  type XpTrack,
} from '../../shared/catalog.ts';
import { isoWeekKey, localDay } from '../../shared/dates.ts';
import type { Database } from '../db/database.ts';
import { RuleEngine } from './engine.ts';
import type { AnyEvent, Effect, EventPayloads, EventType } from './events.ts';
import { RULES } from './rules.ts';

const MAX_EVENTS_PER_ROOT = 64;

export interface XpAward {
  track: XpTrack;
  amount: number;
  requested: number;
  reason: string;
}

export interface ProcessOutcome {
  event: AnyEvent;
  /** True when the idempotency key had already been processed: nothing new happened. */
  duplicate: boolean;
  derivedEvents: AnyEvent[];
  xp: XpAward[];
  upgrades: { objectKey: string; fromLevel: number; toLevel: number }[];
  achievements: { id: string; name: string; rewardItemId: string | null }[];
  itemsUnlocked: string[];
  levelUp: { from: number; to: number } | null;
  questsCompleted: { id: string; title: string }[];
}

export interface NewEvent<K extends EventType = EventType> {
  type: K;
  payload: EventPayloads[K];
  idempotencyKey: string;
}

/**
 * Impure half of the rules engine: persists events, records rule executions,
 * applies effects, and runs reconcilers (progression, achievements, levels, quests).
 *
 * Guarantees (all inside one database transaction):
 *  - an idempotency key is processed at most once per user (UNIQUE on domain_events)
 *  - a rule runs at most once per event (UNIQUE on rule_executions)
 *  - "once per X" XP awards are unique (partial UNIQUE index on xp_transactions.dedupe_key)
 *  - XP per track per day is capped, so repeated completions cannot farm XP
 */
export class EventProcessor {
  private readonly engine = new RuleEngine(RULES);

  constructor(private readonly db: Database) {}

  process<K extends EventType>(userId: string, input: NewEvent<K>): ProcessOutcome {
    return this.db.transaction(() => this.processInTx(userId, input));
  }

  private processInTx(userId: string, input: NewEvent): ProcessOutcome {
    const tz = this.timezone(userId);
    const { event: root, inserted } = this.persistEvent(userId, input, null);
    const outcome: ProcessOutcome = {
      event: root,
      duplicate: !inserted,
      derivedEvents: [],
      xp: [],
      upgrades: [],
      achievements: [],
      itemsUnlocked: [],
      levelUp: null,
      questsCompleted: [],
    };
    if (!inserted) return outcome;

    const enabled = new Set(
      this.db.all<{ id: string }>('SELECT id FROM rule_definitions WHERE enabled = 1').map((r) => r.id),
    );
    const queue: AnyEvent[] = [root];
    let processed = 0;
    while (queue.length > 0) {
      const event = queue.shift()!;
      if (++processed > MAX_EVENTS_PER_ROOT) throw new Error('Event cascade exceeded safety limit');
      const day = eventDay(event) ?? localDay(tz);

      const stats = this.loadStats(userId);
      for (const match of this.engine.evaluate(event, { stats }, enabled)) {
        const ran = this.db.run(
          'INSERT OR IGNORE INTO rule_executions (id, rule_id, event_id, user_id, effects_json, executed_at) VALUES (?, ?, ?, ?, ?, ?)',
          randomUUID(), match.ruleId, event.id, userId, JSON.stringify(match.effects), new Date().toISOString(),
        );
        if (ran.changes === 0) continue;
        match.effects.forEach((effect, index) => {
          const derived = this.applyEffect(userId, event, match.ruleId, index, effect, day, outcome);
          if (derived) queue.push(derived);
        });
      }

      // Reconcilers: derive state from stats, emitting events for anything that changed.
      queue.push(...this.reconcileQuests(userId, event, day, outcome));
      queue.push(...this.reconcileProgression(userId, event, day, outcome));
      queue.push(...this.reconcileAchievements(userId, event, day, outcome));
      queue.push(...this.reconcileLevel(userId, event, outcome));
    }
    return outcome;
  }

  // -------------------------------------------------------------------------

  private persistEvent(userId: string, input: NewEvent, causedBy: string | null): { event: AnyEvent; inserted: boolean } {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const r = this.db.run(
      'INSERT OR IGNORE INTO domain_events (id, user_id, type, payload_json, idempotency_key, caused_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, userId, input.type, JSON.stringify(input.payload), input.idempotencyKey, causedBy, createdAt,
    );
    if (r.changes === 0) {
      const existing = this.db.get<{ id: string; type: string; payload_json: string; caused_by: string | null; created_at: string }>(
        'SELECT id, type, payload_json, caused_by, created_at FROM domain_events WHERE user_id = ? AND idempotency_key = ?',
        userId, input.idempotencyKey,
      )!;
      return {
        inserted: false,
        event: {
          id: existing.id,
          userId,
          type: existing.type,
          payload: JSON.parse(existing.payload_json),
          idempotencyKey: input.idempotencyKey,
          causedBy: existing.caused_by,
          createdAt: existing.created_at,
        } as AnyEvent,
      };
    }
    return {
      inserted: true,
      event: { id, userId, type: input.type, payload: input.payload, idempotencyKey: input.idempotencyKey, causedBy, createdAt } as AnyEvent,
    };
  }

  private emitDerived(userId: string, parent: AnyEvent, input: NewEvent, outcome: ProcessOutcome): AnyEvent | null {
    const { event, inserted } = this.persistEvent(userId, input, parent.id);
    if (!inserted) return null;
    outcome.derivedEvents.push(event);
    return event;
  }

  private applyEffect(
    userId: string,
    event: AnyEvent,
    ruleId: string,
    index: number,
    effect: Effect,
    day: string,
    outcome: ProcessOutcome,
  ): AnyEvent | null {
    switch (effect.type) {
      case 'AWARD_XP': {
        if (effect.dedupeKey) {
          const exists = this.db.get('SELECT 1 FROM xp_transactions WHERE user_id = ? AND dedupe_key = ?', userId, effect.dedupeKey);
          if (exists) return null;
        }
        const used =
          this.db.get<{ s: number | null }>('SELECT SUM(amount) AS s FROM xp_transactions WHERE user_id = ? AND day = ? AND track = ?', userId, day, effect.track)
            ?.s ?? 0;
        const granted = Math.max(0, Math.min(Math.round(effect.amount), XP_CONFIG.dailyTrackCap - used));
        this.db.run(
          `INSERT INTO xp_transactions (id, user_id, track, amount, requested, reason, day, event_id, rule_id, dedupe_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          randomUUID(), userId, effect.track, granted, Math.round(effect.amount), effect.reason, day, event.id, ruleId, effect.dedupeKey ?? null, new Date().toISOString(),
        );
        this.addStat(userId, 'total_xp', granted);
        outcome.xp.push({ track: effect.track, amount: granted, requested: Math.round(effect.amount), reason: effect.reason });
        return null;
      }
      case 'INCREMENT_STAT':
        this.addStat(userId, effect.stat, effect.by);
        return null;
      case 'MAX_STAT':
        this.db.run(
          `INSERT INTO user_stats (user_id, stat, value) VALUES (?, ?, ?)
           ON CONFLICT(user_id, stat) DO UPDATE SET value = MAX(value, excluded.value)`,
          userId, effect.stat, effect.value,
        );
        return null;
      case 'MARK_DAY': {
        const r = this.db.run('INSERT OR IGNORE INTO user_stat_days (user_id, stat, day) VALUES (?, ?, ?)', userId, effect.stat, effect.day);
        if (r.changes > 0) this.addStat(userId, effect.stat, 1);
        return null;
      }
      case 'EMIT':
        return this.emitDerived(
          userId,
          event,
          { type: effect.event.type, payload: effect.event.payload, idempotencyKey: `${event.id}:${ruleId}:${index}:${effect.event.type}` } as NewEvent,
          outcome,
        );
    }
  }

  private addStat(userId: string, stat: string, by: number): void {
    if (by === 0) return;
    this.db.run(
      `INSERT INTO user_stats (user_id, stat, value) VALUES (?, ?, ?)
       ON CONFLICT(user_id, stat) DO UPDATE SET value = value + excluded.value`,
      userId, stat, by,
    );
  }

  loadStats(userId: string): Stats {
    const stats = emptyStats();
    const keys = new Set<string>(STAT_KEYS);
    for (const row of this.db.all<{ stat: string; value: number }>('SELECT stat, value FROM user_stats WHERE user_id = ?', userId)) {
      if (keys.has(row.stat)) stats[row.stat as StatKey] = row.value;
    }
    return stats;
  }

  private timezone(userId: string): string {
    return this.db.get<{ timezone: string }>('SELECT timezone FROM user_preferences WHERE user_id = ?', userId)?.timezone ?? 'UTC';
  }

  private notify(userId: string, kind: string, title: string, body: string, eventId: string): void {
    this.db.run(
      'INSERT INTO notifications (id, user_id, kind, title, body, event_id, read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
      randomUUID(), userId, kind, title, body, eventId, new Date().toISOString(),
    );
  }

  // -------------------------------------------------------------------------
  // Reconcilers
  // -------------------------------------------------------------------------

  private reconcileProgression(userId: string, parent: AnyEvent, day: string, outcome: ProcessOutcome): AnyEvent[] {
    const stats = this.loadStats(userId);
    const out: AnyEvent[] = [];
    for (const def of PROGRESSIONS) {
      const target = computeObjectLevel(def, stats);
      const current =
        this.db.get<{ level: number }>('SELECT level FROM room_object_progress WHERE user_id = ? AND object_key = ?', userId, def.objectKey)?.level ?? 1;
      if (target <= current) continue; // progression never regresses
      this.db.run(
        `INSERT INTO room_object_progress (user_id, object_key, level, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, object_key) DO UPDATE SET level = excluded.level, updated_at = excluded.updated_at`,
        userId, def.objectKey, target, new Date().toISOString(),
      );
      const ev = this.emitDerived(
        userId,
        parent,
        { type: 'ROOM_OBJECT_UPGRADED', payload: { objectKey: def.objectKey, fromLevel: current, toLevel: target, day }, idempotencyKey: `upgrade:${def.objectKey}:${target}` },
        outcome,
      );
      if (ev) {
        outcome.upgrades.push({ objectKey: def.objectKey, fromLevel: current, toLevel: target });
        this.notify(userId, 'upgrade', 'Your room changed', `${def.levelNames[target - 1]} — your ${def.objectKey.replace('_', ' ')} reached level ${target}.`, ev.id);
        out.push(ev);
      }
    }
    return out;
  }

  private reconcileAchievements(userId: string, parent: AnyEvent, day: string, outcome: ProcessOutcome): AnyEvent[] {
    const stats = this.loadStats(userId);
    const out: AnyEvent[] = [];
    for (const a of ACHIEVEMENTS) {
      if (stats[a.stat] < a.threshold) continue;
      const ins = this.db.run(
        'INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at, event_id) VALUES (?, ?, ?, ?)',
        userId, a.id, new Date().toISOString(), parent.id,
      );
      if (ins.changes === 0) continue;
      const ev = this.emitDerived(
        userId,
        parent,
        { type: 'ACHIEVEMENT_UNLOCKED', payload: { achievementId: a.id, name: a.name, rewardItemId: a.rewardItemId, day }, idempotencyKey: `achievement:${a.id}` },
        outcome,
      );
      if (!ev) continue;
      outcome.achievements.push({ id: a.id, name: a.name, rewardItemId: a.rewardItemId });
      this.notify(userId, 'achievement', `Achievement unlocked: ${a.name}`, a.description, ev.id);
      out.push(ev);
      if (a.rewardItemId && ITEM_MAP[a.rewardItemId]) {
        const got = this.db.run(
          'INSERT OR IGNORE INTO inventory (user_id, item_id, source, acquired_at, seen) VALUES (?, ?, ?, ?, 0)',
          userId, a.rewardItemId, `achievement:${a.id}`, new Date().toISOString(),
        );
        if (got.changes > 0) {
          const itemEv = this.emitDerived(
            userId,
            ev,
            { type: 'ITEM_UNLOCKED', payload: { itemId: a.rewardItemId, source: `achievement:${a.id}` }, idempotencyKey: `item:${a.rewardItemId}` },
            outcome,
          );
          if (itemEv) {
            outcome.itemsUnlocked.push(a.rewardItemId);
            this.notify(userId, 'item', `New item: ${ITEM_MAP[a.rewardItemId]!.name}`, ITEM_MAP[a.rewardItemId]!.description, itemEv.id);
            out.push(itemEv);
          }
        }
      }
    }
    return out;
  }

  private reconcileLevel(userId: string, parent: AnyEvent, outcome: ProcessOutcome): AnyEvent[] {
    const total = this.loadStats(userId).total_xp;
    const target = levelForXp(total);
    const current = this.db.get<{ value: number }>("SELECT value FROM user_stats WHERE user_id = ? AND stat = 'level'", userId)?.value ?? 1;
    if (target <= current) return [];
    this.db.run(
      `INSERT INTO user_stats (user_id, stat, value) VALUES (?, 'level', ?)
       ON CONFLICT(user_id, stat) DO UPDATE SET value = excluded.value`,
      userId, target,
    );
    const ev = this.emitDerived(userId, parent, { type: 'LEVEL_UP', payload: { from: current, to: target }, idempotencyKey: `level:${target}` }, outcome);
    if (!ev) return [];
    outcome.levelUp = { from: outcome.levelUp?.from ?? current, to: target };
    this.notify(userId, 'level', `Level ${target}!`, `You reached level ${target}.`, ev.id);
    return [ev];
  }

  private reconcileQuests(userId: string, event: AnyEvent, day: string, outcome: ProcessOutcome): AnyEvent[] {
    const relevant = QUEST_TEMPLATES.filter((t) => t.eventType === event.type);
    if (relevant.length === 0) return [];
    ensureQuests(this.db, userId, day);
    const out: AnyEvent[] = [];
    const periodKeys = { day, week: isoWeekKey(day) };
    for (const t of relevant) {
      const q = this.db.get<{ id: string; progress: number; target: number; completed_at: string | null }>(
        'SELECT id, progress, target, completed_at FROM quests WHERE user_id = ? AND template_id = ? AND period_key = ?',
        userId, t.id, periodKeys[t.period],
      );
      if (!q || q.completed_at) continue;
      const by = t.measure === 'count' ? 1 : Number((event.payload as { durationMinutes?: number }).durationMinutes ?? 0);
      const progress = Math.min(q.target, q.progress + by);
      const done = progress >= q.target;
      this.db.run('UPDATE quests SET progress = ?, completed_at = ? WHERE id = ?', progress, done ? new Date().toISOString() : null, q.id);
      if (done) {
        const ev = this.emitDerived(userId, event, { type: 'QUEST_COMPLETED', payload: { questId: q.id, templateId: t.id, title: t.title, day }, idempotencyKey: `quest:${q.id}` }, outcome);
        if (ev) {
          outcome.questsCompleted.push({ id: q.id, title: t.title });
          out.push(ev);
        }
      }
    }
    return out;
  }
}

function eventDay(e: AnyEvent): string | null {
  const p = e.payload as { day?: unknown };
  return typeof p.day === 'string' ? p.day : null;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Create the day's quests (and the week's) if they do not exist yet. Selection is
 * deterministic per user and day, respects disabled quests, and only offers quests for
 * categories the user actually has activities in.
 */
export function ensureQuests(db: Database, userId: string, day: string): void {
  const week = isoWeekKey(day);
  const existingDaily = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM quests WHERE user_id = ? AND period_key = ?", userId, day)?.n ?? 0;
  const existingWeekly = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM quests WHERE user_id = ? AND period_key = ?", userId, week)?.n ?? 0;
  if (existingDaily > 0 && existingWeekly > 0) return;

  const disabled = new Set<string>(
    JSON.parse(db.get<{ d: string }>('SELECT disabled_quests_json AS d FROM user_preferences WHERE user_id = ?', userId)?.d ?? '[]'),
  );
  const cats = new Set(
    db.all<{ category: Category }>('SELECT DISTINCT category FROM activities WHERE user_id = ? AND archived = 0', userId).map((r) => r.category),
  );
  const eligible = QUEST_TEMPLATES.filter(
    (t) => !disabled.has(t.id) && (t.requiresCategories.length === 0 || t.requiresCategories.some((c) => cats.has(c))),
  );
  const insert = (templateId: string, periodKey: string, target: number) =>
    db.run('INSERT OR IGNORE INTO quests (id, user_id, template_id, period_key, progress, target) VALUES (?, ?, ?, ?, 0, ?)', randomUUID(), userId, templateId, periodKey, target);

  if (existingDaily === 0) {
    const daily = eligible
      .filter((t) => t.period === 'day')
      .sort((a, b) => {
        // Category-specific quests first (they reflect the user's routines), then a stable shuffle.
        const spec = Number(b.requiresCategories.length > 0) - Number(a.requiresCategories.length > 0);
        return spec !== 0 ? spec : hash(`${userId}:${day}:${a.id}`) - hash(`${userId}:${day}:${b.id}`);
      })
      .slice(0, MAX_DAILY_QUESTS);
    for (const t of daily) insert(t.id, day, t.target);
  }
  if (existingWeekly === 0) {
    for (const t of eligible.filter((q) => q.period === 'week')) insert(t.id, week, t.target);
  }
}
