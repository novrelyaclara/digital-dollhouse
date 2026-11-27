import { join } from 'node:path';
import { providerFromEnv } from './ai/provider.ts';
import { createApp } from './app.ts';
import { openDatabase } from './db/database.ts';

const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DATABASE_PATH ?? join(process.cwd(), 'data', 'dollhouse.db');
const production = process.env.NODE_ENV === 'production';

const db = openDatabase(dbPath);
const provider = providerFromEnv();
const { server } = createApp({
  db,
  provider,
  publicDir: join(process.cwd(), 'public'),
  secureCookies: production || process.env.SECURE_COOKIES === 'true',
  logger: (line) => console.log(line),
});

server.listen(port, () => {
  console.log(`The Digital Dollhouse is running on http://localhost:${port}`);
  console.log(`Database: ${dbPath}`);
  console.log(`AI companion: ${provider ? `${provider.name} (with deterministic fallback)` : 'deterministic engine (set ANTHROPIC_API_KEY to enable Claude)'}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
