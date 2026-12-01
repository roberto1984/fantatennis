import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const here = dirname(fileURLToPath(import.meta.url));

export type Db = DatabaseSync;

/**
 * Apre (o crea) il database SQLite e applica lo schema.
 * `path` puo' essere ':memory:' per i test.
 */
export function openDatabase(path: string): Db {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');

  const schemaCandidates = [
    join(here, 'schema.sql'),
    join(here, '..', '..', 'src', 'db', 'schema.sql'),
    join(here, '..', '..', 'db', 'schema.sql'),
  ];

  let schema: string | null = null;
  for (const candidate of schemaCandidates) {
    try {
      schema = readFileSync(candidate, 'utf8');
      break;
    } catch {
      // prova il candidato successivo
    }
  }
  if (schema === null) {
    throw new Error('schema.sql non trovato');
  }

  db.exec(schema);
  return db;
}

export function now(): string {
  return new Date().toISOString();
}

/** Scorciatoie tipizzate sopra l'API sincrona di node:sqlite. */
export function get<T>(db: Db, sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as never[])) as T | undefined;
}

export function all<T>(db: Db, sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[];
}

export function run(db: Db, sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...(params as never[]));
}
