# Testing

| Command | Suite | Count |
| --- | --- | --- |
| `npm run test:unit` | Rules engine, progression and XP maths, catalog integrity, schedules and streaks, scheduler, deterministic AI | 31 |
| `npm run test:integration` | Completion pipeline, API, security, room, avatar, calendar, AI | 27 |
| `npm run test:e2e` | Playwright browser run of the full vertical slice | 1 |

## Critical scenarios covered

- **Completing the same activity twice:** the second call returns `duplicate: true` with unchanged XP, and `study_progression` executed once.
- **Two concurrent completion requests:** 6 parallel HTTP requests produce exactly 1 completion. Two separate database connections to one file (simulating two processes) produce 1 event.
- **An activity that triggers multiple rules:** a recurring fitness or study completion runs classify, consistency and session rules plus reconcilers.
- **Unlocking an item:** a streak unlocks the cactus decor. The poster can't be placed before it's earned (403) and can be placed afterwards.
- **Reaching an XP threshold:** a 120-minute session levels up from 1 to 2 exactly once.
- **The daily XP cap:** four 300-minute sessions give 300 academic XP.
- **Editing and deleting:** history and earned progress survive, and a deleted activity returns 404.
- **Restoring a saved layout:** positions, colours and theme come back.
- **Accessing another user's data:** get, complete, patch, delete, history, layout restore and conversations all return 404.
- **Security:** CSRF header required, validation details, hashed sessions and passwords, login rate limit, export excludes hashes, deletion cascades.
- **AI:** works without a key, requires approval before changes, can't accept a suggestion twice, uses an LLM provider stub, and falls back when the provider fails.

Integration tests start the real HTTP server on a random port with an in-memory database
(`tests/helpers.ts`), so they exercise routing, validation, cookies and SQL together.
