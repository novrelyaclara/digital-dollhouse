/**
 * The game catalog: every piece of static, data-driven game design lives here.
 * Shared by the server (authoritative calculations) and the client (display,
 * transparent progression thresholds). Nothing in here touches I/O.
 */

// ---------------------------------------------------------------------------
// Activity categories and XP tracks
// ---------------------------------------------------------------------------

export const XP_TRACKS = ['academic', 'fitness', 'creativity', 'wellness', 'general'] as const;
export type XpTrack = (typeof XP_TRACKS)[number];

export const CATEGORIES = [
  'academics',
  'work',
  'fitness',
  'wellness',
  'reading',
  'creativity',
  'social',
  'growth',
  'sleep',
  'household',
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface CategoryInfo {
  id: Category;
  label: string;
  emoji: string;
  color: string;
  track: XpTrack;
}

export const CATEGORY_INFO: Record<Category, CategoryInfo> = {
  academics: { id: 'academics', label: 'Academics', emoji: '📚', color: '#CFC7EA', track: 'academic' },
  work: { id: 'work', label: 'Work', emoji: '💼', color: '#D8CFC4', track: 'general' },
  fitness: { id: 'fitness', label: 'Fitness', emoji: '🏃', color: '#C6D6BE', track: 'fitness' },
  wellness: { id: 'wellness', label: 'Health & wellness', emoji: '🌿', color: '#BFDCD6', track: 'wellness' },
  reading: { id: 'reading', label: 'Reading', emoji: '📖', color: '#F5E4A7', track: 'academic' },
  creativity: { id: 'creativity', label: 'Creativity', emoji: '🎨', color: '#F3C8D5', track: 'creativity' },
  social: { id: 'social', label: 'Social life', emoji: '💌', color: '#F2CDB8', track: 'wellness' },
  growth: { id: 'growth', label: 'Personal development', emoji: '🌱', color: '#DCE7C2', track: 'general' },
  sleep: { id: 'sleep', label: 'Sleep', emoji: '🌙', color: '#C9CFE8', track: 'wellness' },
  household: { id: 'household', label: 'Household', emoji: '🧺', color: '#E8D9C9', track: 'general' },
};

export const TRACK_INFO: Record<XpTrack, { label: string; color: string }> = {
  academic: { label: 'Academic', color: '#9C8FD0' },
  fitness: { label: 'Fitness', color: '#86A878' },
  creativity: { label: 'Creativity', color: '#D99BAD' },
  wellness: { label: 'Wellness', color: '#6FA9A0' },
  general: { label: 'General', color: '#C9A24A' },
};

// ---------------------------------------------------------------------------
// XP and levels (transparent, configurable)
// ---------------------------------------------------------------------------

export const XP_CONFIG = {
  /** XP per minute of a duration-based session. */
  perMinute: 1,
  /** Minimum and maximum XP for a single completion. */
  minPerCompletion: 5,
  maxPerCompletion: 120,
  /** Completions shorter than the study threshold still earn a little general XP. */
  shortSessionMultiplier: 0.5,
  /** Flat bonus for completing a scheduled recurring occurrence. */
  consistencyBonus: 10,
  /** Extra consistency XP per streak day, capped. */
  streakBonusPerDay: 2,
  streakBonusCap: 7,
  /** Hard ceiling of XP per track per calendar day, so mass-clicking cannot farm XP. */
  dailyTrackCap: 300,
  sleepGoodNightXp: 15,
  journalXp: 5,
  questXp: 20,
  weeklyQuestXp: 60,
  /** A study session must be at least this long to count as focused study. */
  studyMinMinutes: 25,
  /** Sleep in this range (hours) counts as a good night. */
  goodSleepMin: 7,
  goodSleepMax: 9.5,
} as const;

/** Total XP needed to *reach* a level. Level 1 = 0, 2 = 100, 3 = 300, 4 = 600 ... */
export function xpForLevel(level: number): number {
  return 50 * level * (level - 1);
}

export function levelForXp(totalXp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= totalXp) level++;
  return level;
}

export function sessionXp(durationMinutes: number): number {
  const raw = Math.round(durationMinutes * XP_CONFIG.perMinute);
  return Math.max(XP_CONFIG.minPerCompletion, Math.min(XP_CONFIG.maxPerCompletion, raw));
}

// ---------------------------------------------------------------------------
// Stats tracked per user (the inputs to progression)
// ---------------------------------------------------------------------------

export const STAT_KEYS = [
  'total_completions',
  'active_days',
  'study_minutes',
  'study_sessions',
  'study_days',
  'learning_days',
  'reading_minutes',
  'reading_sessions',
  'fitness_minutes',
  'fitness_sessions',
  'fitness_days',
  'creativity_minutes',
  'creativity_sessions',
  'recurring_completions',
  'consistency_days',
  'best_streak',
  'sleep_logs',
  'good_sleep_nights',
  'journal_entries',
  'achievements_unlocked',
  'quests_completed',
  'total_xp',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

export function emptyStats(): Stats {
  return Object.fromEntries(STAT_KEYS.map((k) => [k, 0])) as Stats;
}

export const STAT_LABELS: Record<StatKey, string> = {
  total_completions: 'activities completed',
  active_days: 'active days',
  study_minutes: 'minutes of focused study',
  study_sessions: 'focused study sessions',
  study_days: 'days with focused study',
  learning_days: 'days of study or reading',
  reading_minutes: 'minutes of reading',
  reading_sessions: 'reading sessions',
  fitness_minutes: 'minutes of exercise',
  fitness_sessions: 'workouts',
  fitness_days: 'days with exercise',
  creativity_minutes: 'creative minutes',
  creativity_sessions: 'creative sessions',
  recurring_completions: 'routine completions',
  consistency_days: 'days you kept a routine',
  best_streak: 'best streak',
  sleep_logs: 'nights logged',
  good_sleep_nights: 'good nights of sleep',
  journal_entries: 'journal entries',
  achievements_unlocked: 'achievements',
  quests_completed: 'quests completed',
  total_xp: 'total XP',
};

// ---------------------------------------------------------------------------
// Room objects and data-driven progression
// ---------------------------------------------------------------------------

export type Zone = 'wall' | 'floor';

export interface RoomObjectDef {
  key: string;
  label: string;
  description: string;
  zone: Zone;
  movable: boolean;
  /** Footprint in room units (room viewBox is ROOM_WIDTH x ROOM_HEIGHT). */
  w: number;
  h: number;
  defaultX: number;
  defaultY: number;
  colorable: boolean;
  defaultColor: string;
  /** Activity categories this object reflects (used for contextual panels). */
  categories: Category[];
}

export const ROOM_WIDTH = 1000;
export const ROOM_HEIGHT = 620;
export const WALL_BOTTOM = 400;

export const ROOM_OBJECTS: RoomObjectDef[] = [
  { key: 'window', label: 'Window', description: 'Shows the sky outside — it follows your local time of day.', zone: 'wall', movable: true, w: 170, h: 190, defaultX: 400, defaultY: 50, colorable: true, defaultColor: '#FFF8F0', categories: [] },
  { key: 'calendar', label: 'Calendar', description: 'Your upcoming activities and deadlines.', zone: 'wall', movable: true, w: 90, h: 110, defaultX: 610, defaultY: 70, colorable: true, defaultColor: '#F3C8D5', categories: [] },
  { key: 'wall_art', label: 'Wall art', description: 'Fills with artwork as you spend time on creative work.', zone: 'wall', movable: true, w: 130, h: 100, defaultX: 140, defaultY: 70, colorable: true, defaultColor: '#D99BAD', categories: ['creativity'] },
  { key: 'trophy_shelf', label: 'Trophy shelf', description: 'Displays the achievements you have earned.', zone: 'wall', movable: true, w: 170, h: 80, defaultX: 760, defaultY: 90, colorable: true, defaultColor: '#795C52', categories: [] },
  { key: 'bookshelf', label: 'Bookshelf', description: 'Grows with cumulative study and reading time — and with how many different days you show up.', zone: 'floor', movable: true, w: 150, h: 290, defaultX: 30, defaultY: 230, colorable: true, defaultColor: '#A07B6C', categories: ['academics', 'reading'] },
  { key: 'desk', label: 'Desk', description: 'Develops as you complete focused study sessions on separate days.', zone: 'floor', movable: true, w: 230, h: 190, defaultX: 200, defaultY: 300, colorable: true, defaultColor: '#C9A88E', categories: ['academics', 'work'] },
  { key: 'bed', label: 'Bed', description: 'Gets cosier as you log nights of good sleep.', zone: 'floor', movable: true, w: 300, h: 170, defaultX: 690, defaultY: 360, colorable: true, defaultColor: '#F3C8D5', categories: ['sleep'] },
  { key: 'wardrobe', label: 'Wardrobe', description: 'Opens your outfits and avatar customization.', zone: 'floor', movable: true, w: 140, h: 280, defaultX: 450, defaultY: 230, colorable: true, defaultColor: '#CFC7EA', categories: [] },
  { key: 'plant', label: 'Plant', description: 'Grows on consistency: days you keep a recurring routine, and your best streak.', zone: 'floor', movable: true, w: 80, h: 150, defaultX: 600, defaultY: 390, colorable: true, defaultColor: '#E7B9A0', categories: ['wellness', 'growth'] },
  { key: 'fitness_corner', label: 'Fitness corner', description: 'Evolves with exercise minutes on separate days.', zone: 'floor', movable: true, w: 170, h: 90, defaultX: 230, defaultY: 510, colorable: true, defaultColor: '#C6D6BE', categories: ['fitness'] },
  { key: 'pet_corner', label: 'Pet corner', description: 'Your companion gets happier on every active day.', zone: 'floor', movable: true, w: 120, h: 90, defaultX: 40, defaultY: 525, colorable: true, defaultColor: '#F5E4A7', categories: [] },
  { key: 'rug', label: 'Rug', description: 'A floor decoration. Change its color to match your style.', zone: 'floor', movable: false, w: 0, h: 0, defaultX: 0, defaultY: 0, colorable: true, defaultColor: '#D99BAD', categories: [] },
];

export const ROOM_OBJECT_MAP: Record<string, RoomObjectDef> = Object.fromEntries(ROOM_OBJECTS.map((o) => [o.key, o]));

export interface ProgressionTerm {
  stat: StatKey;
  /** score contribution = stat / per */
  per: number;
}

export interface ProgressionGate {
  stat: StatKey;
  /** min[level-1] = minimum stat value required to be at that level */
  min: number[];
}

export interface ProgressionDef {
  objectKey: string;
  unit: string;
  terms: ProgressionTerm[];
  /** thresholds[level-1] = score required to reach that level. thresholds[0] is always 0. */
  thresholds: number[];
  gate?: ProgressionGate;
  levelNames: string[];
}

export const MAX_OBJECT_LEVEL = 5;

export const PROGRESSIONS: ProgressionDef[] = [
  {
    objectKey: 'bookshelf',
    unit: 'learning points (1 per study hour, 1 per 30 reading minutes)',
    terms: [
      { stat: 'study_minutes', per: 60 },
      { stat: 'reading_minutes', per: 30 },
    ],
    // Level 2 arrives with the first focused session (25 min = 0.42 points), so the shelf reacts immediately.
    thresholds: [0, 0.4, 5, 15, 40],
    gate: { stat: 'learning_days', min: [0, 1, 3, 7, 14] },
    levelNames: ['Empty shelf', 'A few books', 'Partially filled', 'Full bookshelf', 'Academic library'],
  },
  {
    objectKey: 'desk',
    unit: 'focused study sessions',
    terms: [{ stat: 'study_sessions', per: 1 }],
    thresholds: [0, 3, 10, 25, 50],
    gate: { stat: 'study_days', min: [0, 2, 5, 10, 20] },
    levelNames: ['Bare desk', 'Lamp & notebook', 'Organised workspace', 'Study station', 'Scholar’s desk'],
  },
  {
    objectKey: 'plant',
    unit: 'days you kept a routine',
    terms: [{ stat: 'consistency_days', per: 1 }],
    thresholds: [0, 2, 5, 10, 21],
    gate: { stat: 'best_streak', min: [0, 0, 2, 4, 7] },
    levelNames: ['Seedling', 'Small plant', 'Growing plant', 'Mature plant', 'Blooming plant'],
  },
  {
    objectKey: 'fitness_corner',
    unit: 'fitness points (1 per 30 exercise minutes)',
    terms: [{ stat: 'fitness_minutes', per: 30 }],
    thresholds: [0, 2, 6, 15, 30],
    gate: { stat: 'fitness_days', min: [0, 1, 3, 6, 12] },
    levelNames: ['Empty corner', 'Yoga mat', 'Mat & weights', 'Home gym', 'Training studio'],
  },
  {
    objectKey: 'bed',
    unit: 'good nights of sleep (7–9.5 h)',
    terms: [{ stat: 'good_sleep_nights', per: 1 }],
    thresholds: [0, 2, 5, 10, 20],
    levelNames: ['Simple bed', 'Fresh pillows', 'Cosy quilt', 'Canopy bed', 'Dream bed'],
  },
  {
    objectKey: 'trophy_shelf',
    unit: 'achievements',
    terms: [{ stat: 'achievements_unlocked', per: 1 }],
    thresholds: [0, 1, 3, 6, 10],
    levelNames: ['Empty shelf', 'First trophy', 'Small collection', 'Trophy wall', 'Hall of fame'],
  },
  {
    objectKey: 'wall_art',
    unit: 'creative points (1 per 30 creative minutes)',
    terms: [{ stat: 'creativity_minutes', per: 30 }],
    thresholds: [0, 1, 4, 10, 20],
    levelNames: ['Blank frame', 'First sketch', 'Small gallery', 'Gallery wall', 'Masterpiece'],
  },
  {
    objectKey: 'pet_corner',
    unit: 'active days',
    terms: [{ stat: 'active_days', per: 1 }],
    thresholds: [0, 2, 5, 10, 20],
    levelNames: ['Sleepy', 'Curious', 'Playful', 'Happy', 'Overjoyed'],
  },
];

export const PROGRESSION_MAP: Record<string, ProgressionDef> = Object.fromEntries(PROGRESSIONS.map((p) => [p.objectKey, p]));

export function progressionScore(def: ProgressionDef, stats: Stats): number {
  return def.terms.reduce((sum, t) => sum + stats[t.stat] / t.per, 0);
}

/** Pure, deterministic level calculation from stats. */
export function computeObjectLevel(def: ProgressionDef, stats: Stats): number {
  const score = progressionScore(def, stats);
  let level = 1;
  for (let l = 2; l <= MAX_OBJECT_LEVEL; l++) {
    const needScore = def.thresholds[l - 1] ?? Infinity;
    const needGate = def.gate ? (def.gate.min[l - 1] ?? Infinity) : 0;
    const gateValue = def.gate ? stats[def.gate.stat] : 0;
    if (score >= needScore && gateValue >= needGate) level = l;
    else break;
  }
  return level;
}

export interface NextLevelInfo {
  level: number;
  name: string;
  nextLevel: number | null;
  nextName: string | null;
  score: number;
  scoreNeeded: number | null;
  gateStat: StatKey | null;
  gateValue: number | null;
  gateNeeded: number | null;
  /** 0..1 progress to the next level, using the weaker of score and gate. */
  progress: number;
}

export function describeProgress(def: ProgressionDef, stats: Stats): NextLevelInfo {
  const level = computeObjectLevel(def, stats);
  const score = progressionScore(def, stats);
  const name = def.levelNames[level - 1] ?? '';
  if (level >= MAX_OBJECT_LEVEL) {
    return { level, name, nextLevel: null, nextName: null, score, scoreNeeded: null, gateStat: null, gateValue: null, gateNeeded: null, progress: 1 };
  }
  const prevScore = def.thresholds[level - 1] ?? 0;
  const scoreNeeded = def.thresholds[level] ?? 0;
  const scoreProgress = scoreNeeded > prevScore ? (score - prevScore) / (scoreNeeded - prevScore) : 1;
  let gateProgress = 1;
  let gateNeeded: number | null = null;
  let gateValue: number | null = null;
  if (def.gate) {
    gateNeeded = def.gate.min[level] ?? 0;
    gateValue = stats[def.gate.stat];
    gateProgress = gateNeeded > 0 ? gateValue / gateNeeded : 1;
  }
  return {
    level,
    name,
    nextLevel: level + 1,
    nextName: def.levelNames[level] ?? null,
    score,
    scoreNeeded,
    gateStat: def.gate?.stat ?? null,
    gateValue,
    gateNeeded,
    progress: Math.max(0, Math.min(1, Math.min(scoreProgress, gateProgress))),
  };
}

// ---------------------------------------------------------------------------
// Unlockable items (room decor and avatar cosmetics)
// ---------------------------------------------------------------------------

export type ItemKind = 'decor' | 'avatar';
export type AvatarSlot = 'hairStyle' | 'top' | 'bottom' | 'shoes' | 'headwear' | 'accessory' | 'bag';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  slot?: AvatarSlot;
  /** For decor: footprint and zone. */
  zone?: Zone;
  w?: number;
  h?: number;
  default: boolean;
  description: string;
}

export const ITEMS: ItemDef[] = [
  // Avatar defaults
  { id: 'hair_bob', name: 'Bob', kind: 'avatar', slot: 'hairStyle', default: true, description: 'A neat chin-length bob.' },
  { id: 'hair_long', name: 'Long waves', kind: 'avatar', slot: 'hairStyle', default: true, description: 'Soft long waves.' },
  { id: 'hair_buns', name: 'Space buns', kind: 'avatar', slot: 'hairStyle', default: true, description: 'Two playful buns.' },
  { id: 'hair_short', name: 'Short crop', kind: 'avatar', slot: 'hairStyle', default: true, description: 'Short and tidy.' },
  { id: 'hair_ponytail', name: 'Ponytail', kind: 'avatar', slot: 'hairStyle', default: true, description: 'High ponytail.' },
  { id: 'hair_curly', name: 'Curls', kind: 'avatar', slot: 'hairStyle', default: true, description: 'Voluminous curls.' },
  { id: 'top_tee', name: 'Everyday tee', kind: 'avatar', slot: 'top', default: true, description: 'A comfy t-shirt.' },
  { id: 'top_sweater', name: 'Knit sweater', kind: 'avatar', slot: 'top', default: true, description: 'A chunky knit.' },
  { id: 'top_hoodie', name: 'Hoodie', kind: 'avatar', slot: 'top', default: true, description: 'For late study nights.' },
  { id: 'top_blouse', name: 'Collared blouse', kind: 'avatar', slot: 'top', default: true, description: 'Peter-pan collar.' },
  { id: 'bottom_skirt', name: 'A-line skirt', kind: 'avatar', slot: 'bottom', default: true, description: 'Classic A-line.' },
  { id: 'bottom_jeans', name: 'Straight jeans', kind: 'avatar', slot: 'bottom', default: true, description: 'Everyday denim.' },
  { id: 'bottom_shorts', name: 'Shorts', kind: 'avatar', slot: 'bottom', default: true, description: 'Summer shorts.' },
  { id: 'shoes_sneakers', name: 'Sneakers', kind: 'avatar', slot: 'shoes', default: true, description: 'Go-anywhere sneakers.' },
  { id: 'shoes_boots', name: 'Ankle boots', kind: 'avatar', slot: 'shoes', default: true, description: 'Little boots.' },
  { id: 'shoes_flats', name: 'Ballet flats', kind: 'avatar', slot: 'shoes', default: true, description: 'Soft flats.' },
  { id: 'head_none', name: 'No headwear', kind: 'avatar', slot: 'headwear', default: true, description: '' },
  { id: 'head_bow', name: 'Hair bow', kind: 'avatar', slot: 'headwear', default: true, description: 'A big satin bow.' },
  { id: 'acc_none', name: 'No accessory', kind: 'avatar', slot: 'accessory', default: true, description: '' },
  { id: 'acc_glasses', name: 'Round glasses', kind: 'avatar', slot: 'accessory', default: true, description: 'Round frames.' },
  { id: 'bag_none', name: 'No bag', kind: 'avatar', slot: 'bag', default: true, description: '' },
  { id: 'bag_tote', name: 'Canvas tote', kind: 'avatar', slot: 'bag', default: true, description: 'Holds all the books.' },
  // Avatar unlockables
  { id: 'top_blazer', name: 'Scholar blazer', kind: 'avatar', slot: 'top', default: false, description: 'Earned through 20 hours of focused study.' },
  { id: 'top_sporty', name: 'Sporty zip-up', kind: 'avatar', slot: 'top', default: false, description: 'Earned by completing workouts.' },
  { id: 'bottom_overalls', name: 'Painter overalls', kind: 'avatar', slot: 'bottom', default: false, description: 'Earned through creative sessions.' },
  { id: 'head_beret', name: 'Beret', kind: 'avatar', slot: 'headwear', default: false, description: 'Earned at 1,000 total XP.' },
  { id: 'head_crown', name: 'Flower crown', kind: 'avatar', slot: 'headwear', default: false, description: 'Earned by keeping a 7-day streak.' },
  { id: 'head_cap', name: 'Sleep cap', kind: 'avatar', slot: 'headwear', default: false, description: 'Earned with good sleep.' },
  { id: 'acc_star', name: 'Star hair clip', kind: 'avatar', slot: 'accessory', default: false, description: 'Earned by keeping a 3-day streak.' },
  { id: 'acc_scarf', name: 'Cosy scarf', kind: 'avatar', slot: 'accessory', default: false, description: 'Earned by writing reflections.' },
  { id: 'bag_backpack', name: 'Book backpack', kind: 'avatar', slot: 'bag', default: false, description: 'Earned by reading regularly.' },
  // Decor unlockables (placeable in the room)
  { id: 'decor_poster', name: 'Sunrise poster', kind: 'decor', zone: 'wall', w: 80, h: 100, default: false, description: 'Earned by completing your very first activity.' },
  { id: 'decor_globe', name: 'Desk globe', kind: 'decor', zone: 'floor', w: 60, h: 80, default: false, description: 'Earned with 5 hours of focused study.' },
  { id: 'decor_moonlamp', name: 'Moon lamp', kind: 'decor', zone: 'floor', w: 50, h: 110, default: false, description: 'Earned by logging 3 good nights of sleep.' },
  { id: 'decor_easel', name: 'Easel', kind: 'decor', zone: 'floor', w: 80, h: 150, default: false, description: 'Earned through 3 creative sessions.' },
  { id: 'decor_cactus', name: 'Tiny cactus', kind: 'decor', zone: 'floor', w: 45, h: 60, default: false, description: 'Earned by keeping a routine 3 days in a row.' },
  { id: 'decor_garland', name: 'Fairy lights', kind: 'decor', zone: 'wall', w: 220, h: 40, default: false, description: 'Earned by completing 5 daily quests.' },
  { id: 'decor_dumbbells', name: 'Dumbbell rack', kind: 'decor', zone: 'floor', w: 70, h: 60, default: false, description: 'Earned with 10 hours of exercise.' },
];

export const ITEM_MAP: Record<string, ItemDef> = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  stat: StatKey;
  threshold: number;
  rewardItemId: string | null;
  icon: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_step', name: 'First Step', description: 'Complete your first activity.', stat: 'total_completions', threshold: 1, rewardItemId: 'decor_poster', icon: '🌅' },
  { id: 'focused_5h', name: 'Deep Focus', description: 'Log 5 hours of focused study.', stat: 'study_minutes', threshold: 300, rewardItemId: 'decor_globe', icon: '🌍' },
  { id: 'scholar_20h', name: 'Scholar', description: 'Log 20 hours of focused study.', stat: 'study_minutes', threshold: 1200, rewardItemId: 'top_blazer', icon: '🎓' },
  { id: 'reader_5', name: 'Bookworm', description: 'Complete 5 reading sessions.', stat: 'reading_sessions', threshold: 5, rewardItemId: 'bag_backpack', icon: '🐛' },
  { id: 'mover_3', name: 'Get Moving', description: 'Complete 3 workouts.', stat: 'fitness_sessions', threshold: 3, rewardItemId: 'top_sporty', icon: '👟' },
  { id: 'mover_10h', name: 'Endurance', description: 'Log 10 hours of exercise.', stat: 'fitness_minutes', threshold: 600, rewardItemId: 'decor_dumbbells', icon: '🏋️' },
  { id: 'streak_3', name: 'Three in a Row', description: 'Keep a routine 3 days in a row.', stat: 'best_streak', threshold: 3, rewardItemId: 'decor_cactus', icon: '🔥' },
  { id: 'streak_7', name: 'Week Strong', description: 'Keep a routine 7 days in a row.', stat: 'best_streak', threshold: 7, rewardItemId: 'head_crown', icon: '👑' },
  { id: 'sleep_3', name: 'Well Rested', description: 'Log 3 good nights of sleep.', stat: 'good_sleep_nights', threshold: 3, rewardItemId: 'decor_moonlamp', icon: '🌙' },
  { id: 'sleep_10', name: 'Sleep Champion', description: 'Log 10 good nights of sleep.', stat: 'good_sleep_nights', threshold: 10, rewardItemId: 'head_cap', icon: '😴' },
  { id: 'creative_3', name: 'Maker', description: 'Complete 3 creative sessions.', stat: 'creativity_sessions', threshold: 3, rewardItemId: 'decor_easel', icon: '🎨' },
  { id: 'creative_10', name: 'Artist', description: 'Complete 10 creative sessions.', stat: 'creativity_sessions', threshold: 10, rewardItemId: 'bottom_overalls', icon: '🖌️' },
  { id: 'reflect_3', name: 'Reflective', description: 'Write 3 journal entries.', stat: 'journal_entries', threshold: 3, rewardItemId: 'acc_scarf', icon: '📓' },
  { id: 'quests_5', name: 'Quest Taker', description: 'Complete 5 quests.', stat: 'quests_completed', threshold: 5, rewardItemId: 'decor_garland', icon: '✨' },
  { id: 'xp_1000', name: 'Rising Star', description: 'Earn 1,000 total XP.', stat: 'total_xp', threshold: 1000, rewardItemId: 'head_beret', icon: '⭐' },
  { id: 'streak_star', name: 'Starlight', description: 'Complete 10 routine occurrences.', stat: 'recurring_completions', threshold: 10, rewardItemId: 'acc_star', icon: '🌟' },
];

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

export type QuestPeriod = 'day' | 'week';

export interface QuestTemplate {
  id: string;
  title: string;
  period: QuestPeriod;
  /** Event type that advances the quest. */
  eventType: string;
  /** What to count: occurrences of the event, or the sum of payload.durationMinutes. */
  measure: 'count' | 'minutes';
  target: number;
  /** Only offered when the user has an activity in one of these categories (empty = always). */
  requiresCategories: Category[];
}

export const QUEST_TEMPLATES: QuestTemplate[] = [
  { id: 'q_focus', title: 'Complete one focused study session', period: 'day', eventType: 'STUDY_SESSION_COMPLETED', measure: 'count', target: 1, requiresCategories: ['academics'] },
  { id: 'q_read15', title: 'Read for 15 minutes', period: 'day', eventType: 'READING_SESSION_COMPLETED', measure: 'minutes', target: 15, requiresCategories: ['reading'] },
  { id: 'q_move', title: 'Move your body', period: 'day', eventType: 'FITNESS_SESSION_COMPLETED', measure: 'count', target: 1, requiresCategories: ['fitness'] },
  { id: 'q_create', title: 'Make something', period: 'day', eventType: 'CREATIVE_SESSION_COMPLETED', measure: 'count', target: 1, requiresCategories: ['creativity'] },
  { id: 'q_three', title: 'Complete any 3 activities', period: 'day', eventType: 'ACTIVITY_COMPLETED', measure: 'count', target: 3, requiresCategories: [] },
  { id: 'q_reflect', title: 'Reflect on today’s progress', period: 'day', eventType: 'JOURNAL_ENTRY_CREATED', measure: 'count', target: 1, requiresCategories: [] },
  { id: 'q_sleep', title: 'Log last night’s sleep', period: 'day', eventType: 'SLEEP_LOGGED', measure: 'count', target: 1, requiresCategories: [] },
  { id: 'w_ten', title: 'Weekly: complete 10 activities', period: 'week', eventType: 'ACTIVITY_COMPLETED', measure: 'count', target: 10, requiresCategories: [] },
  { id: 'w_study', title: 'Weekly: 3 hours of focused study', period: 'week', eventType: 'STUDY_SESSION_COMPLETED', measure: 'minutes', target: 180, requiresCategories: ['academics'] },
];

export const MAX_DAILY_QUESTS = 3;

// ---------------------------------------------------------------------------
// Avatar and room appearance options
// ---------------------------------------------------------------------------

export const SKIN_TONES = ['#FBE3D3', '#F2CDB0', '#E3B08C', '#C68A62', '#9A6545', '#6E4530'];
export const HAIR_COLORS = ['#2E2421', '#5B3A29', '#9B6A43', '#D9B27C', '#E8D6B5', '#B4506A', '#8E7CC3', '#39343A'];
export const EYE_COLORS = ['#3B2A24', '#5C7A4F', '#4F6D8F', '#7A5A3A', '#39343A'];
export const CLOTHING_COLORS = ['#F3C8D5', '#D99BAD', '#CFC7EA', '#C6D6BE', '#F5E4A7', '#FFF8F0', '#795C52', '#39343A', '#9FB8D6', '#E79A7E'];

export interface AvatarConfig {
  skin: string;
  hairStyle: string;
  hairColor: string;
  eyeColor: string;
  blush: boolean;
  freckles: boolean;
  top: string;
  topColor: string;
  bottom: string;
  bottomColor: string;
  shoes: string;
  shoesColor: string;
  headwear: string;
  accessory: string;
  bag: string;
}

export const DEFAULT_AVATAR: AvatarConfig = {
  skin: SKIN_TONES[1]!,
  hairStyle: 'hair_bob',
  hairColor: HAIR_COLORS[1]!,
  eyeColor: EYE_COLORS[0]!,
  blush: true,
  freckles: false,
  top: 'top_sweater',
  topColor: '#CFC7EA',
  bottom: 'bottom_skirt',
  bottomColor: '#795C52',
  shoes: 'shoes_flats',
  shoesColor: '#39343A',
  headwear: 'head_none',
  accessory: 'acc_none',
  bag: 'bag_none',
};

export const AVATAR_SLOTS: { slot: AvatarSlot; label: string; colorField?: keyof AvatarConfig }[] = [
  { slot: 'hairStyle', label: 'Hair' },
  { slot: 'top', label: 'Top', colorField: 'topColor' },
  { slot: 'bottom', label: 'Bottom', colorField: 'bottomColor' },
  { slot: 'shoes', label: 'Shoes', colorField: 'shoesColor' },
  { slot: 'headwear', label: 'Headwear' },
  { slot: 'accessory', label: 'Accessory' },
  { slot: 'bag', label: 'Bag' },
];

export interface RoomTheme {
  id: string;
  name: string;
  wallColor: string;
  wallpaper: Wallpaper;
  floorColor: string;
  flooring: Flooring;
  rugColor: string;
}

export type Wallpaper = 'plain' | 'stripes' | 'dots' | 'flowers';
export type Flooring = 'wood' | 'tile' | 'carpet';
export const WALLPAPERS: Wallpaper[] = ['plain', 'stripes', 'dots', 'flowers'];
export const FLOORINGS: Flooring[] = ['wood', 'tile', 'carpet'];

export const ROOM_THEMES: RoomTheme[] = [
  { id: 'cottage', name: 'Strawberry cottage', wallColor: '#F8E1E6', wallpaper: 'stripes', floorColor: '#C9A27E', flooring: 'wood', rugColor: '#D99BAD' },
  { id: 'lavender', name: 'Lavender dream', wallColor: '#E6E0F5', wallpaper: 'dots', floorColor: '#D8C8B8', flooring: 'wood', rugColor: '#CFC7EA' },
  { id: 'sage', name: 'Sage studio', wallColor: '#E3EDDD', wallpaper: 'flowers', floorColor: '#E8DCCB', flooring: 'tile', rugColor: '#C6D6BE' },
  { id: 'butter', name: 'Butter morning', wallColor: '#FBF1CF', wallpaper: 'plain', floorColor: '#B98F6C', flooring: 'wood', rugColor: '#F5E4A7' },
];

export const DEFAULT_THEME = ROOM_THEMES[0]!;

// ---------------------------------------------------------------------------
// Placement validation (pure; used by client for feedback and server for enforcement)
// ---------------------------------------------------------------------------

export interface PlacedRect {
  key: string;
  zone: Zone;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PlacementError = 'OUT_OF_BOUNDS' | 'WRONG_ZONE' | 'COLLISION';

export function validatePlacement(target: PlacedRect, others: PlacedRect[]): PlacementError | null {
  const { x, y, w, h } = target;
  if (x < 0 || y < 0 || x + w > ROOM_WIDTH || y + h > ROOM_HEIGHT) return 'OUT_OF_BOUNDS';
  if (target.zone === 'wall' && y + h > WALL_BOTTOM - 10) return 'WRONG_ZONE';
  // Floor furniture must stand on the floor: its base must be below the wall line.
  if (target.zone === 'floor' && y + h < WALL_BOTTOM + 20) return 'WRONG_ZONE';
  const tolerance = 4;
  for (const o of others) {
    if (o.key === target.key || o.zone !== target.zone || o.w === 0) continue;
    const overlap =
      x + tolerance < o.x + o.w && x + w - tolerance > o.x && y + tolerance < o.y + o.h && y + h - tolerance > o.y;
    if (overlap) return 'COLLISION';
  }
  return null;
}
