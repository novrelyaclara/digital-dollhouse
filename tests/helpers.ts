import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server/app.ts';
import { openDatabase, type Database } from '../src/server/db/database.ts';
import { RateLimiter } from '../src/server/http/rate-limit.ts';
import type { LlmProvider } from '../src/server/ai/provider.ts';

export function tempDbPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'dollhouse-')), 'test.db');
}

export async function startApp(opts: { provider?: LlmProvider | null; strictLimits?: boolean; dbPath?: string } = {}) {
  const db = openDatabase(opts.dbPath ?? ':memory:');
  const limiter = opts.strictLimits ? undefined : new RateLimiter({ default: { capacity: 1e6, refillPerSecond: 1e6 } });
  const app = createApp({ db, provider: opts.provider ?? null, rateLimiter: limiter });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  return {
    db,
    url,
    app,
    close: () => new Promise<void>((r) => { app.server.close(() => { db.close(); r(); }); app.server.closeAllConnections(); }),
  };
}

export class Client {
  cookie = '';
  constructor(readonly base: string) {}

  async req<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T; error: any }> {
    const res = await fetch(this.base + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-requested-with': 'dollhouse', ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    const json = (await res.json().catch(() => ({}))) as { data?: T; error?: unknown };
    return { status: res.status, data: json.data as T, error: json.error };
  }
  get<T = any>(p: string) { return this.req<T>('GET', p); }
  post<T = any>(p: string, b: unknown = {}) { return this.req<T>('POST', p, b); }
  patch<T = any>(p: string, b: unknown) { return this.req<T>('PATCH', p, b); }
  put<T = any>(p: string, b: unknown) { return this.req<T>('PUT', p, b); }
  del<T = any>(p: string) { return this.req<T>('DELETE', p); }
}

let n = 0;
export async function newUser(base: string, name = 'Tester'): Promise<Client> {
  const c = new Client(base);
  const r = await c.post('/api/auth/register', { email: `user${Date.now()}${n++}@example.com`, password: 'correct-horse', displayName: name, timezone: 'UTC' });
  if (r.status !== 200) throw new Error(`register failed: ${JSON.stringify(r.error)}`);
  return c;
}

export function utcDay(offset = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

export type { Database };
