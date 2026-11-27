import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { z } from 'zod';
import { CATEGORY_INFO, ITEMS, PROGRESSIONS, ROOM_OBJECTS, ROOM_THEMES, XP_CONFIG, ACHIEVEMENTS, QUEST_TEMPLATES } from '../shared/catalog.ts';
import { addDays } from '../shared/dates.ts';
import { AssistantService, SUGGESTED_PROMPTS } from './ai/assistant.ts';
import type { LlmProvider } from './ai/provider.ts';
import type { Database } from './db/database.ts';
import { RULES } from './engine/rules.ts';
import { RateLimiter } from './http/rate-limit.ts';
import { HttpError, Router, parseWith, readJsonBody, sendJson, type Ctx } from './http/router.ts';
import * as S from './http/schemas.ts';
import { AccountService } from './services/account.ts';
import { ActivityService } from './services/activities.ts';
import { AuthService, SESSION_COOKIE, clearSessionCookie, sessionCookie } from './services/auth.ts';
import { InsightsService } from './services/insights.ts';
import { LifeService } from './services/life.ts';
import { AvatarService, RoomService } from './services/room.ts';

export interface AppOptions {
  db: Database;
  provider?: LlmProvider | null;
  publicDir?: string;
  secureCookies?: boolean;
  rateLimiter?: RateLimiter;
  logger?: (line: string) => void;
}

export function createApp(opts: AppOptions) {
  const { db } = opts;
  const auth = new AuthService(db);
  const account = new AccountService(db);
  const activities = new ActivityService(db);
  const room = new RoomService(db);
  const avatar = new AvatarService(db);
  const life = new LifeService(db);
  const insights = new InsightsService(db);
  const assistant = new AssistantService(db, activities, opts.provider ?? null);
  const limiter = opts.rateLimiter ?? new RateLimiter();
  const secure = opts.secureCookies ?? false;
  const r = new Router();

  // --- Health & catalog ------------------------------------------------------
  r.get('/api/health', () => {
    db.get('SELECT 1');
    return { status: 'ok', ai: assistant.providerName, time: new Date().toISOString() };
  }, { auth: false });

  r.get('/api/catalog', () => ({
    categories: CATEGORY_INFO,
    roomObjects: ROOM_OBJECTS,
    progressions: PROGRESSIONS,
    items: ITEMS,
    achievements: ACHIEVEMENTS,
    themes: ROOM_THEMES,
    xp: XP_CONFIG,
    quests: QUEST_TEMPLATES,
    rules: RULES.map((x) => ({ id: x.id, version: x.version, description: x.description, triggers: x.triggers })),
  }), { auth: false });

  // --- Auth ------------------------------------------------------------------
  r.post('/api/auth/register', async (c) => {
    const body = c.parse(S.registerSchema);
    const { user, token } = await auth.register(body.email, body.password, body.displayName, body.timezone);
    c.setCookie(sessionCookie(token, secure));
    return account.me(user.id);
  }, { auth: false, limit: 'auth' });

  r.post('/api/auth/login', async (c) => {
    const body = c.parse(S.loginSchema);
    const { user, token } = await auth.login(body.email, body.password);
    c.setCookie(sessionCookie(token, secure));
    return account.me(user.id);
  }, { auth: false, limit: 'auth' });

  r.post('/api/auth/logout', (c) => {
    auth.logout(cookies(c.req)[SESSION_COOKIE]);
    c.setCookie(clearSessionCookie(secure));
    return { ok: true };
  }, { auth: false });

  r.get('/api/me', (c) => account.me(c.requireUser().id));
  r.patch('/api/me', (c) => account.updateProfile(c.requireUser().id, c.parse(S.profileSchema).displayName));
  r.patch('/api/me/preferences', (c) => account.updatePreferences(c.requireUser().id, c.parse(S.preferencesSchema)));
  r.post('/api/me/password', async (c) => {
    const b = c.parse(S.changePasswordSchema);
    await auth.changePassword(c.requireUser().id, b.current, b.next);
    return { ok: true };
  }, { limit: 'auth' });
  r.post('/api/me/onboarding', (c) => account.completeOnboarding(c.requireUser().id, c.parse(S.onboardingSchema).goals));
  r.get('/api/me/export', (c) => {
    c.res.setHeader('Content-Disposition', 'attachment; filename="digital-dollhouse-export.json"');
    return account.export(c.requireUser().id);
  });
  r.post('/api/me/delete', async (c) => {
    await auth.deleteAccount(c.requireUser().id, c.parse(S.passwordSchema).password);
    c.setCookie(clearSessionCookie(secure));
    return { ok: true };
  }, { limit: 'auth' });

  r.get('/api/goals', (c) => account.goals(c.requireUser().id));
  r.post('/api/goals', (c) => {
    const b = c.parse(S.goalSchema);
    return account.addGoal(c.requireUser().id, b.title, b.category);
  });
  r.patch('/api/goals/:id', (c) => account.setGoalAchieved(c.requireUser().id, c.params.id!, c.parse(z.object({ achieved: z.boolean() })).achieved));
  r.delete('/api/goals/:id', (c) => account.deleteGoal(c.requireUser().id, c.params.id!));

  // --- Activities --------------------------------------------------------------
  r.get('/api/activities', (c) => activities.list(c.requireUser().id));
  r.post('/api/activities', (c) => activities.create(c.requireUser().id, c.parse(S.activitySchema)), { limit: 'write' });
  r.get('/api/activities/:id', (c) => activities.get(c.requireUser().id, c.params.id!));
  r.patch('/api/activities/:id', (c) => activities.update(c.requireUser().id, c.params.id!, c.parse(S.activityPatchSchema)), { limit: 'write' });
  r.delete('/api/activities/:id', (c) => {
    activities.remove(c.requireUser().id, c.params.id!);
    return { ok: true };
  });
  r.get('/api/activities/:id/history', (c) => activities.history(c.requireUser().id, c.params.id!));
  r.post('/api/activities/:id/complete', (c) => {
    const res = activities.complete(c.requireUser().id, c.params.id!, c.parse(S.completeSchema));
    c.res.statusCode = res.duplicate ? 200 : 201;
    return res;
  }, { limit: 'write' });

  // --- Sleep & journal -----------------------------------------------------------
  r.get('/api/sleep', (c) => life.listSleep(c.requireUser().id));
  r.post('/api/sleep', (c) => life.logSleep(c.requireUser().id, c.parse(S.sleepSchema)), { limit: 'write' });
  r.get('/api/journal', (c) => life.listJournal(c.requireUser().id));
  r.post('/api/journal', (c) => life.addJournal(c.requireUser().id, c.parse(S.journalSchema)), { limit: 'write' });
  r.delete('/api/journal/:id', (c) => {
    life.deleteJournal(c.requireUser().id, c.params.id!);
    return { ok: true };
  });

  // --- Room & avatar -------------------------------------------------------------
  r.get('/api/room', (c) => room.get(c.requireUser().id));
  r.patch('/api/room/appearance', (c) => room.updateAppearance(c.requireUser().id, c.parse(S.appearanceSchema)));
  r.patch('/api/room/objects/:key', (c) => room.moveObject(c.requireUser().id, c.params.key!, c.parse(S.roomObjectPatchSchema)));
  r.post('/api/room/decor', (c) => {
    const b = c.parse(S.placeDecorSchema);
    const uid = c.requireUser().id;
    const spot = b.x !== undefined && b.y !== undefined ? { x: b.x, y: b.y } : room.suggestSpot(uid, b.itemId);
    if (!spot) throw new HttpError(422, 'NO_SPACE', 'There’s no free space for that item — move something first');
    return room.placeDecor(uid, b.itemId, spot.x, spot.y);
  });
  r.delete('/api/room/decor/:itemId', (c) => room.removeDecor(c.requireUser().id, c.params.itemId!));
  r.post('/api/room/layouts', (c) => room.saveLayout(c.requireUser().id, c.parse(S.layoutSchema).name));
  r.post('/api/room/layouts/:id/restore', (c) => room.restoreLayout(c.requireUser().id, c.params.id!));
  r.delete('/api/room/layouts/:id', (c) => room.deleteLayout(c.requireUser().id, c.params.id!));
  r.post('/api/room/reset', (c) => room.resetLayout(c.requireUser().id));

  r.get('/api/avatar', (c) => avatar.get(c.requireUser().id));
  r.put('/api/avatar', (c) => avatar.update(c.requireUser().id, c.parse(S.avatarSchema)));
  r.post('/api/avatar/presets', (c) => {
    const b = c.parse(S.presetSchema);
    return avatar.savePreset(c.requireUser().id, b.name, b.config);
  });
  r.delete('/api/avatar/presets/:id', (c) => avatar.deletePreset(c.requireUser().id, c.params.id!));

  // --- Progress ------------------------------------------------------------------
  r.get('/api/progress', (c) => life.summary(c.requireUser().id));
  r.get('/api/collections', (c) => life.collections(c.requireUser().id));
  r.post('/api/collections/:itemId/claim', (c) => life.claimItem(c.requireUser().id, c.params.itemId!));
  r.get('/api/quests', (c) => life.quests(c.requireUser().id));
  r.patch('/api/quests/:templateId', (c) => life.setQuestEnabled(c.requireUser().id, c.params.templateId!, c.parse(z.object({ enabled: z.boolean() })).enabled));
  r.get('/api/notifications', (c) => life.notifications(c.requireUser().id));
  r.post('/api/notifications/read', (c) => {
    life.markNotificationsRead(c.requireUser().id);
    return { ok: true };
  });
  r.get('/api/events', (c) => life.recentEvents(c.requireUser().id, Math.min(100, Number(c.query.get('limit') ?? 30) || 30)));

  // --- Calendar & analytics -----------------------------------------------------
  r.get('/api/calendar', (c) => {
    const uid = c.requireUser().id;
    const today = insights.today(uid);
    return insights.calendar(uid, c.query.get('from') ?? addDays(today, -3), c.query.get('to') ?? addDays(today, 10));
  });
  r.post('/api/calendar/suggest', (c) => insights.suggest(c.requireUser().id, c.parse(S.suggestSchema)));
  r.get('/api/analytics', (c) => {
    const uid = c.requireUser().id;
    const today = insights.today(uid);
    const g = c.query.get('granularity');
    const granularity = g === 'week' || g === 'month' ? g : 'day';
    return insights.analytics(uid, c.query.get('from') ?? addDays(today, -13), c.query.get('to') ?? today, granularity);
  });

  // --- AI companion -------------------------------------------------------------
  r.get('/api/ai/insights', (c) => ({ ...assistant.insights(c.requireUser().id), provider: assistant.providerName, suggestedPrompts: SUGGESTED_PROMPTS }));
  r.post('/api/ai/recommendations/refresh', (c) => assistant.refreshRecommendations(c.requireUser().id));
  r.post('/api/ai/recommendations/:id/accept', (c) => assistant.resolveRecommendation(c.requireUser().id, c.params.id!, true));
  r.post('/api/ai/recommendations/:id/dismiss', (c) => assistant.resolveRecommendation(c.requireUser().id, c.params.id!, false));
  r.get('/api/ai/conversations', (c) => assistant.conversations(c.requireUser().id));
  r.get('/api/ai/conversations/:id', (c) => assistant.messages(c.requireUser().id, c.params.id!));
  r.post('/api/ai/chat', (c) => {
    const u = c.requireUser();
    const b = c.parse(S.chatSchema);
    return assistant.chat(u.id, u.displayName, b.message, b.conversationId);
  }, { limit: 'ai' });
  r.post('/api/ai/weekly-reflection', (c) => {
    const u = c.requireUser();
    return assistant.weekly(u.id, u.displayName);
  }, { limit: 'ai' });

  // --- Request handling -----------------------------------------------------------
  const publicDir = opts.publicDir ? resolve(opts.publicDir) : null;
  const log = opts.logger ?? (() => {});

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const started = Date.now();
    const url = new URL(req.url ?? '/', 'http://localhost');
    setSecurityHeaders(res);
    try {
      if (!url.pathname.startsWith('/api/')) {
        serveStatic(publicDir, url.pathname, res);
        return;
      }
      const method = req.method ?? 'GET';
      const m = r.match(method, url.pathname);
      if (!m) throw new HttpError(404, 'NOT_FOUND', 'No such endpoint');

      // CSRF defence: state-changing requests must carry a custom header, which browsers
      // refuse to send cross-origin without a CORS preflight (which we never approve).
      if (method !== 'GET' && req.headers['x-requested-with'] !== 'dollhouse') {
        throw new HttpError(403, 'CSRF', 'Missing X-Requested-With header');
      }
      const ip = (req.socket.remoteAddress ?? 'unknown').replace('::ffff:', '');
      const wait = limiter.take(m.route.limit ?? (method === 'GET' ? 'default' : 'write'), ip);
      if (wait > 0) {
        res.setHeader('Retry-After', String(wait));
        throw new HttpError(429, 'RATE_LIMITED', 'Too many requests — slow down a little');
      }
      const user = auth.userForToken(cookies(req)[SESSION_COOKIE]);
      if (m.route.auth && !user) throw new HttpError(401, 'UNAUTHENTICATED', 'Please sign in');
      const body = await readJsonBody(req);
      const setCookies: string[] = [];
      const ctx: Ctx = {
        req,
        res,
        params: m.params,
        query: url.searchParams,
        body,
        user,
        ip,
        parse: (schema, value) => parseWith(schema, value ?? body),
        requireUser: () => {
          if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Please sign in');
          return user;
        },
        setCookie: (cookie) => setCookies.push(cookie),
      };
      const data = await m.route.handler(ctx);
      if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
      sendJson(res, res.statusCode && res.statusCode !== 200 ? res.statusCode : 200, { data });
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: { code: err.code, message: err.message, details: err.details } });
      } else {
        log(`ERROR ${req.method} ${url.pathname}: ${(err as Error).stack ?? err}`);
        sendJson(res, 500, { error: { code: 'INTERNAL', message: 'Something went wrong on our side' } });
      }
    } finally {
      if (url.pathname.startsWith('/api/')) log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`);
    }
  }

  const server: Server = createServer((req, res) => void handle(req, res));
  return { server, handle, services: { auth, account, activities, room, avatar, life, insights, assistant } };
}

function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(publicDir: string | null, pathname: string, res: ServerResponse): void {
  if (!publicDir) throw new HttpError(404, 'NOT_FOUND', 'Not found');
  const safe = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  let file = join(publicDir, safe);
  if (!file.startsWith(publicDir)) throw new HttpError(403, 'FORBIDDEN', 'Forbidden');
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(publicDir, 'index.html'); // SPA fallback
  if (!existsSync(file)) {
    res.writeHead(503, { 'Content-Type': 'text/plain' });
    res.end('Client not built. Run `npm run build:client`.');
    return;
  }
  const ext = extname(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  res.end(readFileSync(file));
}
