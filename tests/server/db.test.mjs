import assert from 'node:assert/strict';
import test from 'node:test';
import { applyMigrations, createDb } from '../../server/db.js';
import { MIGRATIONS_DIR, createEmptyPglite, createTestDb } from './helpers/db.mjs';

const TABLES = ['schema_migrations', 'accounts', 'sessions', 'rate_limits', 'store_overrides', 'content_state', 'flyer', 'submissions', 'subscribers', 'campaigns', 'mail'];

test('migrações aplicam-se uma vez e são idempotentes', async () => {
  const db = await createEmptyPglite();
  assert.deepEqual(await applyMigrations(db, MIGRATIONS_DIR), ['0001_inicial', '0002_falhas_campanha', '0003_cursor_limpeza_cv', '0004_recuperar_palavra_passe', '0005_publicacoes', '0006_anexos_newsletter']);
  assert.deepEqual(await applyMigrations(db, MIGRATIONS_DIR), []);
  const { rows } = await db.query('SELECT version FROM schema_migrations ORDER BY version');
  assert.deepEqual(rows, [{ version: '0001_inicial' }, { version: '0002_falhas_campanha' }, { version: '0003_cursor_limpeza_cv' }, { version: '0004_recuperar_palavra_passe' }, { version: '0005_publicacoes' }, { version: '0006_anexos_newsletter' }]);
});

test('todas as tabelas de A4 existem', async () => {
  const db = await createTestDb();
  const { rows } = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  const names = rows.map(row => row.table_name);
  for (const table of TABLES) assert.ok(names.includes(table), `falta a tabela ${table}`);
  assert.equal(names.length, TABLES.length);
});

test('query com timeoutMs passa query_timeout ao pg; sem ele, a chamada fica igual', async () => {
  const seen = [];
  const pool = { query: async (...args) => { seen.push(args); return { rows: [{ ok: 1 }] }; }, connect: async () => { throw new Error('sem uso'); } };
  const db = createDb(pool);
  assert.deepEqual(await db.query('SELECT 1', [], { timeoutMs: 5000 }), { rows: [{ ok: 1 }] });
  await db.query('SELECT $1::int', [2]);
  assert.deepEqual(seen, [
    [{ text: 'SELECT 1', values: [], query_timeout: 5000 }],
    ['SELECT $1::int', [2]]
  ]);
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

test('db-migrate: falha mostra texto fixo e só códigos permitidos, nunca o utilizador', async () => {
  const { failureMessage } = await import('../../scripts/db-migrate.mjs');
  const auth = Object.assign(new Error('password authentication failed for user "utilizador_sintetico"'), { code: '28P01' });
  const text = failureMessage(auth);
  assert.ok(!text.includes('utilizador_sintetico'));
  assert.match(text, /código 28P01/);
  const network = Object.assign(new Error('connect ECONNREFUSED utilizador_sintetico'), { code: 'ECONNREFUSED' });
  assert.match(failureMessage(network), /código ECONNREFUSED/);
  assert.ok(!failureMessage(network).includes('utilizador_sintetico'));
  // Código fora do formato permitido: não sai.
  const odd = Object.assign(new Error('x'), { code: 'utilizador_sintetico' });
  assert.ok(!failureMessage(odd).includes('utilizador_sintetico'));
  assert.ok(!failureMessage(odd).includes('código'));
});

test('db-migrate (CLI): erro de autenticação com o utilizador não chega ao terminal', async () => {
  const { spawn } = await import('node:child_process');
  const { createServer } = await import('node:net');
  const { fileURLToPath } = await import('node:url');
  // Servidor falso: responde à mensagem inicial com o ErrorResponse que o Postgres manda numa
  // palavra-passe errada, cuja mensagem inclui o nome do utilizador.
  const field = (type, text) => Buffer.concat([Buffer.from(type), Buffer.from(`${text}\0`)]);
  const fields = Buffer.concat([
    field('S', 'FATAL'), field('C', '28P01'),
    field('M', 'password authentication failed for user "utilizador_sintetico"'), Buffer.from([0])
  ]);
  const length = Buffer.alloc(4);
  length.writeInt32BE(fields.length + 4);
  const errorResponse = Buffer.concat([Buffer.from('E'), length, fields]);
  const server = createServer(socket => socket.once('data', () => socket.end(errorResponse)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const script = fileURLToPath(new URL('../../scripts/db-migrate.mjs', import.meta.url));
    const child = spawn(process.execPath, [script], {
      env: { PATH: process.env.PATH, DATABASE_URL_UNPOOLED: `postgres://utilizador_sintetico:segredo_sintetico@127.0.0.1:${port}/mh` },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    child.stdin.end('127.0.0.1\n');
    const code = await new Promise(resolve => child.on('close', resolve));
    assert.equal(code, 1, output);
    assert.match(output, /Falhou a aplicação das migrações/);
    assert.match(output, /28P01/);
    assert.ok(!output.includes('utilizador_sintetico'), output);
    assert.ok(!output.includes('segredo_sintetico'), output);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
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
