import { randomUUID } from 'node:crypto';
import type { Category } from '../../shared/catalog.ts';
import type { Database } from '../db/database.ts';
import { notFound } from '../http/router.ts';
import { safeTimezone } from './auth.ts';

export interface Preferences {
  theme: 'light' | 'dark' | 'system';
  timezone: string;
  availability: { weekday: { start: string; end: string }; weekend: { start: string; end: string } };
  dailyLoadMinutes: number;
  notifications: { reminders: boolean; achievements: boolean };
  reducedMotion: boolean;
}

export class AccountService {
  constructor(private readonly db: Database) {}

  me(userId: string) {
    const u = this.db.get<{ id: string; email: string; display_name: string; onboarded: number; created_at: string }>(
      'SELECT id, email, display_name, onboarded, created_at FROM users WHERE id = ?',
      userId,
    );
    if (!u) throw notFound('User');
    return { id: u.id, email: u.email, displayName: u.display_name, onboarded: !!u.onboarded, createdAt: u.created_at, preferences: this.preferences(userId) };
  }

  preferences(userId: string): Preferences {
    const p = this.db.get<{ theme: Preferences['theme']; timezone: string; availability_json: string; daily_load_minutes: number; notifications_json: string; reduced_motion: number }>(
      'SELECT * FROM user_preferences WHERE user_id = ?',
      userId,
    )!;
    return {
      theme: p.theme,
      timezone: p.timezone,
      availability: JSON.parse(p.availability_json),
      dailyLoadMinutes: p.daily_load_minutes,
      notifications: JSON.parse(p.notifications_json),
      reducedMotion: !!p.reduced_motion,
    };
  }

  updatePreferences(userId: string, patch: Partial<Preferences>): Preferences {
    const next = { ...this.preferences(userId), ...patch };
    this.db.run(
      `UPDATE user_preferences SET theme = ?, timezone = ?, availability_json = ?, daily_load_minutes = ?, notifications_json = ?, reduced_motion = ? WHERE user_id = ?`,
      next.theme, safeTimezone(next.timezone), JSON.stringify(next.availability), next.dailyLoadMinutes, JSON.stringify(next.notifications), next.reducedMotion ? 1 : 0, userId,
    );
    return this.preferences(userId);
  }

  updateProfile(userId: string, displayName: string) {
    this.db.run('UPDATE users SET display_name = ? WHERE id = ?', displayName, userId);
    return this.me(userId);
  }

  completeOnboarding(userId: string, goals: { title: string; category: Category }[]) {
    this.db.transaction(() => {
      for (const g of goals) {
        this.db.run('INSERT INTO user_goals (id, user_id, title, category, target_date, achieved, created_at) VALUES (?, ?, ?, ?, NULL, 0, ?)', randomUUID(), userId, g.title, g.category, new Date().toISOString());
      }
      this.db.run('UPDATE users SET onboarded = 1 WHERE id = ?', userId);
    });
    return this.me(userId);
  }

  goals(userId: string) {
    return this.db.all<{ id: string; title: string; category: Category; achieved: number; created_at: string }>(
      'SELECT id, title, category, achieved, created_at FROM user_goals WHERE user_id = ? ORDER BY created_at',
      userId,
    ).map((g) => ({ ...g, achieved: !!g.achieved }));
  }

  addGoal(userId: string, title: string, category: Category) {
    this.db.run('INSERT INTO user_goals (id, user_id, title, category, target_date, achieved, created_at) VALUES (?, ?, ?, ?, NULL, 0, ?)', randomUUID(), userId, title, category, new Date().toISOString());
    return this.goals(userId);
  }

  setGoalAchieved(userId: string, id: string, achieved: boolean) {
    const r = this.db.run('UPDATE user_goals SET achieved = ? WHERE id = ? AND user_id = ?', achieved ? 1 : 0, id, userId);
    if (r.changes === 0) throw notFound('Goal');
    return this.goals(userId);
  }

  deleteGoal(userId: string, id: string) {
    const r = this.db.run('DELETE FROM user_goals WHERE id = ? AND user_id = ?', id, userId);
    if (r.changes === 0) throw notFound('Goal');
    return this.goals(userId);
  }

  /** Everything we store about the user, as plain JSON (GDPR-style export). Secrets excluded. */
  export(userId: string) {
    const tables: [string, string][] = [
      ['activities', 'SELECT * FROM activities WHERE user_id = ?'],
      ['completions', 'SELECT * FROM activity_completions WHERE user_id = ?'],
      ['streaks', 'SELECT * FROM habit_streaks WHERE user_id = ?'],
      ['sleep', 'SELECT * FROM sleep_logs WHERE user_id = ?'],
      ['journal', 'SELECT * FROM journal_entries WHERE user_id = ?'],
      ['goals', 'SELECT * FROM user_goals WHERE user_id = ?'],
      ['avatar', 'SELECT * FROM avatars WHERE user_id = ?'],
      ['avatarPresets', 'SELECT * FROM avatar_presets WHERE user_id = ?'],
      ['room', 'SELECT * FROM rooms WHERE user_id = ?'],
      ['roomObjects', 'SELECT * FROM room_objects WHERE user_id = ?'],
      ['roomProgress', 'SELECT * FROM room_object_progress WHERE user_id = ?'],
      ['roomLayouts', 'SELECT * FROM room_layouts WHERE user_id = ?'],
      ['stats', 'SELECT * FROM user_stats WHERE user_id = ?'],
      ['xp', 'SELECT * FROM xp_transactions WHERE user_id = ?'],
      ['achievements', 'SELECT * FROM user_achievements WHERE user_id = ?'],
      ['inventory', 'SELECT * FROM inventory WHERE user_id = ?'],
      ['quests', 'SELECT * FROM quests WHERE user_id = ?'],
      ['events', 'SELECT * FROM domain_events WHERE user_id = ?'],
      ['aiConversations', 'SELECT * FROM ai_conversations WHERE user_id = ?'],
      ['aiMessages', 'SELECT * FROM ai_messages WHERE user_id = ?'],
      ['aiRecommendations', 'SELECT * FROM ai_recommendations WHERE user_id = ?'],
    ];
    return {
      exportedAt: new Date().toISOString(),
      user: this.me(userId),
      ...Object.fromEntries(tables.map(([k, sql]) => [k, this.db.all(sql, userId)])),
    };
  }
}
