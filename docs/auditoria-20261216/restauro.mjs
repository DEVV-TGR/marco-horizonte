// Ensaio reproduzível: PostgreSQL descartável via socket Unix; não lê DATABASE_URL.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { startPostgres } from '../../tests/server/helpers/postgres.mjs';
import { applyMigrations, createDb } from '../../server/db.js';

const cluster = startPostgres();
const source = new pg.Pool({ host: cluster.host, database: 'postgres' });
let destination;
try {
  const db = createDb(source);
  const applied = await applyMigrations(db, 'db/migrations');
  await db.query('INSERT INTO store_overrides (id, value) VALUES ($1, $2)', ['restauro-sintetico', JSON.stringify({ nome: 'Loja sintética' })]);
  const file = join(cluster.host, 'copia.dump');
  execFileSync('pg_dump', ['--host', cluster.host, '--dbname', 'postgres', '--format=custom', '--file', file], { stdio: 'pipe' });
  await db.query('CREATE DATABASE mh_restore');
  execFileSync('pg_restore', ['--host', cluster.host, '--dbname', 'mh_restore', '--no-owner', '--no-acl', '--exit-on-error', file], { stdio: 'pipe' });
  destination = new pg.Pool({ host: cluster.host, database: 'mh_restore' });
  const restored = createDb(destination);
  const versions = (await restored.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(row => row.version);
  assert.deepEqual(versions, applied);
  assert.deepEqual((await restored.query('SELECT id, value FROM store_overrides')).rows, [{ id: 'restauro-sintetico', value: { nome: 'Loja sintética' } }]);
  const reapplied = await applyMigrations(restored, 'db/migrations');
  assert.deepEqual(reapplied, []);
  console.log(JSON.stringify({ migrationsRestored: versions, syntheticRowsRestored: 1, reapplied, result: 'PASS' }, null, 2));
} finally {
  await destination?.end();
  await source.end();
  cluster.stop();
}
