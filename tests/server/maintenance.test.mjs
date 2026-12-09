// Tarefa 11: cron de hora a hora (GET /api/cron/hourly) e limpezas de retenção (server/maintenance.js).
// Porta Communications.purge de backend/communications.py e acrescenta as limpezas que só existem na Vercel
// (sessões, limites, folhetos pendentes, CV e PDF sem dono). Cada regra é testada no limite com um relógio falso:
// um segundo antes do prazo mantém-se, um segundo depois é apagado.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { enqueue } from '../../server/communications/mail.js';
import { loadConfig } from '../../server/config.js';
import { publishSnapshot, SNAPSHOT } from '../../server/content/publish.js';
import { purge, runHourly } from '../../server/maintenance.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob, createFakeCdn } from './helpers/fake-blob.mjs';
import { createFakeTransport } from './helpers/fake-transport.mjs';
import { devEnv, prodEnv, req } from './helpers/request.mjs';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SECRET = prodEnv.CRON_SECRET;
const SMTP = { MH_MAIL_MODE: 'smtp', MH_SMTP_HOST: 'smtp.example.test', MH_MAIL_FROM: 'Marco Horizonte <suporte@marcohorizonte.pt>' };

const hex = n => n.toString(16).padStart(32, '0');
const ts = ms => new Date(ms).toISOString();

async function setup(env = devEnv) {
  const db = await createTestDb();
  let now = NOW;
  const clock = () => now;
  const transport = createFakeTransport();
  const deps = { config: loadConfig(env), db, blob: createFakeBlob({ now: clock }), transport, now: clock, waitUntil() {} };
  const ids = async (table, where = 'true') => (await db.query(`SELECT id FROM ${table} WHERE ${where} ORDER BY id`)).rows.map(r => r.id);
  return { db, deps, ids, setNow: value => { now = value; } };
}

async function submission(db, id, { created, kind = 'career', cv = kind === 'career' } = {}) {
  await db.query(
    `INSERT INTO submissions (id, kind, name, email, created_at, cv_pathname) VALUES ($1, $2, 'Pessoa', 'p@example.test', $3, $4)`,
    [id, kind, ts(created), cv ? `cv/${id}.pdf` : null]
  );
}

async function mail(db, id, { state = 'sent', created = NOW, submissionId = null, subscriberId = null } = {}) {
  await db.query(
    `INSERT INTO mail (id, recipient, subject, mime, state, created_at, sending_since, submission_id, subscriber_id)
     VALUES ($1, 'p@example.test', 'Assunto', NULL, $2, $3, $4, $5, $6)`,
    [id, state, ts(created), state === 'sending' ? ts(NOW) : null, submissionId, subscriberId]
  );
}

async function subscriber(db, id, { status, expires = null, withdrawn = null }) {
  await db.query(
    'INSERT INTO subscribers (id, email, status, expires_at, withdrawn_at) VALUES ($1, $2, $3, $4, $5)',
    [id, `${id}@example.test`, status, expires === null ? null : ts(expires), withdrawn === null ? null : ts(withdrawn)]
  );
}

/** Grava um ficheiro no Blob falso como se tivesse sido carregado no instante `at`. */
async function upload(deps, setNow, store, pathname, at, body = '%PDF-1.4') {
  setNow(at);
  await deps.blob[store].put(pathname, body, { contentType: 'application/pdf' });
  setNow(NOW);
}

// --- Regras de retenção (uma por regra, no limite) --------------------------------------------------------------

test('pedidos com mais de 180 dias são apagados com o CV no Blob privado e os e-mails ligados', async () => {
  const { db, deps, ids, setNow } = await setup();
  const keep = hex(1);
  const old = hex(2);
  const oldMessage = hex(3);
  await submission(db, keep, { created: NOW - 180 * DAY + SECOND });
  await submission(db, old, { created: NOW - 180 * DAY - SECOND });
  await submission(db, oldMessage, { created: NOW - 200 * DAY, kind: 'message' });
  await upload(deps, setNow, 'privado', `cv/${keep}.pdf`, NOW - 180 * DAY);
  await upload(deps, setNow, 'privado', `cv/${old}.pdf`, NOW - 180 * DAY);
  await mail(db, hex(10), { submissionId: keep });
  await mail(db, hex(11), { submissionId: old });
  await mail(db, hex(12), { submissionId: oldMessage, state: 'failed' });

  const result = await purge(deps, NOW);

  assert.deepEqual(await ids('submissions'), [keep]);
  assert.ok(deps.blob.privado.has(`cv/${keep}.pdf`));
  assert.ok(!deps.blob.privado.has(`cv/${old}.pdf`));
  assert.deepEqual(await ids('mail'), [hex(10)]);
  assert.equal(result.submissions, 2);
});

test('se o Blob falhar ao apagar o CV, o pedido fica para a hora seguinte e as outras limpezas continuam', async () => {
  const { db, deps, ids, setNow } = await setup();
  const old = hex(2);
  await submission(db, old, { created: NOW - 181 * DAY });
  await upload(deps, setNow, 'privado', `cv/${old}.pdf`, NOW - 181 * DAY);
  await mail(db, hex(11), { submissionId: old });
  await db.query("INSERT INTO rate_limits (bucket, key_hash, count, window_ends) VALUES ('login', 'a', 1, $1)", [ts(NOW - SECOND)]);
  deps.blob.privado.failNext = 'del';

  const result = await purge(deps, NOW);

  assert.deepEqual(await ids('submissions'), [old]);
  assert.deepEqual(await ids('mail'), [hex(11)]);
  assert.ok(deps.blob.privado.has(`cv/${old}.pdf`));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rate_limits')).rows[0].n, 0);
  assert.deepEqual(result.errors, ['submissions']);
});

test('e-mails com mais de 7 dias são apagados, exceto em fila ou a enviar', async () => {
  const { db, deps, ids } = await setup();
  await mail(db, hex(1), { state: 'sent', created: NOW - 7 * DAY + SECOND });
  await mail(db, hex(2), { state: 'sent', created: NOW - 7 * DAY - SECOND });
  await mail(db, hex(3), { state: 'failed', created: NOW - 8 * DAY });
  await mail(db, hex(4), { state: 'uncertain', created: NOW - 8 * DAY });
  await mail(db, hex(5), { state: 'local', created: NOW - 8 * DAY });
  await mail(db, hex(6), { state: 'cancelled', created: NOW - 8 * DAY });
  await mail(db, hex(7), { state: 'queued', created: NOW - 30 * DAY });
  await mail(db, hex(8), { state: 'sending', created: NOW - 30 * DAY });

  const result = await purge(deps, NOW);

  assert.deepEqual(await ids('mail'), [hex(1), hex(7), hex(8)]);
  assert.equal(result.mail, 5);
});

test('inscrições pendentes são apagadas 24 h depois de expirarem, com os e-mails ligados', async () => {
  const { db, deps, ids } = await setup();
  await subscriber(db, hex(1), { status: 'pending', expires: NOW - DAY + SECOND });
  await subscriber(db, hex(2), { status: 'pending', expires: NOW - DAY - SECOND });
  await subscriber(db, hex(3), { status: 'active', expires: NOW - 30 * DAY });
  await mail(db, hex(10), { subscriberId: hex(1) });
  await mail(db, hex(11), { subscriberId: hex(2), state: 'local' });

  const result = await purge(deps, NOW);

  assert.deepEqual(await ids('subscribers'), [hex(1), hex(3)]);
  assert.deepEqual(await ids('mail'), [hex(10)]);
  assert.equal(result.subscribers, 1);
});

test('inscrições canceladas são apagadas 90 dias depois do cancelamento, com os e-mails ligados', async () => {
  const { db, deps, ids } = await setup();
  await subscriber(db, hex(1), { status: 'unsubscribed', withdrawn: NOW - 90 * DAY + SECOND });
  await subscriber(db, hex(2), { status: 'unsubscribed', withdrawn: NOW - 90 * DAY - SECOND });
  await subscriber(db, hex(3), { status: 'active' });
  await mail(db, hex(10), { subscriberId: hex(1) });
  await mail(db, hex(11), { subscriberId: hex(2), state: 'cancelled' });

  await purge(deps, NOW);

  assert.deepEqual(await ids('subscribers'), [hex(1), hex(3)]);
  assert.deepEqual(await ids('mail'), [hex(10)]);
});

test('cron não apaga mail em sending (nem de um subscritor apagado, nem antigo)', async () => {
  const { db, deps, ids } = await setup();
  await subscriber(db, hex(2), { status: 'unsubscribed', withdrawn: NOW - 100 * DAY });
  await mail(db, hex(11), { subscriberId: hex(2), state: 'sending', created: NOW - 30 * DAY });
  await mail(db, hex(12), { state: 'sending', created: NOW - 30 * DAY });

  await purge(deps, NOW);

  assert.deepEqual(await ids('subscribers'), []);
  assert.deepEqual(await ids('mail'), [hex(11), hex(12)]);
});

test('sessões expiradas e limites com a janela terminada são apagados', async () => {
  const { db, deps } = await setup();
  await db.query("INSERT INTO accounts (email, password_hash) VALUES ('equipa@example.test', 'x')");
  for (const [token, expires] of [['a', NOW + SECOND], ['b', NOW - SECOND]]) {
    await db.query("INSERT INTO sessions (token_hash, email, account_version, expires_at) VALUES ($1, 'equipa@example.test', 'v', $2)", [token, ts(expires)]);
  }
  for (const [key, ends] of [['a', NOW + SECOND], ['b', NOW - SECOND]]) {
    await db.query("INSERT INTO rate_limits (bucket, key_hash, count, window_ends) VALUES ('login', $1, 1, $2)", [key, ts(ends)]);
  }

  const result = await purge(deps, NOW);

  assert.deepEqual((await db.query('SELECT token_hash FROM sessions')).rows.map(r => r.token_hash), ['a']);
  assert.deepEqual((await db.query('SELECT key_hash FROM rate_limits')).rows.map(r => r.key_hash), ['a']);
  assert.equal(result.sessions, 1);
  assert.equal(result.rateLimits, 1);
});

test('folhetos pendentes com mais de 24 h são apagados; o resto do Blob público não é tocado', async () => {
  const { deps, setNow } = await setup();
  const recent = `folhetos/pendentes/${hex(1)}.pdf`;
  const old = `folhetos/pendentes/${hex(2)}.pdf`;
  await upload(deps, setNow, 'publico', recent, NOW - DAY + SECOND);
  await upload(deps, setNow, 'publico', old, NOW - DAY - SECOND);
  await upload(deps, setNow, 'publico', 'outro/ficheiro.pdf', NOW - 30 * DAY);

  const result = await purge(deps, NOW);

  assert.ok(deps.blob.publico.has(recent));
  assert.ok(!deps.blob.publico.has(old));
  assert.ok(deps.blob.publico.has('outro/ficheiro.pdf'));
  assert.equal(result.pendingFlyers, 1);
});

test('CV sem pedido (envio que falhou a meio) é apagado depois de 1 h; os CV com pedido ficam', async () => {
  const { db, deps, setNow } = await setup();
  await submission(db, hex(1), { created: NOW - 10 * DAY });
  await upload(deps, setNow, 'privado', `cv/${hex(1)}.pdf`, NOW - 10 * DAY);
  await upload(deps, setNow, 'privado', `cv/${hex(2)}.pdf`, NOW - HOUR - SECOND);
  await upload(deps, setNow, 'privado', `cv/${hex(3)}.pdf`, NOW - HOUR + SECOND);
  await upload(deps, setNow, 'privado', SNAPSHOT, NOW - 10 * DAY, '{"lojas":[],"folheto":{},"pdf":{"url":null}}');

  const result = await purge(deps, NOW);

  assert.ok(deps.blob.privado.has(`cv/${hex(1)}.pdf`));
  assert.ok(!deps.blob.privado.has(`cv/${hex(2)}.pdf`));
  assert.ok(deps.blob.privado.has(`cv/${hex(3)}.pdf`), 'um CV acabado de carregar pode ainda estar à espera do INSERT');
  assert.ok(deps.blob.privado.has(SNAPSHOT));
  assert.equal(result.orphanCvs, 1);
});

test('PDF do folheto sem dono é apagado; o da base de dados e o publicado no site ficam', async () => {
  const { db, deps, setNow } = await setup();
  const current = 'folhetos/1-atual.pdf';
  const published = 'folhetos/2-publicado.pdf';
  const orphan = 'folhetos/3-orfao.pdf';
  const fresh = 'folhetos/4-a-gravar.pdf';
  for (const name of [current, published, orphan]) await upload(deps, setNow, 'publico', name, NOW - 10 * DAY);
  await upload(deps, setNow, 'publico', fresh, NOW - HOUR + SECOND);
  await db.query(
    "INSERT INTO flyer (id, metadata, blob_url, blob_pathname, updated_at) VALUES (1, '{}', $1, $2, $3)",
    [`https://teste.public.blob.vercel-storage.com/${current}`, current, ts(NOW - 2 * HOUR)]
  );
  await db.query('UPDATE content_state SET updated_at = $1 WHERE id = 1', [ts(NOW - 2 * HOUR)]);
  // O snapshot ainda aponta para o PDF anterior (por exemplo, a publicação falhou).
  await deps.blob.privado.put(SNAPSHOT, JSON.stringify({ lojas: [], folheto: {}, pdf: { url: `https://teste.public.blob.vercel-storage.com/${published}` } }));

  const result = await purge(deps, NOW);

  assert.ok(deps.blob.publico.has(current));
  assert.ok(deps.blob.publico.has(published));
  assert.ok(!deps.blob.publico.has(orphan));
  assert.ok(deps.blob.publico.has(fresh), 'uma cópia acabada de fazer pode ainda estar à espera da base de dados');
  assert.equal(result.orphanFlyers, 1);
});

test('o PDF que o publishSnapshot publicou nunca é tratado como sem dono (o cron lê o mesmo snapshot que o site)', async () => {
  const { db, deps, setNow } = await setup();
  deps.cdn = createFakeCdn();
  const published = 'folhetos/2-publicado.pdf';
  const current = 'folhetos/5-atual.pdf';
  for (const name of [published, current]) await upload(deps, setNow, 'publico', name, NOW - 10 * DAY);
  await db.query(
    "INSERT INTO flyer (id, metadata, blob_url, blob_pathname, updated_at) VALUES (1, '{}', $1, $2, $3)",
    [`https://teste.public.blob.vercel-storage.com/${published}`, published, ts(NOW - 3 * HOUR)]
  );
  await publishSnapshot(deps);
  // Depois, a base passou a outro PDF, mas a publicação seguinte falhou: o site continua a mostrar o publicado.
  await db.query('UPDATE flyer SET blob_url = $1, blob_pathname = $2 WHERE id = 1', [`https://teste.public.blob.vercel-storage.com/${current}`, current]);
  await db.query('UPDATE content_state SET updated_at = $1 WHERE id = 1', [ts(NOW - 2 * HOUR)]);

  const result = await purge(deps, NOW);

  assert.ok(deps.blob.publico.has(published), 'o PDF que o site mostra fica');
  assert.ok(deps.blob.publico.has(current));
  assert.equal(result.orphanFlyers, 0);
});

test('PDF do folheto sem dono só é apagado 1 h depois da última alteração ao conteúdo (cache da CDN)', async () => {
  const { db, deps, setNow } = await setup();
  const orphan = 'folhetos/3-orfao.pdf';
  await upload(deps, setNow, 'publico', orphan, NOW - 10 * DAY);
  await db.query('UPDATE content_state SET updated_at = $1 WHERE id = 1', [ts(NOW - HOUR + SECOND)]);

  await purge(deps, NOW);
  assert.ok(deps.blob.publico.has(orphan));

  await db.query('UPDATE content_state SET updated_at = $1 WHERE id = 1', [ts(NOW - HOUR - SECOND)]);
  await purge(deps, NOW);
  assert.ok(!deps.blob.publico.has(orphan));
});

test('sem conseguir ler o ponteiro publicado, nenhum PDF do folheto é apagado', async () => {
  const { deps, setNow } = await setup();
  await upload(deps, setNow, 'publico', 'folhetos/3-orfao.pdf', NOW - 10 * DAY);
  deps.blob.privado.failNext = 'get';

  const result = await purge(deps, NOW);

  assert.ok(deps.blob.publico.has('folhetos/3-orfao.pdf'));
  assert.deepEqual(result.errors, ['orphanFlyers']);
});

// --- runHourly e a rota ------------------------------------------------------------------------------------------

test('runHourly: sending antigo → uncertain, envia o que ficou em fila e depois limpa', async () => {
  const { db, deps, ids, setNow } = await setup({ ...devEnv, ...SMTP });
  await mail(db, hex(1), { state: 'sending', created: NOW - 20 * MINUTE });
  await db.query('UPDATE mail SET sending_since = $1 WHERE id = $2', [ts(NOW - 16 * MINUTE), hex(1)]);
  setNow(NOW - HOUR);
  const queued = await db.transaction(tx => enqueue(tx, deps, { recipient: 'a@example.test', subject: 'S', body: 'B' }));
  setNow(NOW);
  await mail(db, hex(2), { state: 'sent', created: NOW - 8 * DAY });

  const result = await runHourly(deps);

  assert.equal(result.uncertain, 1);
  assert.equal(result.sent, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.purged.mail, 1);
  assert.deepEqual(result.errors, []);
  assert.equal(deps.transport.sent.length, 1);
  const states = Object.fromEntries((await db.query('SELECT id, state FROM mail')).rows.map(r => [r.id, r.state]));
  assert.deepEqual(states, { [hex(1)]: 'uncertain', [queued]: 'sent' });
  assert.deepEqual(await ids('mail', "state = 'sent'"), [queued]);
});

test('runHourly fecha campanhas em fila que já não têm envios pendentes (rede de segurança)', async () => {
  const { db, deps } = await setup();
  await db.query("INSERT INTO campaigns (id, subject, body, flyer, state) VALUES ($1, 'S', 'B', false, 'queued')", [hex(70)]);
  await subscriber(db, hex(60), { status: 'active' });
  await db.query("INSERT INTO mail (id, recipient, subject, state, campaign_id, subscriber_id) VALUES ($1, 'x@example.test', 'S', 'cancelled', $2, $3)", [hex(71), hex(70), hex(60)]);
  const result = await runHourly(deps);
  assert.deepEqual(result.errors, []);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'sent');
});

test('runHourly: o envio falhar não impede as limpezas', async () => {
  const { db, deps } = await setup({ ...devEnv, ...SMTP });
  // A primeira transação é a reclamação de uma mensagem pelo dispatch: falha uma vez.
  let failOnce = true;
  deps.db = {
    query: (...args) => db.query(...args),
    transaction: work => {
      if (!failOnce) return db.transaction(work);
      failOnce = false;
      return Promise.reject(new Error('falha simulada'));
    }
  };
  await mail(db, hex(2), { state: 'sent', created: NOW - 8 * DAY });

  const result = await runHourly(deps);

  assert.deepEqual(result.errors, ['dispatch']);
  assert.equal(result.purged.mail, 1);
});

test('cron sem segredo → 401, sem tocar na base de dados', async () => {
  const touched = [];
  const db = { query: async () => { touched.push('query'); return { rows: [] }; }, transaction: async () => { touched.push('tx'); } };
  const deps = { config: loadConfig(prodEnv), db, blob: createFakeBlob(), now: () => NOW, waitUntil() {} };
  const cases = [
    {},
    { authorization: 'Bearer ' },
    { authorization: `Bearer ${SECRET}x` },
    { authorization: `bearer ${SECRET}` },
    { authorization: SECRET },
    { authorization: `Basic ${SECRET}` }
  ];
  for (const headers of cases) {
    const response = await handle(req('GET', '/api/cron/hourly', { headers }), deps);
    assert.equal(response.status, 401, JSON.stringify(headers));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { error: 'Pedido não autorizado.' });
  }
  assert.deepEqual(touched, []);
});

test('fora de produção não há CRON_SECRET: o cron responde sempre 401', async () => {
  const { deps } = await setup();
  for (const authorization of ['Bearer null', 'Bearer undefined', 'Bearer ', `Bearer ${SECRET}`]) {
    const response = await handle(req('GET', '/api/cron/hourly', { headers: { authorization } }), deps);
    assert.equal(response.status, 401, authorization);
  }
});

test('cron com o segredo certo → 200 com os totais, sem dados pessoais', async () => {
  const { db, deps } = await setup(prodEnv);
  await submission(db, hex(2), { created: NOW - 181 * DAY, kind: 'message' });
  const response = await handle(req('GET', '/api/cron/hourly', { headers: { authorization: `Bearer ${SECRET}` } }), deps);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.purged.submissions, 1);
  assert.deepEqual(body.errors, []);
  assert.doesNotMatch(JSON.stringify(body), /@|Pessoa/);
});

test('cron com uma limpeza falhada → 500 (aparece como falhado na Vercel) e o log não tem dados pessoais', async () => {
  const { db, deps, setNow } = await setup(prodEnv);
  await submission(db, hex(2), { created: NOW - 181 * DAY });
  await upload(deps, setNow, 'privado', `cv/${hex(2)}.pdf`, NOW - 181 * DAY);
  deps.blob.privado.failNext = 'del';
  const logs = [];
  const original = console.error;
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const response = await handle(req('GET', '/api/cron/hourly', { headers: { authorization: `Bearer ${SECRET}` } }), deps);
    assert.equal(response.status, 500);
    assert.deepEqual((await response.json()).errors, ['submissions']);
  } finally {
    console.error = original;
  }
  assert.ok(logs.length > 0);
  for (const line of logs) assert.doesNotMatch(line, /@|Pessoa|cv\/|[0-9a-f]{32}/);
});
