import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACHIEVEMENTS, ITEMS } from '../../shared/catalog.ts';
import { RULES } from '../engine/rules.ts';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

export type Row = Record<string, SQLInputValue>;
export type Param = SQLInputValue;

/**
 * Thin data-access wrapper around node:sqlite.
 *
 * All SQL lives in services; this class only provides typed helpers, migrations,
 * and a transaction primitive. Swapping to PostgreSQL means re-implementing this
 * class (plus dialect tweaks in the migration), not touching business logic.
 */
export class Database {
  readonly raw: DatabaseSync;
  private txDepth = 0;

  constructor(readonly path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.raw.exec('PRAGMA busy_timeout = 5000;');
    if (path !== ':memory:') this.raw.exec('PRAGMA journal_mode = WAL;');
  }

  all<T = Row>(sql: string, ...params: Param[]): T[] {
    return this.raw.prepare(sql).all(...params) as T[];
  }

  get<T = Row>(sql: string, ...params: Param[]): T | undefined {
    return this.raw.prepare(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: Param[]): { changes: number } {
    const r = this.raw.prepare(sql).run(...params);
    return { changes: Number(r.changes) };
  }

  /**
   * Run fn inside a transaction. BEGIN IMMEDIATE takes the write lock up front so two
   * processes completing the same activity serialize instead of interleaving reads.
   * Nested calls join the outer transaction.
   */
  transaction<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      this.txDepth++;
      try {
        return fn();
      } finally {
        this.txDepth--;
      }
    }
    this.raw.exec('BEGIN IMMEDIATE');
    this.txDepth = 1;
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    } finally {
      this.txDepth = 0;
    }
  }

  migrate(): string[] {
    this.raw.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    const applied = new Set(this.all<{ name: string }>('SELECT name FROM schema_migrations').map((r) => r.name));
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    const ran: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      this.transaction(() => {
        this.raw.exec(sql);
        this.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', file, new Date().toISOString());
      });
      ran.push(file);
    }
    this.seedCatalog();
    return ran;
  }

  /** Upsert static catalog rows so foreign keys and rule records stay in sync with code. */
  private seedCatalog(): void {
    this.transaction(() => {
      for (const i of ITEMS) {
        this.run(
          `INSERT INTO unlockable_items (id, name, kind, slot, is_default, description) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, slot=excluded.slot, is_default=excluded.is_default, description=excluded.description`,
          i.id, i.name, i.kind, i.slot ?? null, i.default ? 1 : 0, i.description,
        );
      }
      for (const a of ACHIEVEMENTS) {
        this.run(
          `INSERT INTO achievements (id, name, description, stat, threshold, reward_item, icon) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, stat=excluded.stat, threshold=excluded.threshold, reward_item=excluded.reward_item, icon=excluded.icon`,
          a.id, a.name, a.description, a.stat, a.threshold, a.rewardItemId, a.icon,
        );
      }
      for (const r of RULES) {
        this.run(
          `INSERT INTO rule_definitions (id, version, description, triggers, enabled) VALUES (?, ?, ?, ?, 1)
           ON CONFLICT(id) DO UPDATE SET version=excluded.version, description=excluded.description, triggers=excluded.triggers`,
          r.id, r.version, r.description, JSON.stringify(r.triggers),
        );
      }
    });
  }

  close(): void {
    this.raw.close();
  }
}

export function openDatabase(path: string): Database {
  const db = new Database(path);
  db.migrate();
  return db;
}
