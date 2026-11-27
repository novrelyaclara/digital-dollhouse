# The Digital Dollhouse

**An AI-powered personal life simulator.** Your virtual bedroom, doll avatar and belongings evolve from what you actually do: study and your bookshelf fills, keep a routine and your plant blooms, sleep well and your bed gets cosier.

> Your virtual world should reflect the life you are building in the real world.

![The bedroom after the first focused study session](docs/screenshots/room.png)

## Problem statement

Habit trackers turn your life into checkboxes and streak counters. People drop them because a list of numbers doesn't feel like *anything*. Games have the opposite problem: they're rewarding, but the progress isn't connected to your real life.

The Digital Dollhouse connects the two. Each completed activity becomes a **domain event**. A **rules engine** turns that event into visible, persistent changes in a cozy illustrated room. Those changes follow explicit, transparent thresholds, so they can't be farmed by clicking.

## Core features

| Area | What works |
| --- | --- |
| **Virtual bedroom** | 12 independently interactive SVG objects plus unlockable decor. Each one has an id, a contextual panel, its own progression level, a colour and a flip. You can drag (or use the arrow keys) to rearrange, with live collision feedback and server-side placement validation. Themes, wallpaper, flooring and rug colour are all customisable. You can save, restore and reset layouts. The window shows a sky that follows your local time, and the room lighting changes from day to night. |
| **Doll avatar** | Modular SVG layers: skin, hair style and colour, eyes, blush, freckles, top, bottom, shoes, headwear, accessory and bag, with clothing colours. You can preview before saving and keep saved outfits. Unlockable items are enforced on the server. |
| **Activities & habits** | Full create, read, update and delete. Activities can be one-time, daily or on chosen weekdays, with duration, target, priority, time, start, end and deadline. You can log a session up to 7 days late. Streaks are recomputed from history, each activity keeps its completion history, and sleep logging and a journal are included. |
| **Rules engine** | Typed, event-driven and pure. Idempotent at three levels and transactional. Rules are persisted and can be toggled. A readable event log appears in the app. |
| **Gamification** | XP for 5 tracks with transparent formulas and a daily cap, plus levels, 16 achievements, 16 unlockable items, daily and weekly quests (which you can turn off), celebrations and notifications. |
| **AI companion** | A deterministic analysis and recommendation engine plus an optional Claude phrasing layer behind a provider interface. Suggestions are structured actions that only apply when you accept them. |
| **Calendar** | Day, week and month views, recurring occurrences, deadlines, time-conflict detection, a daily load budget, rescheduling and a "find a time" scheduling algorithm. |
| **Analytics** | Completion rate, time by category, study, exercise and reading minutes, XP by track, streaks and goals. You can view daily, weekly, monthly or a custom range. Every figure is computed from stored records. |
| **Account** | Onboarding (7 steps, any of which can be skipped), preferences, light, dark or system theme, reduced motion, availability, data export (JSON), password change and account deletion. |

<p>
<img src="docs/screenshots/progress.png" width="49%" alt="Progress dashboard" />
<img src="docs/screenshots/companion.png" width="49%" alt="AI companion" />
</p>
<p>
<img src="docs/screenshots/wardrobe.png" width="49%" alt="Wardrobe" />
<img src="docs/screenshots/calendar.png" width="49%" alt="Calendar" />
</p>

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA<br/>SVG room & avatar]
  end
  subgraph Server[Node.js server]
    HTTP[HTTP layer<br/>router · zod validation · sessions<br/>CSRF header · rate limiting]
    SVC[Services<br/>activities · room · avatar · life<br/>insights · account]
    subgraph Engine[Rules engine]
      PROC[EventProcessor<br/>persist · dedupe · apply]
      RULES[Pure rules<br/>event → effects]
      REC[Reconcilers<br/>progression · achievements<br/>levels · quests]
    end
    AI[Assistant<br/>deterministic analysis]
    LLM[(LlmProvider<br/>Anthropic, optional)]
  end
  DB[(SQLite<br/>migrations · FKs · unique constraints)]

  UI -- JSON over HTTPS --> HTTP --> SVC
  SVC -- domain events --> PROC
  PROC --> RULES
  PROC --> REC
  PROC --> DB
  SVC --> DB
  SVC --> AI --> DB
  AI -. phrasing only .-> LLM
```

### How a completion travels through the system

```mermaid
sequenceDiagram
  participant U as User
  participant API as POST /activities/:id/complete
  participant TX as DB transaction (BEGIN IMMEDIATE)
  participant E as Rules engine
  U->>API: Complete "Study calculus" (60 min)
  API->>TX: insert activity_completion (UNIQUE activity+occurrence)
  API->>TX: recompute streak from history
  API->>E: ACTIVITY_COMPLETED (idempotency key = activity:occurrence)
  E->>E: classify_completion → emits STUDY_SESSION_COMPLETED
  E->>E: consistency_progression → XP, streak stats, HABIT_STREAK_UPDATED
  E->>E: study_progression → academic XP, study minutes, distinct study days
  E->>E: reconcilers → bookshelf level 2, ROOM_OBJECT_UPGRADED,<br/>ACHIEVEMENT_UNLOCKED, ITEM_UNLOCKED, quests
  TX-->>API: COMMIT (all or nothing)
  API-->>U: outcome {xp, upgrades, achievements, items}
  U->>U: bookshelf animates, toast "+72 XP"
```

## Technology stack

- **Frontend:** React 19, TypeScript (strict), hand-built SVG illustrations and charts, plain CSS with design tokens, and esbuild.
- **Backend:** Node.js 22 with a typed HTTP layer, zod validation, scrypt password hashing, and httpOnly session cookies that store only a hash on the server.
- **Database:** SQLite through Node's built-in `node:sqlite`, with SQL migrations, foreign keys, cascades, unique and partial-unique indexes, WAL mode and `BEGIN IMMEDIATE` transactions.
- **AI:** a deterministic analysis and recommendation engine, plus an optional Anthropic Messages API provider called only from the server.
- **Testing:** `node:test` (unit, integration, API and concurrency tests) and Playwright for the end-to-end test.
- **Ops:** a Dockerfile with a health check, a GitHub Actions CI workflow and `.env.example`.

### Why these choices (and how they differ from the original brief)

The brief suggested Next.js, Prisma, PostgreSQL, Tailwind, Framer Motion and Recharts. This version was built in an environment with no package registry access. It uses only what was available there, which also keeps the core unusually transparent:

- **SQLite instead of PostgreSQL/Prisma.** All SQL lives in services, behind a small `Database` class that handles typed helpers, transactions and migrations. Porting to PostgreSQL means re-implementing that class and adjusting the migration dialect: `INSERT OR IGNORE` becomes `ON CONFLICT DO NOTHING`, and so on. It is listed under future improvements.
- **No ORM.** The idempotency guarantees rely on specific constraints (`UNIQUE(activity_id, occurrence_key)`, `UNIQUE(rule_id, event_id)`, a partial unique index on `xp_transactions.dedupe_key`). Writing them by hand makes them easy to see and to explain.
- **No chart or animation library.** The charts are about 150 lines of SVG, and the animations are CSS that respects `prefers-reduced-motion` and an in-app setting.

## Database design

Full schema: [`src/server/db/migrations/001_init.sql`](src/server/db/migrations/001_init.sql). Commentary: [docs/DATABASE.md](docs/DATABASE.md).

The schema covers users, sessions, preferences, goals, avatars and presets, rooms, room objects, progress and layouts, activities (which double as habits and their schedules), completions, streaks, sleep logs, journal entries, stats, XP transactions, achievements and user achievements, unlockable items, inventory, quests, domain events, rule definitions, rule executions, notifications, AI conversations, messages and recommendations.

Every user-owned table has `user_id … ON DELETE CASCADE`. Every query in the services is scoped by `user_id`, so another user's id behaves exactly like a missing one and returns a 404.

## Event-driven architecture & rules engine

- **Events** (`src/server/engine/events.ts`) form a discriminated union: `ACTIVITY_COMPLETED`, `STUDY_SESSION_COMPLETED`, `FITNESS_SESSION_COMPLETED`, `READING_SESSION_COMPLETED`, `CREATIVE_SESSION_COMPLETED`, `SLEEP_LOGGED`, `JOURNAL_ENTRY_CREATED`, `HABIT_STREAK_UPDATED`, `ACHIEVEMENT_UNLOCKED`, `ITEM_UNLOCKED`, `ROOM_OBJECT_UPGRADED`, `LEVEL_UP`, `QUEST_COMPLETED`, `REWARD_CLAIMED`, and `ACTIVITY_CREATED`, `ACTIVITY_UPDATED` and `ACTIVITY_DELETED`.
- **Rules** (`rules.ts`) are pure functions with the shape `(event, statsSnapshot) → Effect[]`. Effects are data: `AWARD_XP`, `INCREMENT_STAT`, `MAX_STAT`, `MARK_DAY` and `EMIT`. Rules never touch the database, so they're unit-tested in isolation.
- **`RuleEngine`** (`engine.ts`) matches rules by trigger and condition and validates their effects.
- **`EventProcessor`** (`processor.ts`) is the only impure part. Inside one transaction it persists the event, records each rule execution, applies effects, queues derived events, and runs **reconcilers**. Reconcilers derive state from stats: room object levels, achievements and item unlocks, the overall level, and quest progress. Progression is therefore a pure function of recorded behaviour. It never regresses, and it's never random.
- **Idempotency, in layers:**
  1. `activity_completions UNIQUE(activity_id, occurrence_key)` means one completion per scheduled occurrence.
  2. `domain_events UNIQUE(user_id, idempotency_key)`, with a deterministic key (`completion:<activity>:<occurrence>`), means re-delivery is a no-op.
  3. `rule_executions UNIQUE(rule_id, event_id)` means a rule runs at most once per event.
  4. `xp_transactions` has a partial unique `dedupe_key` for "once per night" or "once per quest" XP.
  5. A daily XP cap applies per track.
- **Concurrency:** `BEGIN IMMEDIATE` takes the write lock up front. Tests fire 6 parallel requests, and use two separate database connections to simulate two processes; both cases yield exactly one reward.

### Transparent progression

Thresholds live in [`src/shared/catalog.ts`](src/shared/catalog.ts) and are shown in the app. The bookshelf, for example, needs both **volume** and **consistency**:

| Level | Learning points (1 per study hour, 1 per 30 reading min) | and days of study/reading |
| --- | --- | --- |
| 2 · A few books | 0.4 (the first 25-min focused session) | 1 |
| 3 · Partially filled | 5 | 3 |
| 4 · Full bookshelf | 15 | 7 |
| 5 · Academic library | 40 | 14 |

Cramming 10 hours in a single day does not get you past level 2. There is a unit test for exactly that.

## AI recommendation architecture

1. **Snapshot:** the user's activities, completions (with local hour), goals, sleep and daily budget.
2. **`analyze()`** is pure. It computes 14-day completion rates per activity, missed weekdays, last week against the week before, planned load against budget for the next 7 days, best time of day, weakest weekday, monthly trends, and goals with no matching activity.
3. **`recommend()`** turns that analysis into structured suggestions such as `shorten`, `reduce_frequency`, `rest`, `add_activity` and `celebrate`. Each one carries a rationale that quotes its evidence ("3 of 13 sessions, 23%").
4. **`respond()`** detects the intent of a message (study, exercise, routine, tomorrow, trend, sleep or reflection) and drafts an answer from the facts.
5. **Optional LLM:** if `ANTHROPIC_API_KEY` is set, the facts and draft go to Claude with instructions to rephrase without inventing data. On any error it falls back to the draft.
6. **Approval gate:** recommendations are stored as `pending`. Only `POST /api/ai/recommendations/:id/accept` applies them, through the normal activity service. The LLM never has write access.

## Setup

Requirements: **Node.js ≥ 22.5** (for `node:sqlite`).

```bash
git clone https://github.com/<you>/digital-dollhouse.git
cd digital-dollhouse
npm install
cp .env.example .env        # optional
npm run build:client
npm start                   # http://localhost:3000
# or, with auto-reload:
npm run dev
```

The database file and schema are created automatically on first start. `npm run migrate` runs migrations explicitly.

## Testing

```bash
npm test               # unit + integration + API (58 tests)
npx playwright install chromium
npm run test:e2e       # browser vertical slice
npm run typecheck
```

See [docs/TESTING.md](docs/TESTING.md) for what each suite covers. It includes duplicate completions, concurrent requests, multi-rule events, unlocks, XP thresholds, editing and deleting, layout restore, and cross-user access.

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The short version: `docker build -t digital-dollhouse . && docker run -p 3000:3000 -v dollhouse-data:/data digital-dollhouse`. This works on any host that keeps a persistent disk, such as Fly.io, Render or Railway.

**About Vercel:** Vercel's serverless functions have no persistent disk, so the SQLite build can't keep data there. Deploying to Vercel needs the PostgreSQL adapter listed below.

## Engineering challenges & decisions

- **Stopping XP farming without punishing real effort.** Occurrence-level uniqueness, deterministic idempotency keys, per-rule execution records and a daily per-track cap work together. When the cap applies, the response says so ("progress still counts") instead of failing silently.
- **Streaks with back-filled data.** Streaks are recomputed from completion history on each completion instead of being incremented. Logging yesterday late still gives the right answer.
- **Keeping the frontend dumb.** The client renders `level` and `progress` from the API. Thresholds are shared code, and the server is authoritative.
- **Accessible SVG.** Every room object is a focusable `role="button"` with an `aria-label` that includes its level. Arrow keys move furniture in arrange mode. The UI supports reduced motion and a dark theme.
- **Honest AI.** The deterministic engine is the source of truth. The model only rewrites text, and the app shows which engine answered.

## Future improvements

- PostgreSQL adapter, so it can be deployed on Vercel or Neon
- OAuth sign-in
- Browser or push reminders (preferences already exist)
- More room themes and furniture tiers
- A shared "visit a friend's room" mode
- Self-hosted fonts
- Background jobs for weekly reflections
- Undoing a mistaken completion, which needs reversal events
- Performance profiling under real load (no benchmarks are claimed here)

## License

MIT. All illustrations are original SVG drawn in code for this project.
