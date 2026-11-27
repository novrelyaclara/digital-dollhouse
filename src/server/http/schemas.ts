import { z } from 'zod';
import { CATEGORIES } from '../../shared/catalog.ts';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use #RRGGBB');
const text = (max: number) => z.string().trim().max(max);

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8, 'At least 8 characters').max(200),
  displayName: text(40).min(1, 'Required'),
  timezone: z.string().max(64).default('UTC'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

export const activitySchema = z.object({
  name: text(80).min(1, 'Required'),
  description: text(500).optional(),
  category: z.enum(CATEGORIES),
  frequency: z.enum(['once', 'daily', 'weekly']),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  durationMinutes: z.number().int().min(1).max(720),
  target: text(120).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  startTime: time.nullable().optional(),
  startDate: day.optional(),
  endDate: day.nullable().optional(),
  dueDate: day.nullable().optional(),
  notes: text(1000).optional(),
});

export const activityPatchSchema = activitySchema.partial();

export const completeSchema = z.object({
  day: day.optional(),
  durationMinutes: z.number().int().min(1).max(720).optional(),
  notes: text(500).optional(),
});

export const sleepSchema = z.object({
  night: day,
  hours: z.number().min(0).max(16),
  bedtime: time.nullable().optional(),
  quality: z.number().int().min(1).max(5).nullable().optional(),
});

export const journalSchema = z.object({
  body: text(4000).min(1, 'Write something first'),
  mood: z.number().int().min(1).max(5).nullable().optional(),
});

export const roomObjectPatchSchema = z.object({
  x: z.number().min(-2000).max(2000).optional(),
  y: z.number().min(-2000).max(2000).optional(),
  color: hex.nullable().optional(),
  flipped: z.boolean().optional(),
});

export const appearanceSchema = z.object({
  themeId: z.string().max(40).optional(),
  wallColor: hex.optional(),
  wallpaper: z.string().max(20).optional(),
  floorColor: hex.optional(),
  flooring: z.string().max(20).optional(),
  rugColor: hex.optional(),
});

export const placeDecorSchema = z.object({
  itemId: z.string().max(60),
  x: z.number().optional(),
  y: z.number().optional(),
});

export const layoutSchema = z.object({ name: text(40).min(1) });

export const avatarSchema = z.object({
  skin: hex,
  hairStyle: z.string().max(40),
  hairColor: hex,
  eyeColor: hex,
  blush: z.boolean(),
  freckles: z.boolean(),
  top: z.string().max(40),
  topColor: hex,
  bottom: z.string().max(40),
  bottomColor: hex,
  shoes: z.string().max(40),
  shoesColor: hex,
  headwear: z.string().max(40),
  accessory: z.string().max(40),
  bag: z.string().max(40),
});

export const presetSchema = z.object({ name: text(30).min(1), config: avatarSchema });

const window = z.object({ start: time, end: time }).refine((w) => w.start < w.end, 'Start must be before end');

export const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  timezone: z.string().max(64).optional(),
  availability: z.object({ weekday: window, weekend: window }).optional(),
  dailyLoadMinutes: z.number().int().min(30).max(960).optional(),
  notifications: z.object({ reminders: z.boolean(), achievements: z.boolean() }).optional(),
  reducedMotion: z.boolean().optional(),
});

export const profileSchema = z.object({ displayName: text(40).min(1) });

export const goalSchema = z.object({ title: text(120).min(1), category: z.enum(CATEGORIES) });

export const onboardingSchema = z.object({
  goals: z.array(goalSchema).max(10).default([]),
});

export const chatSchema = z.object({
  message: text(1000).min(1),
  conversationId: z.string().uuid().optional(),
});

export const suggestSchema = z.object({
  durationMinutes: z.number().int().min(5).max(480),
  days: z.number().int().min(1).max(14).default(7),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  preferred: z.enum(['morning', 'afternoon', 'evening', 'any']).default('any'),
  fromDay: day.optional(),
});

export const passwordSchema = z.object({ password: z.string().min(1).max(200) });
export const changePasswordSchema = z.object({ current: z.string().min(1).max(200), next: z.string().min(8).max(200) });
