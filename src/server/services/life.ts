import { randomUUID } from 'node:crypto';
import {
  ACHIEVEMENTS,
  ITEMS,
  QUEST_TEMPLATES,
  TRACK_INFO,
  XP_TRACKS,
  levelForXp,
  xpForLevel,
  type XpTrack,
} from '../../shared/catalog.ts';
import { addDays, diffDays, isValidDay, isoWeekKey, localDay } from '../../shared/dates.ts';
import type { Database } from '../db/database.ts';
import { EventProcessor, ensureQuests, type ProcessOutcome } from '../engine/processor.ts';
import { HttpError, notFound } from '../http/router.ts';

/** Sleep, journal, quests, progress summary, collections and notifications. */
export class LifeService {
  private readonly processor: EventProcessor;

  constructor(private readonly db: Database) {
    this.processor = new EventProcessor(db);
  }

  private today(userId: string): string {
    return localDay(this.db.get<{ timezone: string }>('SELECT timezone FROM user_preferences WHERE user_id = ?', userId)?.timezone ?? 'UTC');
  }

  // --- Sleep -----------------------------------------------------------------

  logSleep(userId: string, input: { night: string; hours: number; bedtime?: string | null; quality?: number | null }): { id: string; outcome: ProcessOutcome } {
    const today = this.today(userId);
    if (!isValidDay(input.night)) throw new HttpError(400, 'BAD_DAY', 'Invalid date');
    if (input.night > today) throw new HttpError(422, 'FUTURE', 'You can’t log a night that hasn’t happened');
    if (diffDays(today, input.night) > 7) throw new HttpError(422, 'TOO_OLD', 'Sleep can be logged up to 7 days back');
    return this.db.transaction(() => {
      const exists = this.db.get('SELECT 1 FROM sleep_logs WHERE user_id = ? AND night = ?', userId, input.night);
      if (exists) throw new HttpError(409, 'ALREADY_LOGGED', 'You already logged sleep for that night');
      const id = randomUUID();
      this.db.run(
        'INSERT INTO sleep_logs (id, user_id, night, hours, bedtime, quality, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id, userId, input.night, input.hours, input.bedtime ?? null, input.quality ?? null, new Date().toISOString(),
      );
      const outcome = this.processor.process(userId, {
        type: 'SLEEP_LOGGED',
        payload: { sleepLogId: id, night: input.night, hours: input.hours, day: addDays(input.night, 1) },
        idempotencyKey: `sleep:${input.night}`,
      });
      return { id, outcome };
    });
  }

  listSleep(userId: string, limit = 30) {
    return this.db
      .all<{ id: string; night: string; hours: number; bedtime: string | null; quality: number | null }>(
        'SELECT id, night, hours, bedtime, quality FROM sleep_logs WHERE user_id = ? ORDER BY night DESC LIMIT ?',
        userId, limit,
      );
  }

  // --- Journal ---------------------------------------------------------------

  addJournal(userId: string, input: { body: string; mood?: number | null }): { id: string; outcome: ProcessOutcome } {
    const day = this.today(userId);
    return this.db.transaction(() => {
      const id = randomUUID();
      this.db.run('INSERT INTO journal_entries (id, user_id, day, mood, body, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, userId, day, input.mood ?? null, input.body, new Date().toISOString());
      const outcome = this.processor.process(userId, { type: 'JOURNAL_ENTRY_CREATED', payload: { entryId: id, day }, idempotencyKey: `journal:${id}` });
      return { id, outcome };
    });
  }

  listJournal(userId: string, limit = 50) {
    return this.db.all<{ id: string; day: string; mood: number | null; body: string; created_at: string }>(
      'SELECT id, day, mood, body, created_at FROM journal_entries WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
      userId, limit,
    );
  }

  deleteJournal(userId: string, id: string): void {
    // Entries can be deleted for privacy; the reflection already counted toward progress stays counted.
    const r = this.db.run('DELETE FROM journal_entries WHERE id = ? AND user_id = ?', id, userId);
    if (r.changes === 0) throw notFound('Journal entry');
  }

  // --- Quests ----------------------------------------------------------------

  quests(userId: string) {
    const day = this.today(userId);
    this.db.transaction(() => ensureQuests(this.db, userId, day));
    const disabled = new Set<string>(JSON.parse(this.db.get<{ d: string }>('SELECT disabled_quests_json AS d FROM user_preferences WHERE user_id = ?', userId)!.d));
    const rows = this.db.all<{ id: string; template_id: string; period_key: string; progress: number; target: number; completed_at: string | null }>(
      'SELECT * FROM quests WHERE user_id = ? AND period_key IN (?, ?) ORDER BY period_key DESC',
      userId, day, isoWeekKey(day),
    );
    return {
      active: rows
        .filter((r) => !disabled.has(r.template_id))
        .map((r) => {
          const t = QUEST_TEMPLATES.find((q) => q.id === r.template_id)!;
          return { id: r.id, templateId: r.template_id, title: t.title, period: t.period, progress: r.progress, target: r.target, measure: t.measure, completed: !!r.completed_at };
        }),
      templates: QUEST_TEMPLATES.map((t) => ({ id: t.id, title: t.title, period: t.period, enabled: !disabled.has(t.id) })),
    };
  }

  setQuestEnabled(userId: string, templateId: string, enabled: boolean) {
    if (!QUEST_TEMPLATES.some((t) => t.id === templateId)) throw notFound('Quest');
    const disabled = new Set<string>(JSON.parse(this.db.get<{ d: string }>('SELECT disabled_quests_json AS d FROM user_preferences WHERE user_id = ?', userId)!.d));
    if (enabled) disabled.delete(templateId);
    else disabled.add(templateId);
    this.db.run('UPDATE user_preferences SET disabled_quests_json = ? WHERE user_id = ?', JSON.stringify([...disabled]), userId);
    return this.quests(userId);
  }

  // --- Progress summary --------------------------------------------------------

  summary(userId: string) {
    const stats = this.processor.loadStats(userId);
    const level = levelForXp(stats.total_xp);
    const today = this.today(userId);
    const byTrack = Object.fromEntries(XP_TRACKS.map((t) => [t, 0])) as Record<XpTrack, number>;
    for (const r of this.db.all<{ track: XpTrack; s: number }>('SELECT track, SUM(amount) AS s FROM xp_transactions WHERE user_id = ? GROUP BY track', userId)) {
      byTrack[r.track] = r.s;
    }
    const todayXp = this.db.all<{ track: XpTrack; s: number }>('SELECT track, SUM(amount) AS s FROM xp_transactions WHERE user_id = ? AND day = ? GROUP BY track', userId, today);
    const recentXp = this.db.all<{ track: string; amount: number; requested: number; reason: string; day: string; created_at: string }>(
      'SELECT track, amount, requested, reason, day, created_at FROM xp_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 15',
      userId,
    );
    return {
      level,
      totalXp: stats.total_xp,
      currentLevelXp: xpForLevel(level),
      nextLevelXp: xpForLevel(level + 1),
      tracks: XP_TRACKS.map((t) => ({ track: t, label: TRACK_INFO[t].label, color: TRACK_INFO[t].color, xp: byTrack[t], level: levelForXp(byTrack[t]) })),
      todayXp: Object.fromEntries(todayXp.map((r) => [r.track, r.s])),
      stats,
      recentXp,
    };
  }

  collections(userId: string) {
    const unlocked = new Map(
      this.db.all<{ achievement_id: string; unlocked_at: string }>('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?', userId).map((r) => [r.achievement_id, r.unlocked_at]),
    );
    const owned = new Map(
      this.db.all<{ item_id: string; source: string; acquired_at: string; seen: number }>('SELECT item_id, source, acquired_at, seen FROM inventory WHERE user_id = ?', userId).map((r) => [r.item_id, r]),
    );
    const stats = this.processor.loadStats(userId);
    return {
      achievements: ACHIEVEMENTS.map((a) => ({
        ...a,
        unlockedAt: unlocked.get(a.id) ?? null,
        current: Math.min(stats[a.stat], a.threshold),
      })),
      items: ITEMS.map((i) => {
        const o = owned.get(i.id);
        return { ...i, owned: !!o, source: o?.source ?? null, acquiredAt: o?.acquired_at ?? null, isNew: o ? !o.seen : false };
      }),
    };
  }

  /** Marks a newly unlocked item as claimed (seen) and records REWARD_CLAIMED once. */
  claimItem(userId: string, itemId: string) {
    const r = this.db.run('UPDATE inventory SET seen = 1 WHERE user_id = ? AND item_id = ? AND seen = 0', userId, itemId);
    if (r.changes > 0) {
      this.processor.process(userId, { type: 'REWARD_CLAIMED', payload: { itemId }, idempotencyKey: `claim:${itemId}` });
    } else if (!this.db.get('SELECT 1 FROM inventory WHERE user_id = ? AND item_id = ?', userId, itemId)) {
      throw notFound('Item');
    }
    return this.collections(userId);
  }

  // --- Notifications -----------------------------------------------------------

  notifications(userId: string) {
    return this.db
      .all<{ id: string; kind: string; title: string; body: string; read: number; created_at: string }>(
        'SELECT id, kind, title, body, read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40',
        userId,
      )
      .map((n) => ({ ...n, read: !!n.read }));
  }

  markNotificationsRead(userId: string): void {
    this.db.run('UPDATE notifications SET read = 1 WHERE user_id = ?', userId);
  }

  recentEvents(userId: string, limit = 30) {
    return this.db
      .all<{ id: string; type: string; payload_json: string; caused_by: string | null; created_at: string }>(
        `SELECT id, type, payload_json, caused_by, created_at FROM domain_events WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
        userId, limit,
      )
      .map((e) => ({ id: e.id, type: e.type, payload: JSON.parse(e.payload_json) as unknown, causedBy: e.caused_by, createdAt: e.created_at }));
  }
}
