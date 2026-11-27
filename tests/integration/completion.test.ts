import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Database } from '../../src/server/db/database.ts';
import { ActivityService } from '../../src/server/services/activities.ts';
import { Client, newUser, startApp, tempDbPath, utcDay } from '../helpers.ts';

type App = Awaited<ReturnType<typeof startApp>>;

const study = { name: 'Study calculus', category: 'academics', frequency: 'daily', durationMinutes: 60, startDate: utcDay(-10) };

async function createActivity(c: Client, over: Record<string, unknown> = {}) {
  const r = await c.post('/api/activities', { ...study, ...over });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  return r.data as { id: string };
}

describe('activity completion pipeline', () => {
  let app: App;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  it('vertical slice: completion → event → rules → bookshelf → XP → analytics', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c);
    const before = await c.get('/api/room');
    assert.equal(before.data.objects.find((o: any) => o.key === 'bookshelf').level, 1);

    const r = await c.post(`/api/activities/${a.id}/complete`);
    assert.equal(r.status, 201);
    assert.equal(r.data.duplicate, false);
    const o = r.data.outcome;
    assert.ok(o.derivedEvents.some((e: any) => e.type === 'STUDY_SESSION_COMPLETED'));
    assert.ok(o.upgrades.some((u: any) => u.objectKey === 'bookshelf' && u.toLevel === 2));
    assert.ok(o.achievements.some((x: any) => x.id === 'first_step'));
    assert.ok(o.itemsUnlocked.includes('decor_poster'));

    const room = await c.get('/api/room');
    assert.equal(room.data.objects.find((o: any) => o.key === 'bookshelf').level, 2);
    const prog = await c.get('/api/progress');
    assert.ok(prog.data.totalXp >= 72);
    assert.equal(prog.data.stats.study_minutes, 60);
    const an = await c.get('/api/analytics');
    assert.equal(an.data.totals.completions, 1);
    assert.equal(an.data.totals.studyMinutes, 60);
    const events = await c.get('/api/events');
    const types = events.data.map((e: any) => e.type);
    for (const t of ['ACTIVITY_COMPLETED', 'STUDY_SESSION_COMPLETED', 'ROOM_OBJECT_UPGRADED', 'ACHIEVEMENT_UNLOCKED', 'ITEM_UNLOCKED', 'HABIT_STREAK_UPDATED']) assert.ok(types.includes(t), t);
  });

  it('completing the same occurrence twice awards nothing the second time', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c);
    await c.post(`/api/activities/${a.id}/complete`);
    const xp1 = (await c.get('/api/progress')).data.totalXp;
    const r2 = await c.post(`/api/activities/${a.id}/complete`);
    assert.equal(r2.status, 200);
    assert.equal(r2.data.duplicate, true);
    assert.equal((await c.get('/api/progress')).data.totalXp, xp1);
    const rows = app.db.all<{ n: number }>("SELECT COUNT(*) AS n FROM rule_executions WHERE rule_id = 'study_progression' AND user_id = (SELECT user_id FROM activities WHERE id = ?)", a.id);
    assert.equal(rows[0]!.n, 1);
  });

  it('two concurrent completion requests produce exactly one reward', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c);
    const results = await Promise.all(Array.from({ length: 6 }, () => c.post(`/api/activities/${a.id}/complete`)));
    assert.equal(results.filter((r) => r.data.duplicate === false).length, 1);
    const n = app.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM activity_completions WHERE activity_id = ?', a.id)!.n;
    assert.equal(n, 1);
  });

  it('a one-time activity can only ever be completed once', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c, { frequency: 'once', startDate: utcDay(-1) });
    assert.equal((await c.post(`/api/activities/${a.id}/complete`)).data.duplicate, false);
    assert.equal((await c.post(`/api/activities/${a.id}/complete`, { day: utcDay(-1) })).data.duplicate, true);
  });

  it('rejects future, too-old and unscheduled completions', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c);
    assert.equal((await c.post(`/api/activities/${a.id}/complete`, { day: utcDay(1) })).status, 422);
    assert.equal((await c.post(`/api/activities/${a.id}/complete`, { day: utcDay(-30) })).status, 422);
    const today = new Date().getUTCDay();
    const w = await createActivity(c, { frequency: 'weekly', daysOfWeek: [(today + 1) % 7] });
    assert.equal((await c.post(`/api/activities/${w.id}/complete`)).error.code, 'NOT_SCHEDULED');
  });

  it('consecutive days build a streak and grow consistency stats', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c, { category: 'wellness', durationMinutes: 10 });
    for (let d = -4; d <= 0; d++) await c.post(`/api/activities/${a.id}/complete`, { day: utcDay(d) });
    const act = (await c.get(`/api/activities/${a.id}`)).data;
    assert.equal(act.streak.current, 5);
    const stats = (await c.get('/api/progress')).data.stats;
    assert.equal(stats.best_streak, 5);
    assert.equal(stats.consistency_days, 5);
    const ach = (await c.get('/api/collections')).data.achievements.find((x: any) => x.id === 'streak_3');
    assert.ok(ach.unlockedAt, 'Three in a Row unlocked');
    const room = (await c.get('/api/room')).data;
    assert.ok(room.availableDecor.some((d: any) => d.id === 'decor_cactus'));
    assert.equal(room.objects.find((o: any) => o.key === 'plant').level, 3);
  });

  it('daily XP cap stops farming', async () => {
    const c = await newUser(app.url);
    for (let i = 0; i < 4; i++) {
      const a = await createActivity(c, { name: `Long study ${i}`, durationMinutes: 300 });
      await c.post(`/api/activities/${a.id}/complete`);
    }
    const academic = app.db.get<{ s: number }>(
      "SELECT SUM(amount) AS s FROM xp_transactions x JOIN users u ON u.id = x.user_id WHERE x.track = 'academic' AND u.display_name = 'Tester' AND x.user_id = (SELECT user_id FROM activities WHERE name = 'Long study 0' ORDER BY created_at DESC LIMIT 1)",
    )!.s;
    assert.equal(academic, 300);
  });

  it('reaching an XP threshold levels up exactly once', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c, { durationMinutes: 120 });
    const r = await c.post(`/api/activities/${a.id}/complete`);
    assert.deepEqual(r.data.outcome.levelUp, { from: 1, to: 2 });
    const lv = await c.get('/api/events?limit=100');
    assert.equal(lv.data.filter((e: any) => e.type === 'LEVEL_UP').length, 1);
  });

  it('editing and deleting keep history and earned progress', async () => {
    const c = await newUser(app.url);
    const a = await createActivity(c);
    await c.post(`/api/activities/${a.id}/complete`);
    const edited = await c.patch(`/api/activities/${a.id}`, { name: 'Calculus II', durationMinutes: 30 });
    assert.equal(edited.data.name, 'Calculus II');
    assert.equal(edited.data.completedToday, true);
    assert.equal((await c.del(`/api/activities/${a.id}`)).status, 200);
    assert.equal((await c.get('/api/activities')).data.length, 0);
    assert.equal((await c.get(`/api/activities/${a.id}`)).status, 404);
    assert.equal((await c.get('/api/progress')).data.stats.study_minutes, 60);
    assert.equal((await c.get('/api/analytics')).data.totals.completions, 1);
  });

  it('sleep logging is unique per night and grows the bed', async () => {
    const c = await newUser(app.url);
    for (const d of [-3, -2]) assert.equal((await c.post('/api/sleep', { night: utcDay(d), hours: 8 })).status, 200);
    assert.equal((await c.post('/api/sleep', { night: utcDay(-2), hours: 8 })).status, 409);
    assert.equal((await c.get('/api/room')).data.objects.find((o: any) => o.key === 'bed').level, 2);
  });

  it('serialises completions across two database connections (two processes)', async () => {
    const path = tempDbPath();
    const db1 = new Database(path);
    db1.migrate();
    const db2 = new Database(path);
    const s1 = new ActivityService(db1);
    const s2 = new ActivityService(db2);
    const fileApp = await startApp({ dbPath: path });
    const c = await newUser(fileApp.url);
    const a = await createActivity(c);
    const userId = db1.get<{ user_id: string }>('SELECT user_id FROM activities WHERE id = ?', a.id)!.user_id;
    const r1 = s1.complete(userId, a.id);
    const r2 = s2.complete(userId, a.id);
    assert.equal([r1.duplicate, r2.duplicate].filter((d) => !d).length, 1);
    assert.equal(db2.get<{ n: number }>("SELECT COUNT(*) AS n FROM domain_events WHERE type = 'ACTIVITY_COMPLETED'")!.n, 1);
    db1.close();
    db2.close();
    await fileApp.close();
  });
});
