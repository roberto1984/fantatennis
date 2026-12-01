import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openDatabase } from './db/index.js';
import { createApp } from './http/app.js';

const dbPath = resolve(process.env.DB_PATH ?? 'data/fantatennis.db');
mkdirSync(dirname(dbPath), { recursive: true });

const db = openDatabase(dbPath);
const app = createApp(db);
const port = Number(process.env.PORT ?? 3000);

app.listen(port, () => {
  console.log(`FantaTennis API in ascolto su http://localhost:${port} (db: ${dbPath})`);
});
