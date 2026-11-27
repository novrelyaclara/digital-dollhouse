import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DEFAULT_AVATAR, DEFAULT_THEME, ITEMS, PROGRESSIONS, ROOM_OBJECTS } from '../../shared/catalog.ts';
import type { Database } from '../db/database.ts';
import { HttpError, type AuthUser } from '../http/router.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_DAYS = 30;
export const SESSION_COOKIE = 'dd_session';

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltB64, keyB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, SCRYPT);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// A real hash of a random password, so login timing is the same whether or not the email exists.
const DUMMY_HASH = hashPassword(randomUUID());

export const DEFAULT_AVAILABILITY = {
  weekday: { start: '08:00', end: '22:00' },
  weekend: { start: '09:00', end: '22:00' },
};

export class AuthService {
  constructor(private readonly db: Database) {}

  async register(email: string, password: string, displayName: string, timezone: string): Promise<{ user: AuthUser; token: string }> {
    const exists = this.db.get('SELECT 1 FROM users WHERE email = ?', email);
    if (exists) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    const hash = await hashPassword(password);
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.run('INSERT INTO users (id, email, password_hash, display_name, onboarded, created_at) VALUES (?, ?, ?, ?, 0, ?)', id, email, hash, displayName, now);
      this.db.run(
        'INSERT INTO user_preferences (user_id, timezone, availability_json) VALUES (?, ?, ?)',
        id, safeTimezone(timezone), JSON.stringify(DEFAULT_AVAILABILITY),
      );
      this.db.run('INSERT INTO avatars (user_id, config_json, updated_at) VALUES (?, ?, ?)', id, JSON.stringify(DEFAULT_AVATAR), now);
      const t = DEFAULT_THEME;
      this.db.run(
        'INSERT INTO rooms (user_id, theme_id, wall_color, wallpaper, floor_color, flooring, rug_color, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, t.id, t.wallColor, t.wallpaper, t.floorColor, t.flooring, t.rugColor, now,
      );
      for (const o of ROOM_OBJECTS) {
        this.db.run('INSERT INTO room_objects (user_id, object_key, x, y, color, flipped, visible) VALUES (?, ?, ?, ?, ?, 0, 1)', id, o.key, o.defaultX, o.defaultY, o.defaultColor);
      }
      for (const p of PROGRESSIONS) {
        this.db.run('INSERT INTO room_object_progress (user_id, object_key, level, updated_at) VALUES (?, ?, 1, ?)', id, p.objectKey, now);
      }
      for (const item of ITEMS.filter((i) => i.default)) {
        this.db.run("INSERT INTO inventory (user_id, item_id, source, acquired_at, seen) VALUES (?, ?, 'default', ?, 1)", id, item.id, now);
      }
    });
    const token = this.createSession(id);
    return { user: { id, email, displayName }, token };
  }

  async login(email: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const row = this.db.get<{ id: string; email: string; password_hash: string; display_name: string }>(
      'SELECT id, email, password_hash, display_name FROM users WHERE email = ?',
      email,
    );
    const ok = await verifyPassword(password, row?.password_hash ?? (await DUMMY_HASH));
    if (!row || !ok) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    return { user: { id: row.id, email: row.email, displayName: row.display_name }, token: this.createSession(row.id) };
  }

  createSession(userId: string): string {
    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
    this.db.run('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', sha256(token), userId, now.toISOString(), expires.toISOString());
    return token;
  }

  userForToken(token: string | undefined): AuthUser | null {
    if (!token) return null;
    const row = this.db.get<{ id: string; email: string; display_name: string; expires_at: string }>(
      `SELECT u.id, u.email, u.display_name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
      sha256(token),
    );
    if (!row) return null;
    if (row.expires_at < new Date().toISOString()) {
      this.db.run('DELETE FROM sessions WHERE id = ?', sha256(token));
      return null;
    }
    return { id: row.id, email: row.email, displayName: row.display_name };
  }

  logout(token: string | undefined): void {
    if (token) this.db.run('DELETE FROM sessions WHERE id = ?', sha256(token));
  }

  async changePassword(userId: string, current: string, next: string): Promise<void> {
    const row = this.db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', userId)!;
    if (!(await verifyPassword(current, row.password_hash))) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
    this.db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(next), userId);
  }

  async deleteAccount(userId: string, password: string): Promise<void> {
    const row = this.db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', userId)!;
    if (!(await verifyPassword(password, row.password_hash))) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Password is incorrect');
    this.db.run('DELETE FROM users WHERE id = ?', userId); // cascades to every user-owned table
  }
}

export function safeTimezone(tz: string): string {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function sessionCookie(token: string, secure: boolean): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(secure: boolean): string {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}
