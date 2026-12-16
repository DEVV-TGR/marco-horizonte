// Integração PostgreSQL real: o PGlite serializa as transações e não reproduz esta corrida.
// Usa exclusivamente um cluster temporário local, sem ler DATABASE_URL nem as credenciais do projeto.
import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { applyMigrations, createDb } from '../../server/db.js';
import { settleCampaigns, dispatch } from '../../server/communications/mail.js';
import { handle } from '../../server/app.js';
import { createSession } from '../../server/auth.js';
import { tokenAction, unsubscribeToken } from '../../server/communications/newsletter.js';
import { loadConfig } from '../../server/config.js';
import { startPostgres } from '../server/helpers/postgres.mjs';
import { devEnv } from '../server/helpers/request.mjs';
import { createHash } from 'node:crypto';
import { writeFlyer } from '../../server/content/repository.js';

const hex = n => String(n).padStart(32, '0');

async function postgres(t) {
  const cluster = startPostgres();
  const pool = new pg.Pool({ host: cluster.host, database: 'postgres', max: 4, statement_timeout: 5000 });
  t.after(async () => {
    await pool.end();
    cluster.stop();
  });
  const db = createDb(pool);
  await applyMigrations(db, 'db/migrations');
  return { db, pool };
}

test('publicações simultâneas do mesmo tipo nunca gravam períodos sobrepostos', { timeout: 15000 }, async t => {
  const { db } = await postgres(t);
  for (const pair of [[1, 2], [3, 4]]) {
    const save = id => db.transaction(tx => writeFlyer(tx, {
      metadata: { inicio: '2026-12-15', fim: '2026-12-16' },
      url: `https://teste.public.blob.vercel-storage.com/folhetos/${id}.pdf`,
      pathname: `folhetos/${id}.pdf`
    }, Date.now(), id));
    const results = await Promise.allSettled(pair.map(save));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.match(results.find(result => result.status === 'rejected').reason.message, /datas coincidem/);
  }
  assert.equal((await db.query('SELECT count(*)::int AS n FROM flyer')).rows[0].n, 2);
});

test('0005 e 0006 preservam os dados existentes e a segunda aplicação não altera nada', { timeout: 15000 }, async t => {
  const { db } = await postgres(t);
  await db.query('ALTER TABLE flyer DROP CONSTRAINT flyer_id_check; ALTER TABLE flyer ADD CONSTRAINT flyer_id_check CHECK (id = 1)');
  await db.query('ALTER TABLE campaigns DROP COLUMN attachments; ALTER TABLE mail DROP COLUMN attachment_delivery');
  await db.query("DELETE FROM schema_migrations WHERE version IN ('0005_publicacoes', '0006_anexos_newsletter')");
  await db.query("INSERT INTO flyer (id, metadata, blob_url, blob_pathname) VALUES (1, '{\"titulo\":\"Existente\"}', 'https://example.test/atual.pdf', 'folhetos/atual.pdf')");
  await db.query("INSERT INTO campaigns (id, subject, body, state) VALUES ($1, 'Existente', 'Corpo', 'draft')", [hex(1)]);
  await db.query("INSERT INTO mail (id, recipient, subject, mime, state) VALUES ($1, 'equipa@example.test', 'Existente', $2, 'queued')", [hex(2), Buffer.from('MIME existente')]);
  assert.deepEqual(await applyMigrations(db, 'db/migrations'), ['0005_publicacoes', '0006_anexos_newsletter']);
  assert.deepEqual((await db.query('SELECT metadata, blob_pathname FROM flyer')).rows, [{ metadata: { titulo: 'Existente' }, blob_pathname: 'folhetos/atual.pdf' }]);
  assert.deepEqual((await db.query('SELECT subject, attachments FROM campaigns')).rows, [{ subject: 'Existente', attachments: [] }]);
  const [mail] = (await db.query('SELECT mime, state, attachment_delivery FROM mail')).rows;
  assert.equal(mail.mime.toString(), 'MIME existente');
  assert.equal(mail.state, 'queued');
  assert.equal(mail.attachment_delivery, null);
  assert.deepEqual(await applyMigrations(db, 'db/migrations'), []);
});

test('duas ligações PostgreSQL: os últimos cancelamentos simultâneos fecham a campanha', { timeout: 15000 }, async t => {
  const { db } = await postgres(t);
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


test('retry concorrente com reconciliação reabre a campanha e o sucesso final fica sent', { timeout: 15000 }, async t => {
  const { db } = await postgres(t);
  const config = loadConfig(devEnv);
  const campaign = hex(1), subscriber = hex(2), mail = hex(3);
  await db.query("INSERT INTO accounts(email, password_hash) VALUES ('equipa@example.test', 'teste')");
  const session = await createSession(db, 'equipa@example.test', Date.now());
  await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'Teste', 'Teste', 'queued')", [campaign]);
  await db.query("INSERT INTO subscribers(id, email, status) VALUES ($1, 'p@example.test', 'active')", [subscriber]);
  await db.query("INSERT INTO mail(id, recipient, subject, mime, state, campaign_id, subscriber_id) VALUES ($1, 'p@example.test', 'Teste', $2, 'failed', $3, $4)", [mail, Buffer.from('Teste'), campaign, subscriber]);
  let locked, mailUpdated, settled;
  const campaignLocked = new Promise(resolve => { locked = resolve; });
  const retryUpdated = new Promise(resolve => { mailUpdated = resolve; });
  const settlementDone = new Promise(resolve => { settled = resolve; });
  const reconcile = db.transaction(tx => settleCampaigns({
    transaction: work => work({ query: async (sql, params) => {
      const result = await tx.query(sql, params);
      if (sql.startsWith('SELECT id FROM campaigns')) { locked(); await retryUpdated; }
      return result;
    } })
  }, [campaign])).finally(settled);
  await campaignLocked;
  const retryDb = { query: db.query, transaction: work => db.transaction(async tx => {
    const result = await work({ ...tx, query: async (sql, params) => {
      const rows = await tx.query(sql, params);
      if (sql.startsWith("UPDATE mail SET state = 'queued'")) mailUpdated();
      return rows;
    } });
    await settlementDone;
    return result;
  }) };
  const response = await handle(new Request('http://localhost:3000/api/communications/retry', {
    method: 'POST', headers: { cookie: `mh_panel_session=${session}`, origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: JSON.stringify({ id: mail })
  }), { db: retryDb, config, now: Date.now, waitUntil() {} });
  await reconcile;
  assert.equal(response.status, 200);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'queued');
  await dispatch({ db, now: Date.now, config: loadConfig({ ...devEnv, MH_MAIL_MODE: 'smtp', MH_SMTP_HOST: 'smtp.example.test', MH_MAIL_FROM: 'Teste <t@example.test>' }), transport: { async send() {} } });
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'sent');
});

test('reconciliação global só atualiza as campanhas que bloqueou antes de ler os envios', { timeout: 15000 }, async t => {
  const { db } = await postgres(t);
  await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'Teste', 'Teste', 'queued')", [hex(2)]);
  await settleCampaigns({ transaction: work => db.transaction(tx => work({ query: async (sql, params) => {
    const result = await tx.query(sql, params);
    if (sql.startsWith('SELECT id FROM campaigns')) await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'Nova', 'Nova', 'queued')", [hex(1)]);
    return result;
  } })) });
  assert.deepEqual((await db.query('SELECT state FROM campaigns ORDER BY id')).rows.map(row => row.state), ['queued', 'sent']);
});

test('0002 atualiza uma campanha existente sem mudar o resultado e não se repete', { timeout: 15000 }, async t => {
  const { db } = await postgres(t);
  // Reconstitui o esquema 0001 no cluster descartável para provar o upgrade, além da instalação vazia.
  await db.query('ALTER TABLE campaigns DROP COLUMN had_purged_failure');
  await db.query("DELETE FROM schema_migrations WHERE version = '0002_falhas_campanha'");
  await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'Existente', 'Corpo', 'failed')", [hex(1)]);
  assert.deepEqual(await applyMigrations(db, 'db/migrations'), ['0002_falhas_campanha']);
  assert.deepEqual((await db.query('SELECT subject, body, state, had_purged_failure FROM campaigns')).rows,
    [{ subject: 'Existente', body: 'Corpo', state: 'failed', had_purged_failure: false }]);
  assert.deepEqual(await applyMigrations(db, 'db/migrations'), []);
});
