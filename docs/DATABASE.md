# Database

The schema is in `src/server/db/migrations/001_init.sql`. Migrations are applied in filename order and recorded in
`schema_migrations`. Static catalog rows (items, achievements, rule definitions) are upserted from
code on every start, so foreign keys and the rules registry always match the deployed code.

## Key constraints (and why)

| Constraint | Purpose |
| --- | --- |
| `activity_completions UNIQUE(activity_id, occurrence_key)` | One completion per scheduled occurrence (`YYYY-MM-DD`, or `once`). |
| `domain_events UNIQUE(user_id, idempotency_key)` | Re-processing the same logical event is a no-op. |
| `rule_executions UNIQUE(rule_id, event_id)` | A rule's effects are applied at most once per event. |
| `xp_transactions` partial `UNIQUE(user_id, dedupe_key)` | "Once per night/quest/day" XP awards. |
| `user_stat_days PRIMARY KEY(user_id, stat, day)` | "Days with X" stats increment once per day. |
| `user_achievements PRIMARY KEY(user_id, achievement_id)`, `inventory PRIMARY KEY(user_id, item_id)` | No double unlocks. |
| `sleep_logs UNIQUE(user_id, night)` | One sleep log per night. |
| `ON DELETE CASCADE` on every `user_id` | Account deletion removes everything. |
| `CHECK` constraints | Enumerations and ranges (frequency, priority, levels 1–5, hours 0–16, ...). |

## Modelling decisions

- **Habits are recurring activities.** A habit's schedule is part of `activities` (`frequency`, `days_of_week`, `start_date`, `end_date`). Its streak is in `habit_streaks`.
- **Calendar events are derived.** Occurrences are expanded from activity schedules when they're needed, so there are no stale copies to keep in sync.
- **Deleting an activity archives it.** It leaves your schedule, but its completions remain. Analytics stay truthful and earned progress is kept.
- **Completions snapshot `category` and `duration_minutes`.** Editing an activity later doesn't rewrite history.
- **Stats are counters** (`user_stats`) written only by the engine. Progression levels can always be recomputed from them.

## Porting to PostgreSQL

1. Re-implement `Database` (`all`, `get`, `run`, `transaction`, `migrate`) with `pg`. Use `SERIALIZABLE` or `SELECT … FOR UPDATE` in place of `BEGIN IMMEDIATE`.
2. Translate the SQL: `INSERT OR IGNORE` becomes `INSERT … ON CONFLICT DO NOTHING`, `MAX(a,b)` becomes `GREATEST`, and `REAL` and `TEXT` timestamps become `timestamptz`.
3. Make the service layer async (it is synchronous today because `node:sqlite` is synchronous).
