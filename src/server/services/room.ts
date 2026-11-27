import { randomUUID } from 'node:crypto';
import {
  AVATAR_SLOTS,
  DEFAULT_AVATAR,
  FLOORINGS,
  ITEM_MAP,
  PROGRESSIONS,
  ROOM_OBJECTS,
  ROOM_OBJECT_MAP,
  ROOM_THEMES,
  WALLPAPERS,
  describeProgress,
  validatePlacement,
  type AvatarConfig,
  type NextLevelInfo,
  type PlacedRect,
  type Zone,
} from '../../shared/catalog.ts';
import type { Database } from '../db/database.ts';
import { EventProcessor } from '../engine/processor.ts';
import { HttpError, notFound } from '../http/router.ts';

export interface RoomObjectState {
  key: string;
  kind: 'furniture' | 'decor';
  label: string;
  zone: Zone;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string | null;
  flipped: boolean;
  movable: boolean;
  level: number;
  progress: NextLevelInfo | null;
}

export interface RoomAppearance {
  themeId: string;
  wallColor: string;
  wallpaper: string;
  floorColor: string;
  flooring: string;
  rugColor: string;
}

export interface RoomState {
  appearance: RoomAppearance;
  objects: RoomObjectState[];
  availableDecor: { id: string; name: string; placed: boolean }[];
  layouts: { id: string; name: string; createdAt: string }[];
}

interface LayoutSnapshot {
  appearance: RoomAppearance;
  objects: { key: string; x: number; y: number; color: string | null; flipped: boolean }[];
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export class RoomService {
  private readonly processor: EventProcessor;

  constructor(private readonly db: Database) {
    this.processor = new EventProcessor(db);
  }

  get(userId: string): RoomState {
    const room = this.db.get<{ theme_id: string; wall_color: string; wallpaper: string; floor_color: string; flooring: string; rug_color: string }>(
      'SELECT * FROM rooms WHERE user_id = ?',
      userId,
    );
    if (!room) throw notFound('Room');
    const stats = this.processor.loadStats(userId);
    const levels = new Map(
      this.db.all<{ object_key: string; level: number }>('SELECT object_key, level FROM room_object_progress WHERE user_id = ?', userId).map((r) => [r.object_key, r.level]),
    );
    const rows = this.db.all<{ object_key: string; x: number; y: number; color: string | null; flipped: number; visible: number }>(
      'SELECT * FROM room_objects WHERE user_id = ? AND visible = 1',
      userId,
    );
    const objects: RoomObjectState[] = [];
    for (const r of rows) {
      const furniture = ROOM_OBJECT_MAP[r.object_key];
      const item = ITEM_MAP[r.object_key];
      if (furniture) {
        const prog = PROGRESSIONS.find((p) => p.objectKey === r.object_key);
        objects.push({
          key: r.object_key,
          kind: 'furniture',
          label: furniture.label,
          zone: furniture.zone,
          x: r.x,
          y: r.y,
          w: furniture.w,
          h: furniture.h,
          color: r.color,
          flipped: !!r.flipped,
          movable: furniture.movable,
          level: levels.get(r.object_key) ?? 1,
          progress: prog ? { ...describeProgress(prog, stats), level: levels.get(r.object_key) ?? 1 } : null,
        });
      } else if (item?.kind === 'decor') {
        objects.push({
          key: r.object_key, kind: 'decor', label: item.name, zone: item.zone!, x: r.x, y: r.y, w: item.w!, h: item.h!,
          color: r.color, flipped: !!r.flipped, movable: true, level: 1, progress: null,
        });
      }
    }
    const placed = new Set(objects.map((o) => o.key));
    const availableDecor = this.ownedItems(userId)
      .filter((id) => ITEM_MAP[id]?.kind === 'decor')
      .map((id) => ({ id, name: ITEM_MAP[id]!.name, placed: placed.has(id) }));
    const layouts = this.db
      .all<{ id: string; name: string; created_at: string }>('SELECT id, name, created_at FROM room_layouts WHERE user_id = ? ORDER BY created_at DESC', userId)
      .map((l) => ({ id: l.id, name: l.name, createdAt: l.created_at }));
    return {
      appearance: {
        themeId: room.theme_id,
        wallColor: room.wall_color,
        wallpaper: room.wallpaper,
        floorColor: room.floor_color,
        flooring: room.flooring,
        rugColor: room.rug_color,
      },
      objects,
      availableDecor,
      layouts,
    };
  }

  private ownedItems(userId: string): string[] {
    return this.db.all<{ item_id: string }>('SELECT item_id FROM inventory WHERE user_id = ?', userId).map((r) => r.item_id);
  }

  private rects(userId: string): PlacedRect[] {
    return this.get(userId).objects.map((o) => ({ key: o.key, zone: o.zone, x: o.x, y: o.y, w: o.w, h: o.h }));
  }

  moveObject(userId: string, key: string, patch: { x?: number; y?: number; color?: string | null; flipped?: boolean }): RoomState {
    const state = this.get(userId);
    const obj = state.objects.find((o) => o.key === key);
    if (!obj) throw notFound('Room object');
    if (patch.color !== undefined && patch.color !== null && !HEX.test(patch.color)) throw new HttpError(400, 'BAD_COLOR', 'Color must be #RRGGBB');
    const x = Math.round(patch.x ?? obj.x);
    const y = Math.round(patch.y ?? obj.y);
    if ((x !== obj.x || y !== obj.y) && !obj.movable) throw new HttpError(422, 'NOT_MOVABLE', `${obj.label} can’t be moved`);
    if (obj.w > 0) {
      const err = validatePlacement({ key, zone: obj.zone, x, y, w: obj.w, h: obj.h }, this.rects(userId));
      if (err) throw new HttpError(422, err, placementMessage(err));
    }
    this.db.run(
      'UPDATE room_objects SET x = ?, y = ?, color = ?, flipped = ? WHERE user_id = ? AND object_key = ?',
      x, y, patch.color !== undefined ? patch.color : obj.color, (patch.flipped ?? obj.flipped) ? 1 : 0, userId, key,
    );
    return this.get(userId);
  }

  placeDecor(userId: string, itemId: string, x: number, y: number): RoomState {
    const item = ITEM_MAP[itemId];
    if (!item || item.kind !== 'decor') throw notFound('Decor item');
    if (!this.ownedItems(userId).includes(itemId)) throw new HttpError(403, 'NOT_OWNED', 'You haven’t unlocked this item yet');
    const err = validatePlacement({ key: itemId, zone: item.zone!, x: Math.round(x), y: Math.round(y), w: item.w!, h: item.h! }, this.rects(userId));
    if (err) throw new HttpError(422, err, placementMessage(err));
    this.db.run(
      `INSERT INTO room_objects (user_id, object_key, x, y, color, flipped, visible) VALUES (?, ?, ?, ?, NULL, 0, 1)
       ON CONFLICT(user_id, object_key) DO UPDATE SET x = excluded.x, y = excluded.y, visible = 1`,
      userId, itemId, Math.round(x), Math.round(y),
    );
    return this.get(userId);
  }

  removeDecor(userId: string, itemId: string): RoomState {
    if (!ITEM_MAP[itemId] || ITEM_MAP[itemId]!.kind !== 'decor') throw new HttpError(422, 'NOT_REMOVABLE', 'Only decorations can be removed');
    this.db.run('DELETE FROM room_objects WHERE user_id = ? AND object_key = ?', userId, itemId);
    return this.get(userId);
  }

  /** Find a valid free spot for a decor item (used by "add decoration"). */
  suggestSpot(userId: string, itemId: string): { x: number; y: number } | null {
    const item = ITEM_MAP[itemId];
    if (!item || item.kind !== 'decor') throw notFound('Decor item');
    const rects = this.rects(userId);
    // Wall items: try rows from the top. Floor items: try baselines from the front of the room.
    const ys = item.zone === 'wall' ? [30, 120, 200, 260] : [605, 575, 545, 515, 485].map((bottom) => bottom - item.h!);
    for (const y of ys) {
      for (let x = 20; x + item.w! <= 980; x += 20) {
        if (!validatePlacement({ key: itemId, zone: item.zone!, x, y, w: item.w!, h: item.h! }, rects)) return { x, y };
      }
    }
    return null;
  }

  updateAppearance(userId: string, patch: Partial<RoomAppearance>): RoomState {
    const cur = this.get(userId).appearance;
    let next = { ...cur };
    if (patch.themeId && patch.themeId !== cur.themeId) {
      const theme = ROOM_THEMES.find((t) => t.id === patch.themeId);
      if (!theme) throw new HttpError(400, 'BAD_THEME', 'Unknown theme');
      next = { themeId: theme.id, wallColor: theme.wallColor, wallpaper: theme.wallpaper, floorColor: theme.floorColor, flooring: theme.flooring, rugColor: theme.rugColor };
    }
    next = { ...next, ...Object.fromEntries(Object.entries(patch).filter(([k, v]) => k !== 'themeId' && v !== undefined)) };
    for (const c of [next.wallColor, next.floorColor, next.rugColor]) if (!HEX.test(c)) throw new HttpError(400, 'BAD_COLOR', 'Colors must be #RRGGBB');
    if (!(WALLPAPERS as readonly string[]).includes(next.wallpaper)) throw new HttpError(400, 'BAD_WALLPAPER', 'Unknown wallpaper');
    if (!(FLOORINGS as readonly string[]).includes(next.flooring)) throw new HttpError(400, 'BAD_FLOORING', 'Unknown flooring');
    this.db.run(
      'UPDATE rooms SET theme_id = ?, wall_color = ?, wallpaper = ?, floor_color = ?, flooring = ?, rug_color = ?, updated_at = ? WHERE user_id = ?',
      next.themeId, next.wallColor, next.wallpaper, next.floorColor, next.flooring, next.rugColor, new Date().toISOString(), userId,
    );
    return this.get(userId);
  }

  saveLayout(userId: string, name: string): RoomState {
    const state = this.get(userId);
    const snapshot: LayoutSnapshot = {
      appearance: state.appearance,
      objects: state.objects.map((o) => ({ key: o.key, x: o.x, y: o.y, color: o.color, flipped: o.flipped })),
    };
    this.db.run(
      `INSERT INTO room_layouts (id, user_id, name, layout_json, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, name) DO UPDATE SET layout_json = excluded.layout_json, created_at = excluded.created_at`,
      randomUUID(), userId, name, JSON.stringify(snapshot), new Date().toISOString(),
    );
    return this.get(userId);
  }

  restoreLayout(userId: string, layoutId: string): RoomState {
    const row = this.db.get<{ layout_json: string }>('SELECT layout_json FROM room_layouts WHERE id = ? AND user_id = ?', layoutId, userId);
    if (!row) throw notFound('Layout');
    const snap = JSON.parse(row.layout_json) as LayoutSnapshot;
    const owned = new Set(this.ownedItems(userId));
    this.db.transaction(() => {
      const a = snap.appearance;
      this.db.run(
        'UPDATE rooms SET theme_id = ?, wall_color = ?, wallpaper = ?, floor_color = ?, flooring = ?, rug_color = ?, updated_at = ? WHERE user_id = ?',
        a.themeId, a.wallColor, a.wallpaper, a.floorColor, a.flooring, a.rugColor, new Date().toISOString(), userId,
      );
      // Remove decor that is not in the snapshot; core furniture is always kept.
      const decorInSnap = new Set(snap.objects.map((o) => o.key).filter((k) => ITEM_MAP[k]));
      for (const r of this.db.all<{ object_key: string }>('SELECT object_key FROM room_objects WHERE user_id = ?', userId)) {
        if (ITEM_MAP[r.object_key] && !decorInSnap.has(r.object_key)) this.db.run('DELETE FROM room_objects WHERE user_id = ? AND object_key = ?', userId, r.object_key);
      }
      for (const o of snap.objects) {
        if (!ROOM_OBJECT_MAP[o.key] && !owned.has(o.key)) continue;
        this.db.run(
          `INSERT INTO room_objects (user_id, object_key, x, y, color, flipped, visible) VALUES (?, ?, ?, ?, ?, ?, 1)
           ON CONFLICT(user_id, object_key) DO UPDATE SET x = excluded.x, y = excluded.y, color = excluded.color, flipped = excluded.flipped, visible = 1`,
          userId, o.key, o.x, o.y, o.color, o.flipped ? 1 : 0,
        );
      }
    });
    return this.get(userId);
  }

  deleteLayout(userId: string, layoutId: string): RoomState {
    const r = this.db.run('DELETE FROM room_layouts WHERE id = ? AND user_id = ?', layoutId, userId);
    if (r.changes === 0) throw notFound('Layout');
    return this.get(userId);
  }

  /** Put every piece of furniture back where it started and clear decorations. Progress is untouched. */
  resetLayout(userId: string): RoomState {
    this.db.transaction(() => {
      this.db.run('DELETE FROM room_objects WHERE user_id = ?', userId);
      for (const o of ROOM_OBJECTS) {
        this.db.run('INSERT INTO room_objects (user_id, object_key, x, y, color, flipped, visible) VALUES (?, ?, ?, ?, ?, 0, 1)', userId, o.key, o.defaultX, o.defaultY, o.defaultColor);
      }
    });
    return this.get(userId);
  }
}

function placementMessage(err: string): string {
  switch (err) {
    case 'OUT_OF_BOUNDS':
      return 'That spot is outside the room';
    case 'WRONG_ZONE':
      return 'That item belongs on the other surface (wall or floor)';
    case 'COLLISION':
      return 'Something is already there';
    default:
      return 'Invalid placement';
  }
}

// ---------------------------------------------------------------------------
// Avatar
// ---------------------------------------------------------------------------

export class AvatarService {
  constructor(private readonly db: Database) {}

  get(userId: string): { config: AvatarConfig; presets: { id: string; name: string; config: AvatarConfig }[]; owned: string[] } {
    const row = this.db.get<{ config_json: string }>('SELECT config_json FROM avatars WHERE user_id = ?', userId);
    const config = { ...DEFAULT_AVATAR, ...(row ? (JSON.parse(row.config_json) as AvatarConfig) : {}) };
    const presets = this.db
      .all<{ id: string; name: string; config_json: string }>('SELECT id, name, config_json FROM avatar_presets WHERE user_id = ? ORDER BY created_at', userId)
      .map((p) => ({ id: p.id, name: p.name, config: JSON.parse(p.config_json) as AvatarConfig }));
    const owned = this.db.all<{ item_id: string }>('SELECT item_id FROM inventory WHERE user_id = ?', userId).map((r) => r.item_id);
    return { config, presets, owned };
  }

  /** Validates that every equipped item exists, fits its slot, and is owned. */
  private check(userId: string, config: AvatarConfig): void {
    const owned = new Set(this.get(userId).owned);
    for (const { slot } of AVATAR_SLOTS) {
      const itemId = config[slot] as string;
      const item = ITEM_MAP[itemId];
      if (!item || item.kind !== 'avatar' || item.slot !== slot) throw new HttpError(400, 'BAD_ITEM', `“${itemId}” can’t be worn as ${slot}`);
      if (!owned.has(itemId)) throw new HttpError(403, 'NOT_OWNED', `You haven’t unlocked ${item.name} yet`);
    }
  }

  update(userId: string, config: AvatarConfig) {
    this.check(userId, config);
    this.db.run('UPDATE avatars SET config_json = ?, updated_at = ? WHERE user_id = ?', JSON.stringify(config), new Date().toISOString(), userId);
    return this.get(userId);
  }

  savePreset(userId: string, name: string, config: AvatarConfig) {
    this.check(userId, config);
    const count = this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM avatar_presets WHERE user_id = ?', userId)!.n;
    if (count >= 12) throw new HttpError(422, 'TOO_MANY_PRESETS', 'You can keep up to 12 outfits');
    this.db.run(
      `INSERT INTO avatar_presets (id, user_id, name, config_json, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, name) DO UPDATE SET config_json = excluded.config_json`,
      randomUUID(), userId, name, JSON.stringify(config), new Date().toISOString(),
    );
    return this.get(userId);
  }

  deletePreset(userId: string, id: string) {
    const r = this.db.run('DELETE FROM avatar_presets WHERE id = ? AND user_id = ?', id, userId);
    if (r.changes === 0) throw notFound('Outfit');
    return this.get(userId);
  }
}
