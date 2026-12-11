// Integração PostgreSQL real: o PGlite serializa as transações e não reproduz esta corrida.
// Usa exclusivamente um cluster temporário local, sem ler DATABASE_URL nem as credenciais do projeto.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { applyMigrations, createDb } from '../../server/db.js';
import { tokenAction, unsubscribeToken } from '../../server/communications/newsletter.js';
import { loadConfig } from '../../server/config.js';
import { devEnv } from '../server/helpers/request.mjs';
import { createHash } from 'node:crypto';

const hex = n => String(n).padStart(32, '0');

test('duas ligações PostgreSQL: os últimos cancelamentos simultâneos fecham a campanha', { timeout: 15000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'mh-pg-'));
  const data = join(root, 'data');
  let started = false;
  let pool;
  t.after(async () => {
    await pool?.end();
    if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'], { stdio: 'pipe' });
    rmSync(root, { recursive: true, force: true });
  });
  execFileSync('initdb', ['-D', data, '-A', 'trust', '--no-locale'], { stdio: 'pipe' });
  execFileSync('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-o', `-F -k ${root} -c listen_addresses=''`, '-w', 'start'], { stdio: 'pipe' });
  started = true;
  pool = new pg.Pool({ host: root, database: 'postgres', max: 4, statement_timeout: 5000 });
  const db = createDb(pool);
  await applyMigrations(db, 'db/migrations');
  const config = loadConfig(devEnv);
  const campaign = hex(1);
  await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'Teste', 'Teste', 'queued')", [campaign]);
  const tokens = [];
  for (const n of [2, 3]) {
    const id = hex(n);
    const token = unsubscribeToken(config, id);
    tokens.push(token);
    await db.query("INSERT INTO subscribers(id, email, status, unsubscribe_token_hash) VALUES ($1, $2, 'active', $3)",
      [id, `teste${n}@example.test`, createHash('sha256').update(token).digest('hex')]);
    await db.query("INSERT INTO mail(id, recipient, subject, state, campaign_id, subscriber_id) VALUES ($1, $2, 'Teste', 'queued', $3, $4)",
      [hex(n + 10), `teste${n}@example.test`, campaign, id]);
  }
  // Ambas alteram a própria linha antes de reconciliar. Mantém transações e locks reais.
  let arrived = 0;
  let release;
  const bothCancelled = new Promise(resolve => { release = resolve; });
  const pids = new Set();
  const concurrentDb = {
    transaction: work => db.transaction(async tx => {
      pids.add((await tx.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
      const query = async (sql, params) => {
        const result = await tx.query(sql, params);
        if (sql.startsWith("UPDATE mail SET state = 'cancelled'")) {
          if (++arrived === 2) release();
          await bothCancelled;
        }
        return result;
      };
      return work({ query, transaction: inner => inner({ ...tx, query }) });
    })
  };
  await Promise.all(tokens.map(token => tokenAction({ db: concurrentDb, config, now: Date.now }, 'unsubscribe', token)));
  assert.equal(pids.size, 2, 'a corrida usa duas ligações distintas');
  assert.deepEqual((await db.query('SELECT state FROM mail ORDER BY id')).rows.map(row => row.state), ['cancelled', 'cancelled']);
  assert.deepEqual((await db.query('SELECT status FROM subscribers ORDER BY id')).rows.map(row => row.status), ['unsubscribed', 'unsubscribed']);
  assert.equal((await db.query('SELECT state FROM campaigns WHERE id = $1', [campaign])).rows[0].state, 'sent');
});
