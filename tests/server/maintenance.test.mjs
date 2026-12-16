// Tarefa 11: cron de hora a hora (GET /api/cron/hourly) e limpezas de retenção (server/maintenance.js).
// Referência histórica ao backend removido: Porta Communications.purge de backend/communications.py e acrescenta as limpezas que só existem na Vercel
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

test('um CV com falha persistente não bloqueia os outros 500 pedidos expirados nas execuções seguintes', async () => {
  const { db, deps, ids, setNow } = await setup();
  await db.query(
    `INSERT INTO submissions (id, kind, name, email, created_at, cv_pathname)
     SELECT lpad(to_hex(n), 32, '0'), 'career', 'Pessoa', 'p@example.test',
            to_timestamp($1::float8) + n * interval '1 second', 'cv/' || lpad(to_hex(n), 32, '0') || '.pdf'
     FROM generate_series(1, 501) n`, [(NOW - 181 * DAY) / 1000]
  );
  for (let n = 1; n <= 501; n++) {
    // O segundo CV já não existe: apagar continua a ser idempotente.
    if (n !== 2) await upload(deps, setNow, 'privado', `cv/${hex(n)}.pdf`, NOW - 181 * DAY);
  }
  await mail(db, hex(1001), { submissionId: hex(1) });
  await mail(db, hex(1002), { submissionId: hex(2) });
  const del = deps.blob.privado.del;
  deps.blob.privado.del = async pathnames => {
    if ([pathnames].flat().includes(`cv/${hex(1)}.pdf`)) throw new Error('falha persistente simulada');
    return del(pathnames);
  };

  const first = await purge(deps, NOW);
  assert.equal(first.submissions, 499);
  assert.deepEqual(first.errors, ['submissions']);
  assert.deepEqual(await ids('submissions'), [hex(1), hex(501)]);
  assert.deepEqual(await ids('mail'), [hex(1001)]);
  assert.ok(deps.blob.privado.has(`cv/${hex(1)}.pdf`));
  assert.ok(!deps.blob.privado.has(`cv/${hex(500)}.pdf`));

  const second = await purge(deps, NOW);
  assert.equal(second.submissions, 1);
  assert.deepEqual(second.errors, ['submissions']);
  assert.deepEqual(await ids('submissions'), [hex(1)]);
  assert.ok(!deps.blob.privado.has(`cv/${hex(501)}.pdf`));
  // Quando o Blob recupera, o único pedido retido também sai.
  deps.blob.privado.del = del;
  assert.equal((await purge(deps, NOW)).submissions, 1);
  assert.deepEqual(await ids('submissions'), []);
  assert.deepEqual(await ids('mail'), []);
});

/** `total` pedidos expirados, por ordem de criação; os CV de `failing` falham sempre ao apagar. */
async function expiredWithFailingCvs({ db, deps, setNow }, total, failing) {
  await db.query(
    `INSERT INTO submissions (id, kind, name, email, created_at, cv_pathname)
     SELECT lpad(to_hex(n), 32, '0'), 'career', 'Pessoa', 'p@example.test',
            to_timestamp($1::float8) + n * interval '1 second', 'cv/' || lpad(to_hex(n), 32, '0') || '.pdf'
     FROM generate_series(1, $2::int) n`, [(NOW - 181 * DAY) / 1000, total]
  );
  for (let n = 1; n <= total; n++) await upload(deps, setNow, 'privado', `cv/${hex(n)}.pdf`, NOW - 181 * DAY);
  const del = deps.blob.privado.del;
  const calls = [];
  deps.blob.privado.del = async pathnames => {
    calls.push([pathnames].flat().length);
    if ([pathnames].flat().some(pathname => failing(Number.parseInt(pathname.slice(3, 35), 16)))) throw new Error('falha persistente simulada');
    return del(pathnames);
  };
  return { calls, restore: () => { deps.blob.privado.del = del; } };
}

test('100 CV antigos sempre a falhar não impedem, em duas execuções, a limpeza dos outros 401 pedidos expirados', async () => {
  const ctx = await setup();
  const blob = await expiredWithFailingCvs(ctx, 501, n => n <= 100);

  const first = await purge(ctx.deps, NOW);
  const second = await purge(ctx.deps, NOW);

  assert.equal(first.submissions + second.submissions, 401);
  assert.deepEqual(second.errors, ['submissions']);
  assert.deepEqual(await ctx.ids('submissions'), Array.from({ length: 100 }, (_, i) => hex(i + 1)));
  assert.ok(ctx.deps.blob.privado.has(`cv/${hex(100)}.pdf`));
  assert.ok(!ctx.deps.blob.privado.has(`cv/${hex(501)}.pdf`));
  // O limite de chamadas ao Blob mantém-se em cada execução.
  assert.ok(blob.calls.length <= 80, `${blob.calls.length} chamadas`);
});

test('mais de 500 CV antigos sempre a falhar: a execução seguinte passa aos pedidos que ainda não falharam', async () => {
  const ctx = await setup();
  await expiredWithFailingCvs(ctx, 601, n => n <= 600);

  assert.equal((await purge(ctx.deps, NOW)).submissions, 0);
  const second = await purge(ctx.deps, NOW);

  assert.equal(second.submissions, 1);
  assert.ok(!ctx.deps.blob.privado.has(`cv/${hex(601)}.pdf`));
  assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM submissions')).rows[0].n, 600);
});

test('os cinco lotes a falhar: 100 CV antigos sempre indisponíveis e um em cada outro lote não impedem apagar os outros 396', async () => {
  const ctx = await setup();
  const bad = n => n <= 100 || [150, 250, 350, 450].includes(n);
  const blob = await expiredWithFailingCvs(ctx, 500, bad);
  const runs = [];
  for (let run = 0; run < 10; run++) {
    const before = blob.calls.length;
    runs.push((await purge(ctx.deps, NOW + run * HOUR)).submissions);
    assert.ok(blob.calls.length - before <= 40, `execução ${run + 1}: ${blob.calls.length - before} chamadas`);
  }
  // Antes: zero em todas as horas. Agora as duas primeiras apagam quase tudo e as seguintes acabam de isolar.
  assert.ok(runs[0] > 0 && runs[1] > 0 && runs[0] + runs[1] >= 350, `eliminados por execução: ${runs}`);
  assert.equal(runs.reduce((a, b) => a + b, 0), 396, `eliminados por execução: ${runs}`);
  const left = (await ctx.ids('submissions')).map(id => Number.parseInt(id, 16));
  assert.deepEqual(left, Array.from({ length: 500 }, (_, i) => i + 1).filter(bad));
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

test('runHourly termina a retenção antes de um envio iniciado aos 239 s ultrapassar os 300 s da função', async () => {
  const { db, deps, setNow } = await setup({ ...devEnv, ...SMTP });
  await submission(db, hex(1), { created: NOW - 181 * DAY, kind: 'message' });
  for (let n = 0; n < 2; n++) await enqueue(db, deps, { recipient: 'a@example.test', subject: 'S', body: 'B' });
  const remainingAtSend = [];
  const startedAt = [];
  deps.transport.send = async () => {
    startedAt.push((deps.now() - NOW) / SECOND);
    remainingAtSend.push((await db.query('SELECT count(*)::int AS n FROM submissions')).rows[0].n);
    setNow(deps.now() + (startedAt.length === 1 ? 239 * SECOND : 80 * SECOND));
  };

  const result = await runHourly(deps);
  assert.deepEqual(startedAt, [0, 239]);
  assert.deepEqual(remainingAtSend, [0, 0], 'os pedidos já saíram antes de entrar no SMTP, mesmo se a execução for interrompida durante o envio');
  assert.equal(result.purged.submissions, 1);
  assert.equal(result.sent, 2);
  assert.equal(deps.now() - NOW, 319 * SECOND);
});

for (const [cleanupMs, sent] of [[239 * SECOND, 1], [241 * SECOND, 0]]) {
  test(`runHourly desconta ${cleanupMs / SECOND} s de limpeza ao orçamento de envio`, async () => {
    const { db, deps, setNow } = await setup({ ...devEnv, ...SMTP });
    for (let n = 0; n < 2; n++) await enqueue(db, deps, { recipient: 'a@example.test', subject: 'S', body: 'B' });
    const list = deps.blob.publico.list;
    deps.blob.publico.list = async prefix => {
      if (prefix === 'folhetos/pendentes/') setNow(NOW + cleanupMs);
      return list(prefix);
    };
    deps.transport.send = async () => { setNow(deps.now() + 2 * SECOND); };

    const result = await runHourly(deps);
    assert.equal(result.sent, sent);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM mail WHERE state = 'queued'")).rows[0].n, 2 - sent);
    assert.deepEqual(result.errors, []);
  });
}

test('runHourly normaliza envios interrompidos, elimina o histórico expirado e envia a fila', async () => {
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
  // Falha precisamente a reclamação pelo dispatch, mantendo reais as transações das limpezas anteriores.
  let failOnce = true;
  deps.db = {
    query: (...args) => db.query(...args),
    transaction: work => db.transaction(tx => work({
      ...tx,
      query: (sql, params) => {
        if (failOnce && sql.includes('pg_advisory_xact_lock')) {
          failOnce = false;
          return Promise.reject(new Error('falha simulada'));
        }
        return tx.query(sql, params);
      }
    }))
  };
  await mail(db, hex(2), { state: 'sent', created: NOW - 8 * DAY });

  const result = await runHourly(deps);

  assert.deepEqual(result.errors, ['dispatch']);
  assert.equal(result.purged.mail, 1);
});

// A base de dados do Neon a acordar: em produção, às 22:00, 23:00 e 00:00 de 12/12, demorou 29 s, 46 s e 47 s.
// Cada tentativa falhada demora o connectionTimeoutMillis do pool (10 s) ou falha logo (ligação recusada).

/** Base de dados que recusa as primeiras `failures` consultas, cada uma a gastar `costMs` do relógio falso. */
function wakingDb(db, deps, setNow, { failures, costMs }) {
  const calls = [];
  // Cada consulta com o instante (relógio falso, desde NOW) e o limite pedido à sonda (timeoutMs).
  calls.log = [];
  deps.db = {
    query: (sql, params, options) => {
      calls.push(sql);
      calls.log.push({ sql, at: deps.now() - NOW, timeoutMs: options?.timeoutMs });
      if (calls.length <= failures) {
        setNow(deps.now() + costMs);
        return Promise.reject(new Error('timeout exceeded when trying to connect'));
      }
      return db.query(sql, params);
    },
    transaction: work => db.transaction(work)
  };
  return calls;
}

test('runHourly espera pela base de dados a acordar (47 s) e depois faz todos os passos sem erros', async () => {
  const { db, deps, setNow } = await setup();
  await mail(db, hex(2), { state: 'sent', created: NOW - 8 * DAY });
  const calls = wakingDb(db, deps, setNow, { failures: 4, costMs: 10 * SECOND });
  const pauses = [];
  deps.sleep = async ms => { pauses.push(ms); setNow(deps.now() + ms); };

  const result = await runHourly(deps);

  assert.deepEqual(result.errors, []);
  assert.equal(result.purged.mail, 1);
  assert.deepEqual(calls.slice(0, 5), Array(5).fill('SELECT 1'), 'quatro tentativas falhadas e a quinta responde');
  assert.deepEqual(pauses, [], 'cada tentativa já gastou os 10 s: tenta outra vez logo');
});

test('runHourly: com a ligação recusada de imediato, tenta de 10 em 10 s', async () => {
  const { db, deps, setNow } = await setup();
  const calls = wakingDb(db, deps, setNow, { failures: 3, costMs: 0 });
  const pauses = [];
  deps.sleep = async ms => { pauses.push(ms); setNow(deps.now() + ms); };

  const result = await runHourly(deps);

  assert.deepEqual(result.errors, []);
  assert.deepEqual(calls.slice(0, 4), Array(4).fill('SELECT 1'));
  assert.deepEqual(pauses, [10 * SECOND, 10 * SECOND, 10 * SECOND]);
});

test('runHourly desiste de esperar aos 90 s; os passos correm na mesma e a execução fica marcada como falhada', async () => {
  const { db, deps, setNow } = await setup();
  const calls = wakingDb(db, deps, setNow, { failures: Infinity, costMs: 10 * SECOND });
  deps.sleep = async ms => { setNow(deps.now() + ms); };

  const result = await runHourly(deps);

  assert.equal(calls.filter(sql => sql === 'SELECT 1').length, 9, 'tentativas começadas aos 0, 10, …, 80 s; a última acaba aos 90 s');
  assert.ok(result.errors.includes('uncertain'));
  assert.ok(result.errors.includes('submissions'));
});

test('runHourly com a base de dados pronta: uma só verificação, sem pausas', async () => {
  const { db, deps, setNow } = await setup();
  const calls = wakingDb(db, deps, setNow, { failures: 0, costMs: 0 });
  deps.sleep = async () => { throw new Error('não devia esperar'); };

  const result = await runHourly(deps);

  assert.deepEqual(result.errors, []);
  assert.equal(calls.filter(sql => sql === 'SELECT 1').length, 1);
});

// Revisão do PR #17: o prazo verifica-se ANTES de cada tentativa e cada sonda só tem o tempo que resta.

test('runHourly: recusas imediatas até ao limite — nenhuma sonda começa aos 90 s e os passos começam aos 90 s', async () => {
  const { db, deps, setNow } = await setup();
  const calls = wakingDb(db, deps, setNow, { failures: Infinity, costMs: 0 });
  deps.sleep = async ms => { setNow(deps.now() + ms); };

  await runHourly(deps);

  const probes = calls.log.filter(call => call.sql === 'SELECT 1');
  assert.deepEqual(probes.map(call => call.at / SECOND), [0, 10, 20, 30, 40, 50, 60, 70, 80]);
  for (const call of probes) assert.ok(call.timeoutMs > 0 && call.timeoutMs <= 90 * SECOND - call.at, JSON.stringify(call));
  assert.equal(calls.log.find(call => call.sql !== 'SELECT 1').at, 90 * SECOND, 'a espera acaba aos 90 s, não aos 100 s');
});

test('runHourly: uma sonda sem resposta só tem o tempo que resta e é cortada pelo limite da consulta (query_timeout)', async () => {
  const { db, deps, setNow } = await setup();
  const calls = [];
  deps.db = {
    query: (sql, params, options) => {
      calls.push({ sql, at: deps.now() - NOW, timeoutMs: options?.timeoutMs });
      if (sql !== 'SELECT 1') return db.query(sql, params);
      if (calls.length === 1) {
        setNow(deps.now() + 85 * SECOND);
        return Promise.reject(new Error('timeout exceeded when trying to connect'));
      }
      // Ligação aberta, SELECT 1 sem resposta: o pg devolve 'Query read timeout' ao fim de query_timeout e liberta a ligação.
      setNow(deps.now() + options.timeoutMs);
      return Promise.reject(new Error('Query read timeout'));
    },
    transaction: work => db.transaction(work)
  };
  deps.sleep = async ms => { setNow(deps.now() + ms); };

  const result = await runHourly(deps);

  assert.deepEqual(calls.filter(call => call.sql === 'SELECT 1'), [
    { sql: 'SELECT 1', at: 0, timeoutMs: 10 * SECOND },
    { sql: 'SELECT 1', at: 85 * SECOND, timeoutMs: 5 * SECOND }
  ]);
  assert.equal(calls.find(call => call.sql !== 'SELECT 1').at, 90 * SECOND);
  assert.deepEqual(result.errors, [], 'os passos correm depois da espera');
});

test('runHourly: uma sonda que nunca termina não prende a execução', async () => {
  const { db, deps, setNow } = await setup();
  let probes = 0;
  deps.db = {
    query: (sql, params) => {
      if (sql !== 'SELECT 1') return db.query(sql, params);
      probes++;
      if (probes === 1) {
        setNow(deps.now() + 90 * SECOND - 20);
        return Promise.reject(new Error('timeout exceeded when trying to connect'));
      }
      return new Promise(() => {});
    },
    transaction: work => db.transaction(work)
  };
  deps.sleep = async ms => { setNow(deps.now() + ms); };

  const result = await runHourly(deps);

  assert.equal(probes, 2);
  assert.deepEqual(result.errors, []);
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

test('HEAD autenticado no cron → 405 sem executar a manutenção', async () => {
  const { db, deps } = await setup(prodEnv);
  await submission(db, hex(2), { created: NOW - 181 * DAY, kind: 'message' });
  const headers = { authorization: `Bearer ${SECRET}` };
  const response = await handle(req('HEAD', '/api/cron/hourly', { headers }), deps);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
  assert.equal(await response.text(), '');
  const next = await handle(req('GET', '/api/cron/hourly', { headers }), deps);
  assert.equal((await next.json()).purged.submissions, 1);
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

for (const state of ['failed', 'uncertain']) {
  test(`retenção apaga o mail ${state} expirado mas conserva a falha da campanha após enviar a fila`, async () => {
    const { db, deps } = await setup({ ...devEnv, ...SMTP });
    const campaign = hex(70), person = hex(60);
    await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'S', 'B', 'queued')", [campaign]);
    await subscriber(db, person, { status: 'active' });
    await db.query("INSERT INTO mail(id, recipient, subject, state, campaign_id, subscriber_id, created_at) VALUES ($1, 'a@example.test', 'S', $2, $3, $4, $5)", [hex(71), state, campaign, person, ts(NOW - 8 * DAY)]);
    await enqueue(db, deps, { recipient: 'a@example.test', subject: 'S', body: 'B', campaignId: campaign, subscriberId: person });
    const result = await runHourly(deps);
    assert.equal(result.purged.mail, 1);
    assert.equal(result.sent, 1);
    assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'failed');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM mail WHERE id = $1', [hex(71)])).rows[0].n, 0);
    // Nem uma segunda reconciliação sem a linha antiga pode converter a campanha em sucesso.
    await runHourly(deps);
    assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'failed');
  });
}

for (const exhausted of ['calls', 'time']) {
  test(`falha geral do Blob tem orçamento de ${exhausted} e não bloqueia pedidos sem CV nem outras regras`, async () => {
    const { db, deps, setNow } = await setup();
    for (let n = 1; n <= 101; n++) await submission(db, hex(n), { created: NOW - 181 * DAY });
    await submission(db, hex(200), { created: NOW - 182 * DAY, kind: 'message' });
    await mail(db, hex(300), { state: 'sent', created: NOW - 8 * DAY });
    let calls = 0;
    deps.blob.privado.del = async () => {
      calls++;
      if (exhausted === 'time') setNow(NOW + 21 * SECOND);
      throw new Error('Blob indisponível');
    };
    const result = await purge(deps, NOW);
    assert.equal(result.submissions, 1);
    assert.equal(result.mail, 1);
    assert.deepEqual(result.errors, ['submissions']);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM submissions')).rows[0].n, 101);
    assert.ok(calls <= (exhausted === 'time' ? 1 : 40), `a tentativa de isolar falhas não pode disparar centenas de pedidos: ${calls}`);
  });
}

test('apagar um subscritor expirado mantém a falha agregada da campanha sem conservar o destinatário', async () => {
  const { db, deps } = await setup({ ...devEnv, ...SMTP });
  const campaign = hex(70);
  await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'S', 'B', 'queued')", [campaign]);
  await subscriber(db, hex(60), { status: 'unsubscribed', withdrawn: NOW - 91 * DAY });
  await subscriber(db, hex(61), { status: 'active' });
  await db.query("INSERT INTO mail(id, recipient, subject, state, campaign_id, subscriber_id) VALUES ($1, 'a@example.test', 'S', 'failed', $2, $3)", [hex(71), campaign, hex(60)]);
  await enqueue(db, deps, { recipient: 'b@example.test', subject: 'S', body: 'B', campaignId: campaign, subscriberId: hex(61) });
  await runHourly(deps);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'failed');
  assert.deepEqual((await db.query('SELECT id FROM subscribers')).rows.map(row => row.id), [hex(61)]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM mail WHERE subscriber_id = $1', [hex(60)])).rows[0].n, 0);
});

test('se guardar a falha agregada falhar, a eliminação do mail faz rollback e pode repetir-se', async () => {
  const { db, deps } = await setup();
  await db.query("INSERT INTO campaigns(id, subject, body, state) VALUES ($1, 'S', 'B', 'queued')", [hex(70)]);
  await db.query("INSERT INTO mail(id, recipient, subject, state, campaign_id, subscriber_id, created_at) VALUES ($1, 'a@example.test', 'S', 'failed', $2, $3, $4)", [hex(71), hex(70), hex(60), ts(NOW - 8 * DAY)]);
  const original = deps.db;
  deps.db = { query: db.query, transaction: work => db.transaction(tx => work({ ...tx, query: (sql, params) => {
    if (sql.startsWith('UPDATE campaigns SET had_purged_failure')) throw new Error('falha simulada');
    return tx.query(sql, params);
  } })) };
  assert.deepEqual((await purge(deps, NOW)).errors, ['mail']);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM mail')).rows[0].n, 1);
  deps.db = original;
  assert.equal((await purge(deps, NOW)).mail, 1);
  assert.deepEqual((await db.query('SELECT had_purged_failure FROM campaigns')).rows, [{ had_purged_failure: true }]);
});
