import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { LlmProvider } from '../../src/server/ai/provider.ts';
import { Client, newUser, startApp, utcDay } from '../helpers.ts';

type App = Awaited<ReturnType<typeof startApp>>;

describe('API: auth, security and validation', () => {
  let app: App;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  it('health check', async () => {
    const r = await new Client(app.url).get('/api/health');
    assert.equal(r.data.status, 'ok');
  });

  it('register, me, logout, login', async () => {
    const c = new Client(app.url);
    const email = `x${Date.now()}@ex.com`;
    assert.equal((await c.post('/api/auth/register', { email, password: 'short', displayName: 'X' })).status, 400);
    assert.equal((await c.post('/api/auth/register', { email, password: 'longenough', displayName: 'X' })).status, 200);
    assert.equal((await c.post('/api/auth/register', { email, password: 'longenough', displayName: 'X' })).status, 409);
    assert.equal((await c.get('/api/me')).data.email, email);
    await c.post('/api/auth/logout');
    assert.equal((await c.get('/api/me')).status, 401);
    assert.equal((await c.post('/api/auth/login', { email, password: 'wrongwrong' })).status, 401);
    assert.equal((await c.post('/api/auth/login', { email: email.toUpperCase(), password: 'longenough' })).status, 200);
  });

  it('never stores raw session tokens or passwords', async () => {
    const c = await newUser(app.url);
    const token = c.cookie.split('=')[1]!;
    assert.equal(app.db.get('SELECT 1 FROM sessions WHERE id = ?', token), undefined);
    assert.ok(app.db.all<{ password_hash: string }>('SELECT password_hash FROM users').every((u) => u.password_hash.startsWith('scrypt$')));
  });

  it('requires the CSRF header on writes', async () => {
    const c = await newUser(app.url);
    const r = await c.req('POST', '/api/activities', { name: 'x' }, { 'x-requested-with': '' });
    assert.equal(r.status, 403);
  });

  it('validates input with field details', async () => {
    const c = await newUser(app.url);
    const r = await c.post('/api/activities', { name: '', category: 'nope', frequency: 'daily', durationMinutes: 0 });
    assert.equal(r.status, 400);
    assert.equal(r.error.code, 'VALIDATION_ERROR');
    assert.ok(r.error.details.length >= 3);
  });

  it('isolates users: another user’s data behaves as not found', async () => {
    const alice = await newUser(app.url, 'Alice');
    const bob = await newUser(app.url, 'Bob');
    const a = (await alice.post('/api/activities', { name: 'Secret', category: 'reading', frequency: 'daily', durationMinutes: 20 })).data;
    assert.equal((await bob.get(`/api/activities/${a.id}`)).status, 404);
    assert.equal((await bob.post(`/api/activities/${a.id}/complete`)).status, 404);
    assert.equal((await bob.patch(`/api/activities/${a.id}`, { name: 'pwned' })).status, 404);
    assert.equal((await bob.del(`/api/activities/${a.id}`)).status, 404);
    assert.equal((await bob.get(`/api/activities/${a.id}/history`)).status, 404);
    assert.equal((await bob.get('/api/activities')).data.length, 0);
    const layout = (await alice.post('/api/room/layouts', { name: 'mine' })).data.layouts[0];
    assert.equal((await bob.post(`/api/room/layouts/${layout.id}/restore`)).status, 404);
    const conv = (await alice.post('/api/ai/chat', { message: 'hello' })).data.conversationId;
    assert.equal((await bob.get(`/api/ai/conversations/${conv}`)).status, 404);
    assert.equal((await alice.get('/api/activities')).data[0].name, 'Secret');
  });

  it('rate-limits login attempts', async () => {
    const strict = await startApp({ strictLimits: true });
    const c = new Client(strict.url);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await c.post('/api/auth/login', { email: 'no@one.com', password: 'nopenope' })).status);
    assert.ok(statuses.includes(429));
    await strict.close();
  });

  it('data export and account deletion', async () => {
    const c = await newUser(app.url);
    await c.post('/api/activities', { name: 'Walk', category: 'fitness', frequency: 'daily', durationMinutes: 20 });
    const exp = await c.get('/api/me/export');
    assert.equal(exp.data.activities.length, 1);
    assert.ok(!JSON.stringify(exp.data).includes('scrypt$'));
    assert.equal((await c.post('/api/me/delete', { password: 'wrong' })).status, 401);
    const uid = exp.data.user.id;
    assert.equal((await c.post('/api/me/delete', { password: 'correct-horse' })).status, 200);
    assert.equal(app.db.get('SELECT 1 FROM activities WHERE user_id = ?', uid), undefined);
    assert.equal(app.db.get('SELECT 1 FROM domain_events WHERE user_id = ?', uid), undefined);
  });
});

describe('API: room, avatar and unlocks', () => {
  let app: App;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  it('moves furniture with collision validation and persists it', async () => {
    const c = await newUser(app.url);
    assert.equal((await c.patch('/api/room/objects/desk', { x: 210 })).status, 200);
    assert.equal((await c.get('/api/room')).data.objects.find((o: any) => o.key === 'desk').x, 210);
    assert.equal((await c.patch('/api/room/objects/desk', { x: 40 })).error.code, 'COLLISION');
    assert.equal((await c.patch('/api/room/objects/desk', { y: 0 })).error.code, 'WRONG_ZONE');
    assert.equal((await c.patch('/api/room/objects/desk', { color: 'red' })).status, 400);
  });

  it('saves, restores and resets layouts', async () => {
    const c = await newUser(app.url);
    await c.patch('/api/room/objects/desk', { x: 210, color: '#39343A' });
    await c.patch('/api/room/appearance', { themeId: 'sage' });
    const saved = (await c.post('/api/room/layouts', { name: 'Study mode' })).data.layouts[0];
    await c.post('/api/room/reset');
    await c.patch('/api/room/appearance', { themeId: 'butter' });
    const restored = (await c.post(`/api/room/layouts/${saved.id}/restore`)).data;
    const desk = restored.objects.find((o: any) => o.key === 'desk');
    assert.equal(desk.x, 210);
    assert.equal(desk.color, '#39343A');
    assert.equal(restored.appearance.themeId, 'sage');
  });

  it('locked items cannot be worn or placed until earned', async () => {
    const c = await newUser(app.url);
    const av = (await c.get('/api/avatar')).data.config;
    assert.equal((await c.put('/api/avatar', { ...av, headwear: 'head_beret' })).status, 403);
    assert.equal((await c.post('/api/room/decor', { itemId: 'decor_poster' })).status, 403);
    assert.equal((await c.put('/api/avatar', { ...av, top: 'hair_bob' })).status, 400);
    const a = (await c.post('/api/activities', { name: 'Read', category: 'reading', frequency: 'daily', durationMinutes: 20 })).data;
    await c.post(`/api/activities/${a.id}/complete`);
    const placed = await c.post('/api/room/decor', { itemId: 'decor_poster' });
    assert.equal(placed.status, 200);
    assert.ok(placed.data.objects.some((o: any) => o.key === 'decor_poster'));
    const col = await c.post('/api/collections/decor_poster/claim');
    assert.equal(col.data.items.find((i: any) => i.id === 'decor_poster').isNew, false);
  });

  it('saves avatar presets', async () => {
    const c = await newUser(app.url);
    const av = (await c.get('/api/avatar')).data.config;
    const r = await c.post('/api/avatar/presets', { name: 'Cozy', config: { ...av, hairStyle: 'hair_curly' } });
    assert.equal(r.data.presets[0].config.hairStyle, 'hair_curly');
  });
});

describe('API: calendar, analytics and AI companion', () => {
  let app: App;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  it('calendar shows occurrences and conflicts', async () => {
    const c = await newUser(app.url);
    await c.post('/api/activities', { name: 'A', category: 'work', frequency: 'daily', durationMinutes: 60, startTime: '09:00' });
    await c.post('/api/activities', { name: 'B', category: 'fitness', frequency: 'daily', durationMinutes: 30, startTime: '09:30' });
    const cal = await c.get(`/api/calendar?from=${utcDay(0)}&to=${utcDay(2)}`);
    assert.equal(cal.data.occurrences.length, 6);
    assert.equal(cal.data.conflicts.length, 3);
    const slots = await c.post('/api/calendar/suggest', { durationMinutes: 45 });
    assert.ok(slots.data.length > 0);
    assert.ok(slots.data.every((s: any) => s.startTime >= '10:15' || s.endTime <= '08:45'));
  });

  it('analytics reject bad ranges and handle empty users', async () => {
    const c = await newUser(app.url);
    assert.equal((await c.get('/api/analytics?from=2026-12-01&to=2026-11-01')).status, 400);
    const an = await c.get('/api/analytics');
    assert.equal(an.data.empty, true);
    assert.equal(an.data.completionRate, null);
  });

  it('assistant works without an API key and never changes data until accepted', async () => {
    const c = await newUser(app.url);
    const chat = await c.post('/api/ai/chat', { message: 'I want to start exercising three times a week.' });
    assert.equal(chat.data.provider, 'deterministic');
    assert.equal((await c.get('/api/activities')).data.length, 0, 'nothing created yet');
    const rec = chat.data.recommendations.find((r: any) => r.title === 'Exercise 3 times a week');
    assert.ok(rec);
    await c.post(`/api/ai/recommendations/${rec.id}/accept`);
    const acts = (await c.get('/api/activities')).data;
    assert.equal(acts.length, 1);
    assert.deepEqual(acts[0].daysOfWeek, [1, 3, 5]);
    assert.equal((await c.post(`/api/ai/recommendations/${rec.id}/accept`)).status, 409);
    const msgs = await c.get(`/api/ai/conversations/${chat.data.conversationId}`);
    assert.equal(msgs.data.length, 2);
  });

  it('uses the LLM provider for phrasing and falls back when it fails', async () => {
    let calls = 0;
    const good: LlmProvider = { name: 'fake', complete: async ({ messages }) => { calls++; assert.match(messages.at(-1)!.content, /FACTS/); return 'Phrased nicely.'; } };
    const app2 = await startApp({ provider: good });
    const c = await newUser(app2.url);
    const r = await c.post('/api/ai/chat', { message: 'How has my productivity changed this month?' });
    assert.equal(r.data.reply, 'Phrased nicely.');
    assert.equal(calls, 1);
    await app2.close();
    const bad: LlmProvider = { name: 'broken', complete: async () => { throw new Error('down'); } };
    const app3 = await startApp({ provider: bad });
    const c3 = await newUser(app3.url);
    const r3 = await c3.post('/api/ai/chat', { message: 'How has my productivity changed this month?' });
    assert.equal(r3.data.provider, 'deterministic');
    assert.match(r3.data.reply, /don’t have any activities yet/);
    await app3.close();
  });
});
