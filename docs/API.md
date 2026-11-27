# API

All endpoints are JSON under `/api`. Successful responses look like `{ "data": ... }`. Errors look like
`{ "error": { "code", "message", "details?" } }`. Authentication uses an httpOnly `dd_session` cookie.
**Every non-GET request must send `X-Requested-With: dollhouse`** (CSRF defence).

| Method & path | Description |
| --- | --- |
| `GET /health` | Liveness check and active AI provider |
| `GET /catalog` | Categories, room objects, progression thresholds, items, achievements, themes, XP config, quests, rules |
| `POST /auth/register` `{email,password,displayName,timezone}` | Create account and session |
| `POST /auth/login` `{email,password}` / `POST /auth/logout` | Sessions |
| `GET /me` · `PATCH /me {displayName}` · `PATCH /me/preferences` · `POST /me/password` | Profile and preferences |
| `POST /me/onboarding {goals}` · `GET /me/export` · `POST /me/delete {password}` | Onboarding, export, deletion |
| `GET/POST /goals` · `PATCH/DELETE /goals/:id` | Life goals |
| `GET/POST /activities` · `GET/PATCH/DELETE /activities/:id` | Activities (delete archives) |
| `POST /activities/:id/complete {day?,durationMinutes?,notes?}` | **Completion pipeline.** Returns 201 with the `outcome` (xp, upgrades, achievements, items, level, quests), or 200 `{duplicate:true}` |
| `GET /activities/:id/history` | Completion history |
| `GET/POST /sleep` · `GET/POST /journal` · `DELETE /journal/:id` | Sleep and reflections (both emit events) |
| `GET /room` · `PATCH /room/appearance` · `PATCH /room/objects/:key {x,y,color,flipped}` | Room state; placement is validated (422 `COLLISION`, `OUT_OF_BOUNDS`, `WRONG_ZONE`) |
| `POST /room/decor {itemId,x?,y?}` · `DELETE /room/decor/:itemId` | Place or remove unlocked decorations |
| `POST /room/layouts {name}` · `POST /room/layouts/:id/restore` · `DELETE /room/layouts/:id` · `POST /room/reset` | Layouts |
| `GET /avatar` · `PUT /avatar` · `POST /avatar/presets` · `DELETE /avatar/presets/:id` | Avatar (locked items give 403) |
| `GET /progress` · `GET /collections` · `POST /collections/:itemId/claim` | XP, levels, stats, achievements, items |
| `GET /quests` · `PATCH /quests/:templateId {enabled}` | Daily and weekly quests |
| `GET /notifications` · `POST /notifications/read` · `GET /events?limit=` | Notifications and the domain event log |
| `GET /calendar?from&to` · `POST /calendar/suggest {durationMinutes,days,priority,preferred}` | Occurrences, conflicts, load, slot suggestions |
| `GET /analytics?from&to&granularity=day\|week\|month` | Analytics from stored records |
| `GET /ai/insights` · `POST /ai/chat {message,conversationId?}` · `POST /ai/weekly-reflection` | Companion |
| `POST /ai/recommendations/refresh` · `POST /ai/recommendations/:id/accept\|dismiss` · `GET /ai/conversations[/:id]` | Suggestions and history |

Rate limits (per IP): auth 10/min, AI 20/min, writes about 120 burst, reads about 300 burst. Requests over the limit get a 429 with `Retry-After`.
