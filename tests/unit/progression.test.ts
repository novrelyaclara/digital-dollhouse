import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PROGRESSION_MAP, ROOM_OBJECTS, computeObjectLevel, describeProgress, emptyStats, levelForXp, sessionXp,
  validatePlacement, xpForLevel, ITEMS, ACHIEVEMENTS, ITEM_MAP,
} from '../../src/shared/catalog.ts';
import { computeStreak, longestStreak, occurrenceKeyFor } from '../../src/shared/schedule.ts';
import { isoWeekKey } from '../../src/shared/dates.ts';

describe('XP and levels', () => {
  it('level thresholds are monotonic and invertible', () => {
    for (let l = 1; l < 30; l++) {
      assert.ok(xpForLevel(l + 1) > xpForLevel(l));
      assert.equal(levelForXp(xpForLevel(l)), l);
      assert.equal(levelForXp(xpForLevel(l + 1) - 1), l);
    }
  });
  it('session XP is clamped', () => {
    assert.equal(sessionXp(1), 5);
    assert.equal(sessionXp(45), 45);
    assert.equal(sessionXp(600), 120);
  });
});

describe('room progression', () => {
  const book = PROGRESSION_MAP.bookshelf!;
  it('first focused session grows the bookshelf to level 2', () => {
    const s = { ...emptyStats(), study_minutes: 25, learning_days: 1 };
    assert.equal(computeObjectLevel(book, s), 2);
  });
  it('requires consistency (distinct days), not just volume', () => {
    // 10 hours crammed into one day is not enough for level 3.
    const crammed = { ...emptyStats(), study_minutes: 600, learning_days: 1 };
    assert.equal(computeObjectLevel(book, crammed), 2);
    const spread = { ...crammed, learning_days: 3 };
    assert.equal(computeObjectLevel(book, spread), 3);
  });
  it('describes the next threshold transparently', () => {
    const d = describeProgress(book, { ...emptyStats(), study_minutes: 60, learning_days: 1 });
    assert.equal(d.level, 2);
    assert.equal(d.scoreNeeded, 5);
    assert.equal(d.gateNeeded, 3);
    assert.ok(d.progress > 0 && d.progress < 1);
  });
  it('max level reports full progress', () => {
    const s = { ...emptyStats(), study_minutes: 100_000, learning_days: 100 };
    assert.equal(describeProgress(book, s).progress, 1);
    assert.equal(describeProgress(book, s).nextLevel, null);
  });
});

describe('catalog integrity', () => {
  it('default room layout is valid with no collisions', () => {
    const rects = ROOM_OBJECTS.filter((o) => o.w > 0).map((o) => ({ key: o.key, zone: o.zone, x: o.defaultX, y: o.defaultY, w: o.w, h: o.h }));
    for (const r of rects) assert.equal(validatePlacement(r, rects), null, `${r.key} is invalid by default`);
  });
  it('every achievement reward is a real item', () => {
    for (const a of ACHIEVEMENTS) if (a.rewardItemId) assert.ok(ITEM_MAP[a.rewardItemId], a.rewardItemId);
    assert.equal(new Set(ITEMS.map((i) => i.id)).size, ITEMS.length);
  });
  it('placement validation catches collisions, bounds and zones', () => {
    const desk = { key: 'desk', zone: 'floor' as const, x: 200, y: 300, w: 230, h: 190 };
    assert.equal(validatePlacement({ ...desk, key: 'b', x: 250 }, [desk]), 'COLLISION');
    assert.equal(validatePlacement({ ...desk, x: 900 }, []), 'OUT_OF_BOUNDS');
    assert.equal(validatePlacement({ ...desk, y: 20 }, []), 'WRONG_ZONE');
    assert.equal(validatePlacement({ key: 'p', zone: 'wall', x: 10, y: 300, w: 80, h: 100 }, []), 'WRONG_ZONE');
  });
});

describe('schedules and streaks', () => {
  const daily = { frequency: 'daily' as const, daysOfWeek: [], startDate: '2026-11-01', endDate: null };
  const mwf = { frequency: 'weekly' as const, daysOfWeek: [1, 3, 5], startDate: '2026-11-01', endDate: null };
  it('occurrence keys', () => {
    assert.equal(occurrenceKeyFor(daily, '2026-11-27'), '2026-11-27');
    assert.equal(occurrenceKeyFor(daily, '2026-10-01'), null);
    assert.equal(occurrenceKeyFor(mwf, '2026-11-28'), null); // Saturday
    assert.equal(occurrenceKeyFor({ ...daily, frequency: 'once' }, '2026-11-27'), 'once');
  });
  it('daily streak breaks on a gap', () => {
    const done = new Set(['2026-11-24', '2026-11-25', '2026-11-27']);
    assert.equal(computeStreak(daily, done, '2026-11-27'), 1);
    done.add('2026-11-26');
    assert.equal(computeStreak(daily, done, '2026-11-27'), 4);
  });
  it('weekly streak skips unscheduled days', () => {
    const done = new Set(['2026-11-23', '2026-11-25', '2026-11-27']); // Mon Wed Fri
    assert.equal(computeStreak(mwf, done, '2026-11-27'), 3);
    assert.equal(longestStreak(mwf, done), 3);
  });
  it('ISO week keys', () => {
    assert.equal(isoWeekKey('2026-11-27'), '2026-W48');
    assert.equal(isoWeekKey('2027-01-01'), '2026-W53');
  });
});
