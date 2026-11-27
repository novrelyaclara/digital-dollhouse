import { randomUUID } from 'node:crypto';
import type { Category } from '../../shared/catalog.ts';
import { addDays, localDay } from '../../shared/dates.ts';
import type { Frequency } from '../../shared/schedule.ts';
import type { Database } from '../db/database.ts';
import { HttpError, notFound } from '../http/router.ts';
import type { ActivityService } from '../services/activities.ts';
import { analyze, detectIntent, recommend, respond, weeklyReflection, type AnalysisInput, type Recommendation, type RecommendationAction } from './analysis.ts';
import type { LlmProvider } from './provider.ts';

export const SUGGESTED_PROMPTS = [
  'I have been struggling to study consistently.',
  'I want to start exercising three times a week.',
  'Why have I been missing my morning routine?',
  'Can you help me make tomorrow more manageable?',
  'How has my productivity changed this month?',
  'Write my weekly reflection.',
];

const SYSTEM_PROMPT = `You are the gentle, practical life companion inside "The Digital Dollhouse", a cozy life-simulation app.
You receive FACTS (JSON computed from the user's real activity data) and a DRAFT answer written by a deterministic engine.
Rewrite the draft as a warm, concise reply (max ~170 words). Rules:
- Use only numbers and names that appear in FACTS or DRAFT. Never invent data.
- Be specific and actionable; no generic motivational filler.
- Never claim you changed anything. Suggestions are applied only if the user accepts them in the app.
- If the user seems overloaded, it is fine to recommend rest.
- Plain text with short bullet points is fine; no headings.`;

export class AssistantService {
  constructor(
    private readonly db: Database,
    private readonly activities: ActivityService,
    private readonly provider: LlmProvider | null,
  ) {}

  get providerName(): string {
    return this.provider?.name ?? 'deterministic';
  }

  snapshot(userId: string): AnalysisInput {
    const prefs = this.db.get<{ timezone: string; daily_load_minutes: number }>('SELECT timezone, daily_load_minutes FROM user_preferences WHERE user_id = ?', userId)!;
    const today = localDay(prefs.timezone);
    const activities = this.db
      .all<{ id: string; name: string; category: Category; frequency: Frequency; days_of_week: string; duration_minutes: number; priority: 'low' | 'medium' | 'high'; start_time: string | null; start_date: string; end_date: string | null }>(
        'SELECT * FROM activities WHERE user_id = ? AND archived = 0',
        userId,
      )
      .map((a) => ({
        id: a.id, name: a.name, category: a.category, frequency: a.frequency, daysOfWeek: JSON.parse(a.days_of_week) as number[],
        durationMinutes: a.duration_minutes, priority: a.priority, startTime: a.start_time, startDate: a.start_date, endDate: a.end_date,
      }));
    const since = addDays(today, -62);
    const fmtHour = new Intl.DateTimeFormat('en-US', { timeZone: prefs.timezone, hour: 'numeric', hourCycle: 'h23' });
    const completions = this.db
      .all<{ activity_id: string; day: string; duration_minutes: number; category: Category; completed_at: string }>(
        'SELECT activity_id, day, duration_minutes, category, completed_at FROM activity_completions WHERE user_id = ? AND day >= ?',
        userId, since,
      )
      .map((c) => ({ activityId: c.activity_id, day: c.day, durationMinutes: c.duration_minutes, category: c.category, hour: Number(fmtHour.format(new Date(c.completed_at))) % 24 }));
    const goals = this.db.all<{ title: string; category: Category }>('SELECT title, category FROM user_goals WHERE user_id = ? AND achieved = 0', userId);
    const sleepHours = this.db.all<{ hours: number }>('SELECT hours FROM sleep_logs WHERE user_id = ? AND night >= ?', userId, addDays(today, -14)).map((s) => s.hours);
    return { today, activities, completions, goals, dailyBudgetMinutes: prefs.daily_load_minutes, sleepHours };
  }

  insights(userId: string) {
    const snap = this.snapshot(userId);
    const analysis = analyze(snap);
    return { analysis, recommendations: this.pendingRecommendations(userId) };
  }

  /** Re-run the deterministic engine and store new suggestions (deduplicated by title). */
  refreshRecommendations(userId: string, extra: Recommendation[] = []): ReturnType<AssistantService['pendingRecommendations']> {
    const snap = this.snapshot(userId);
    const recs = [...recommend(analyze(snap), snap.activities), ...extra];
    const existing = new Set(
      this.db.all<{ title: string }>("SELECT title FROM ai_recommendations WHERE user_id = ? AND (status = 'pending' OR resolved_at > ?)", userId, new Date(Date.now() - 3 * 86_400_000).toISOString()).map((r) => r.title),
    );
    for (const r of recs) {
      if (existing.has(r.title)) continue;
      this.db.run(
        'INSERT INTO ai_recommendations (id, user_id, kind, title, rationale, action_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        randomUUID(), userId, r.kind, r.title, r.rationale, JSON.stringify(r.action), 'pending', new Date().toISOString(),
      );
    }
    return this.pendingRecommendations(userId);
  }

  pendingRecommendations(userId: string) {
    return this.db
      .all<{ id: string; kind: string; title: string; rationale: string; action_json: string; created_at: string }>(
        "SELECT id, kind, title, rationale, action_json, created_at FROM ai_recommendations WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC",
        userId,
      )
      .map((r) => ({ id: r.id, kind: r.kind, title: r.title, rationale: r.rationale, action: JSON.parse(r.action_json) as RecommendationAction, createdAt: r.created_at }));
  }

  /** The only path from a suggestion to a data change: an explicit user acceptance. */
  resolveRecommendation(userId: string, id: string, accept: boolean) {
    const rec = this.db.get<{ action_json: string; status: string }>('SELECT action_json, status FROM ai_recommendations WHERE id = ? AND user_id = ?', id, userId);
    if (!rec) throw notFound('Recommendation');
    if (rec.status !== 'pending') throw new HttpError(409, 'ALREADY_RESOLVED', 'This suggestion was already handled');
    let result: unknown = null;
    this.db.transaction(() => {
      if (accept) {
        const action = JSON.parse(rec.action_json) as RecommendationAction;
        if (action.type === 'update_activity') result = this.activities.update(userId, action.activityId, action.patch);
        else if (action.type === 'create_activity') result = this.activities.create(userId, action.activity);
      }
      this.db.run('UPDATE ai_recommendations SET status = ?, resolved_at = ? WHERE id = ?', accept ? 'accepted' : 'dismissed', new Date().toISOString(), id);
    });
    return { result, pending: this.pendingRecommendations(userId) };
  }

  conversations(userId: string) {
    return this.db.all<{ id: string; title: string; created_at: string }>('SELECT id, title, created_at FROM ai_conversations WHERE user_id = ? ORDER BY created_at DESC', userId);
  }

  messages(userId: string, conversationId: string) {
    if (!this.db.get('SELECT 1 FROM ai_conversations WHERE id = ? AND user_id = ?', conversationId, userId)) throw notFound('Conversation');
    return this.db.all<{ id: string; role: string; content: string; provider: string | null; created_at: string }>(
      'SELECT id, role, content, provider, created_at FROM ai_messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at, rowid',
      conversationId, userId,
    );
  }

  async chat(userId: string, displayName: string, message: string, conversationId?: string) {
    let convId = conversationId;
    if (convId) {
      if (!this.db.get('SELECT 1 FROM ai_conversations WHERE id = ? AND user_id = ?', convId, userId)) throw notFound('Conversation');
    } else {
      convId = randomUUID();
      this.db.run('INSERT INTO ai_conversations (id, user_id, title, created_at) VALUES (?, ?, ?, ?)', convId, userId, message.slice(0, 60), new Date().toISOString());
    }
    this.db.run("INSERT INTO ai_messages (id, conversation_id, user_id, role, content, provider, created_at) VALUES (?, ?, ?, 'user', ?, NULL, ?)", randomUUID(), convId, userId, message, new Date().toISOString());

    const snap = this.snapshot(userId);
    const analysis = analyze(snap);
    const intent = detectIntent(message);
    const extra = intentRecommendations(intent, message, snap);
    const recs = [...recommend(analysis, snap.activities), ...extra];
    const draft = respond(intent, analysis, recs, displayName);
    const pending = this.refreshRecommendations(userId, extra);

    let reply = draft;
    let providerUsed = 'deterministic';
    if (this.provider) {
      try {
        const history = this.messages(userId, convId)
          .slice(-8, -1)
          .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
        const facts = JSON.stringify({ intent, analysis: { ...analysis, perActivity: analysis.perActivity.slice(0, 12) }, suggestions: recs.map((r) => r.title) });
        reply = await this.provider.complete({
          system: SYSTEM_PROMPT,
          messages: [...history, { role: 'user', content: `USER MESSAGE: ${message}\n\nFACTS: ${facts}\n\nDRAFT:\n${draft}` }],
        });
        providerUsed = this.provider.name;
      } catch {
        reply = draft; // the deterministic engine always works
      }
    }
    this.db.run("INSERT INTO ai_messages (id, conversation_id, user_id, role, content, provider, created_at) VALUES (?, ?, ?, 'assistant', ?, ?, ?)", randomUUID(), convId, userId, reply, providerUsed, new Date().toISOString());
    return { conversationId: convId, reply, provider: providerUsed, intent, recommendations: pending };
  }

  weekly(userId: string, displayName: string) {
    return { text: weeklyReflection(analyze(this.snapshot(userId)), displayName) };
  }
}

/** Requests like "I want to exercise three times a week" become a concrete, approvable plan. */
function intentRecommendations(intent: string, message: string, snap: AnalysisInput): Recommendation[] {
  const m = message.toLowerCase();
  const times = /\b(two|2)\b/.test(m) ? 2 : /\b(three|3)\b/.test(m) ? 3 : /\b(four|4)\b/.test(m) ? 4 : /\b(five|5)\b/.test(m) ? 5 : 3;
  const daySets: Record<number, number[]> = { 2: [2, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5] };
  if (intent === 'exercise' && !snap.activities.some((a) => a.category === 'fitness')) {
    return [{
      kind: 'add_activity',
      title: `Exercise ${times} times a week`,
      rationale: `You asked to start exercising ${times} times a week. Spreading sessions out (${daySets[times]!.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')}) leaves recovery days, and 30 minutes is long enough to count without being daunting.`,
      action: { type: 'create_activity', activity: { name: 'Exercise', category: 'fitness', frequency: 'weekly', daysOfWeek: daySets[times]!, durationMinutes: 30, priority: 'medium' } },
    }];
  }
  if (intent === 'study' && !snap.activities.some((a) => a.category === 'academics')) {
    return [{
      kind: 'add_activity',
      title: 'Weekday focused study block',
      rationale: 'You mentioned studying, but there’s no study activity yet. One 25-minute focused block on weekdays is small enough to do on busy days and counts toward your bookshelf.',
      action: { type: 'create_activity', activity: { name: 'Focused study', category: 'academics', frequency: 'weekly', daysOfWeek: [1, 2, 3, 4, 5], durationMinutes: 25, priority: 'high' } },
    }];
  }
  return [];
}
