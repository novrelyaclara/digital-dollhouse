# Architecture

```
src/
  shared/        Pure code used by client and server
    catalog.ts     Game design data: categories, XP config, progression thresholds,
                   room objects, items, achievements, quests, placement validation
    dates.ts       Calendar-date maths on YYYY-MM-DD strings
    schedule.ts    Recurrence, occurrence keys, streak computation
  server/
    app.ts         Route table + request pipeline (CSRF → rate limit → session → validate → handler)
    index.ts       Process entry point
    db/            Database wrapper, migrations, migrate CLI
    engine/        events.ts (types) · rules.ts (pure rules) · engine.ts (matcher)
                   processor.ts (transactional application + reconcilers)
    services/      Business logic per area; every query is scoped by user_id
    ai/            analysis.ts (pure deterministic engine) · assistant.ts · provider.ts
    http/          Router, zod schemas, rate limiter
  client/
    lib/           API client, app store (session, toasts, celebrations), shared DTO types
    components/    room/ (SVG scene + furniture), avatar/ (layered doll), charts/, ui/
    pages/         One file per navigation section + auth + onboarding
```

## Layering rules

1. **Rules are pure.** `(event, stats) → effects`. No database, clock or randomness.
2. **Only the EventProcessor writes progression state** (`user_stats`, `room_object_progress`,
   `xp_transactions`, `user_achievements`, reward `inventory`, `quests`).
3. **Services own SQL**, and every statement includes `user_id`.
4. **The client never computes rewards.** It renders `level`/`progress` returned by the API and
   uses shared catalog code only for display and instant placement feedback (the server re-validates).
5. **The LLM never writes data.** Suggestions are rows with `status = 'pending'`; acceptance goes
   through the normal `ActivityService`.

## Request pipeline

`setSecurityHeaders` → static files or `/api` → route match → CSRF header check on non-GET →
token-bucket rate limit (per IP and bucket: auth, ai, write, default) → session lookup (SHA-256 of cookie token) →
JSON body (100 KB limit, content-type checked) → zod validation → handler → `{ data }` or
`{ error: { code, message, details } }`.

## Event cascade

```
ACTIVITY_COMPLETED
 ├─ classify_completion      → INCREMENT total_completions, MARK active_days, EMIT STUDY_SESSION_COMPLETED
 │   └─ study_progression    → AWARD_XP academic, study_minutes, study_sessions, MARK study_days/learning_days
 ├─ consistency_progression  → AWARD_XP general, recurring_completions, MARK consistency_days,
 │                             MAX best_streak, EMIT HABIT_STREAK_UPDATED
 └─ reconcilers (after each event)
     ├─ quests        → QUEST_COMPLETED → quest_reward rule
     ├─ progression   → ROOM_OBJECT_UPGRADED
     ├─ achievements  → ACHIEVEMENT_UNLOCKED (→ achievement_counter rule → trophy shelf) → ITEM_UNLOCKED
     └─ level         → LEVEL_UP
```

The queue is breadth-first and has a safety cap of 64 events per root event.
