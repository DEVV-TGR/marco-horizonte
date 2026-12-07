import assert from 'node:assert/strict';
import test from 'node:test';
import { applyMigrations } from '../../server/db.js';
import { MIGRATIONS_DIR, createEmptyPglite, createTestDb } from './helpers/db.mjs';

const TABLES = ['schema_migrations', 'accounts', 'sessions', 'rate_limits', 'store_overrides', 'content_state', 'flyer', 'submissions', 'subscribers', 'campaigns', 'mail'];

test('migrações aplicam-se uma vez e são idempotentes', async () => {
  const db = await createEmptyPglite();
  assert.deepEqual(await applyMigrations(db, MIGRATIONS_DIR), ['0001_inicial']);
  assert.deepEqual(await applyMigrations(db, MIGRATIONS_DIR), []);
  const { rows } = await db.query('SELECT version FROM schema_migrations');
  assert.deepEqual(rows, [{ version: '0001_inicial' }]);
});

test('todas as tabelas de A4 existem', async () => {
  const db = await createTestDb();
  const { rows } = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  const names = rows.map(row => row.table_name);
  for (const table of TABLES) assert.ok(names.includes(table), `falta a tabela ${table}`);
  assert.equal(names.length, TABLES.length);
});

test('content_state tem a linha inicial (1, NULL)', async () => {
  const db = await createTestDb();
  assert.deepEqual((await db.query('SELECT id, updated_at FROM content_state')).rows, [{ id: 1, updated_at: null }]);
});

test('transaction faz commit e devolve o resultado de fn', async () => {
  const db = await createTestDb();
  const result = await db.transaction(async tx => {
    await tx.query("INSERT INTO store_overrides (id, value) VALUES ($1, $2)", ['a', '{}']);
    return tx.transaction(async inner => (await inner.query('SELECT count(*)::int AS n FROM store_overrides')).rows[0].n);
  });
  assert.equal(result, 1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM store_overrides')).rows[0].n, 1);
});

test('transaction faz rollback quando fn lança e volta a poder usar-se', async () => {
  const db = await createTestDb();
  await assert.rejects(
    db.transaction(async tx => {
      await tx.query("INSERT INTO store_overrides (id, value) VALUES ($1, $2)", ['a', '{}']);
      throw new Error('falhou');
    }),
    /falhou/
  );
  assert.equal((await db.query('SELECT count(*)::int AS n FROM store_overrides')).rows[0].n, 0);
  assert.equal((await db.transaction(async tx => (await tx.query('SELECT 1 AS x')).rows[0].x)), 1);
});

test('CHECK de estados recusa valores fora da lista', async () => {
  const db = await createTestDb();
  const insert = state => db.query("INSERT INTO mail (id, recipient, subject, state) VALUES ($1, 'a@b.pt', 's', $2)", [`id-${state}`, state]);
  await assert.rejects(insert('xpto'));
  await insert('uncertain');
  await assert.rejects(db.query("INSERT INTO submissions (id, kind, name, email) VALUES ('1', 'outro', 'n', 'e')"));
  await assert.rejects(db.query("INSERT INTO accounts (email, password_hash) VALUES ('A@B.pt', 'x')"));
  await assert.rejects(db.query("INSERT INTO content_state (id) VALUES (2)"));
});

test('os tipos devolvidos são os do pg: int8 e numeric em texto, bytea em Buffer', async () => {
  const db = await createEmptyPglite();
  const { rows: [counted] } = await db.query('SELECT count(*) AS n, 1.5::numeric AS x');
  assert.equal(counted.n, '1');
  assert.equal(counted.x, '1.5');
  await db.query('CREATE TABLE blobs (data bytea)');
  await db.query('INSERT INTO blobs (data) VALUES ($1)', [Buffer.from([0, 1, 255, 16])]);
  const { rows: [stored] } = await db.query('SELECT data FROM blobs');
  assert.ok(Buffer.isBuffer(stored.data));
  assert.deepEqual([...stored.data], [0, 1, 255, 16]);
});

test('uma migração que falha não deixa registo nem alterações', async () => {
  const { mkdtemp, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'mh-mig-'));
  await writeFile(join(dir, '0001_mau.sql'), 'CREATE TABLE a (x int); SELECT * FROM nao_existe;');
  const db = await createEmptyPglite();
  await assert.rejects(applyMigrations(db, dir));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n, 0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name = 'a'")).rows[0].n, 0);
});

test('db-migrate: mostra só host e base e confirma pelo host', async () => {
  const { confirmed, describeTarget } = await import('../../scripts/db-migrate.mjs');
  const target = describeTarget('postgres://utilizador:segredo@ep-exemplo.eu-central-1.aws.neon.tech/mh?sslmode=require');
  assert.deepEqual(target, { host: 'ep-exemplo.eu-central-1.aws.neon.tech', database: 'mh' });
  assert.ok(!JSON.stringify(target).includes('segredo'));
  assert.equal(confirmed(' ep-exemplo.eu-central-1.aws.neon.tech \n', target.host), true);
  assert.equal(confirmed('outro-host', target.host), false);
});

test('query avulsa espera por uma transação aberta e não vê a linha por confirmar', async () => {
  const db = await createTestDb();
  let inserted;
  const open = new Promise(resolve => { inserted = resolve; });
  let finish;
  const hold = new Promise(resolve => { finish = resolve; });
  const transaction = db.transaction(async tx => {
    await tx.query("INSERT INTO store_overrides (id, value) VALUES ('a', '{}')");
    inserted();
    await hold;
    throw new Error('rollback');
  });
  await open;
  let settled = false;
  const count = db.query('SELECT count(*)::int AS n FROM store_overrides').then(result => { settled = true; return result; });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(settled, false, 'a query avulsa não pode correr durante a transação');
  finish();
  await assert.rejects(transaction, /rollback/);
  assert.equal((await count).rows[0].n, 0);
});
