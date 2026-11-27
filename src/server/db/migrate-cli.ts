import { join } from 'node:path';
import { Database } from './database.ts';

const path = process.env.DATABASE_PATH ?? join(process.cwd(), 'data', 'dollhouse.db');
const db = new Database(path);
const ran = db.migrate();
console.log(ran.length ? `Applied migrations: ${ran.join(', ')}` : 'Database is up to date.');
db.close();
