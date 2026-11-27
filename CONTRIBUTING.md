# Contributing

1. Use Node 22.5 or later. Run `npm install`, then `npm run dev`.
2. Keep rules pure. New progression goes in `src/server/engine/rules.ts` (event → effects) or in
   `src/shared/catalog.ts` (thresholds, achievements, items). Add a unit test for each new rule.
3. Every SQL statement in a service must be scoped by `user_id`.
4. Schema changes go in a new migration file (`002_*.sql`). Never edit an applied migration.
5. Before opening a PR, run `npm run typecheck && npm test && npm run test:e2e`.
6. Artwork must be original or properly licensed. Don't hot-link external images.
