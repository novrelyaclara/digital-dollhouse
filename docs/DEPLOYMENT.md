# Deployment

The app is a single Node.js process that serves the API and the built client. It needs a
**persistent disk** for the SQLite file.

## Docker (Fly.io, Render, Railway, any VM)

```bash
docker build -t digital-dollhouse .
docker run -p 3000:3000 -v dollhouse-data:/data \
  -e ANTHROPIC_API_KEY=sk-ant-... \   # optional
  digital-dollhouse
```

- Mount a volume at `/data`. `DATABASE_PATH` defaults to `/data/dollhouse.db`.
- `NODE_ENV=production` is set in the image, which enables `Secure` cookies. Serve the app over HTTPS.
- The image runs a health check against `GET /api/health`.
- Migrations run automatically at start. They are idempotent and recorded in `schema_migrations`.

**Fly.io example:** `fly launch` (choose internal port 3000), then `fly volumes create data --size 1`, then add
`[mounts] source="data" destination="/data"` to `fly.toml`, then `fly secrets set ANTHROPIC_API_KEY=...`, then `fly deploy`.

## Vercel

Vercel serverless functions don't keep a writable disk between invocations, so this SQLite build
**does not persist data on Vercel**. To deploy there, implement the PostgreSQL adapter described in
`docs/DATABASE.md`, point it at a managed Postgres such as Neon or Supabase, and wrap `createApp().handle` in a
Vercel function. Until then, use a host with volumes.

## Environment variables

See `.env.example`. Never commit `.env`. Set the Anthropic key as a secret on the host. The client never
receives it.

## CI

`.github/workflows/ci.yml` runs the typechecks, the unit, integration and API tests, the client build, the Playwright
end-to-end test, and a Docker build on every push and pull request.
