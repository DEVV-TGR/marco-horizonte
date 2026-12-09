// Tarefa 9: envio da fila por SMTP (dispatch, dispatchSoon, markUncertain, transporte).
// Porta test_smtp_worker_rechecks_consent_and_does_not_auto_retry e test_smtp_requires_explicit_destinations_and_local_mode_never_sends
// de tests/test_communications.py e acrescenta os casos do plano (Review Focus 1 e 2).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { createTransport, dispatch, dispatchSoon, enqueue, markUncertain, smtpConfigured } from '../../server/communications/mail.js';
import { loadConfig } from '../../server/config.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob } from './helpers/fake-blob.mjs';
import { createFakeTransport } from './helpers/fake-transport.mjs';
import { parseMail } from './helpers/mail.mjs';
import { devEnv } from './helpers/request.mjs';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const MINUTE = 60 * 1000;
const ORIGIN = 'http://localhost:3000';
const FAILED = 'O servidor SMTP não confirmou a entrega. Verifique a configuração antes de repetir.';
const UNCERTAIN = 'Envio interrompido; confirmar entrega antes de repetir.';
const SMTP_ENV = {
  ...devEnv,
  MH_MAIL_MODE: 'smtp',
  MH_SMTP_HOST: 'smtp.example.test',
  MH_MAIL_FROM: 'Marco Horizonte <suporte@marcohorizonte.pt>',
  MH_MESSAGES_EMAIL: 'atendimento@example.test',
  MH_CAREERS_EMAIL: 'recrutamento@example.test'
};

async function setup(env = SMTP_ENV) {
  const db = await createTestDb();
  const transport = createFakeTransport();
  const pending = [];
  let now = NOW;
  const deps = { config: loadConfig(env), db, blob: createFakeBlob(), transport, now: () => now, waitUntil: promise => pending.push(promise) };
  /** Põe um e-mail em fila como a aplicação o faz (enqueue numa transação). */
  const queue = (recipient = 'pessoa@example.test', extra = {}) => db.transaction(tx => enqueue(tx, deps, { recipient, subject: 'Assunto', body: 'Corpo', ...extra }));
  const row = async id => (await db.query('SELECT * FROM mail WHERE id = $1', [id])).rows[0];
  const states = async () => (await db.query('SELECT state, count(*)::int AS n FROM mail GROUP BY state ORDER BY state')).rows.map(r => `${r.state}:${r.n}`);
  return { db, deps, transport, pending, queue, row, states, setNow: value => { now = value; } };
}

/** Subscritor e uma campanha em fila para ele (as campanhas em si são da Tarefa 10). */
async function campaignFor(db, deps, { campaignId = 'c'.repeat(32), status = 'active', email = 'sub@example.test' } = {}) {
  const id = createHash('md5').update(email).digest('hex');
  await db.query('INSERT INTO subscribers (id, email, status) VALUES ($1, $2, $3)', [id, email, status]);
  await db.query("INSERT INTO campaigns (id, subject, body, flyer, state) VALUES ($1, 'Novidades', 'Texto', false, 'queued') ON CONFLICT (id) DO NOTHING", [campaignId]);
  const mailId = await db.transaction(tx => enqueue(tx, deps, { recipient: email, subject: 'Novidades', body: 'Texto', campaignId, subscriberId: id }));
  return { subscriberId: id, mailId, campaignId };
}

test('dispatch reclama cada mensagem uma única vez (dois dispatch ao mesmo tempo)', async () => {
  const { deps, transport, queue, states } = await setup();
  for (const email of ['a@example.test', 'b@example.test', 'c@example.test']) await queue(email);
  transport.delay = 5;
  const results = await Promise.all([dispatch(deps), dispatch(deps)]);
  assert.equal(transport.sent.length, 3); // 3 em fila → 3 envios, nunca 6
  assert.deepEqual(transport.sent.map(m => m.to).sort(), ['a@example.test', 'b@example.test', 'c@example.test']);
  assert.equal(results[0].sent + results[1].sent, 3);
  assert.deepEqual(await states(), ['sent:3']);
});

test('envio com sucesso: sent, MIME apagado, envelope com o endereço do remetente e o MIME tal como foi composto', async () => {
  const { deps, transport, queue, row } = await setup();
  const id = await queue();
  const queued = await row(id);
  assert.equal(queued.state, 'queued');
  assert.deepEqual(await dispatch(deps), { sent: 1, failed: 0 });
  assert.equal(transport.sent[0].from, 'suporte@marcohorizonte.pt');
  assert.equal(transport.sent[0].to, 'pessoa@example.test');
  assert.deepEqual(transport.sent[0].raw, queued.mime);
  assert.equal(parseMail(transport.sent[0].raw).headers.subject, 'Assunto');
  const sent = await row(id);
  assert.equal(sent.state, 'sent');
  assert.equal(sent.mime, null);
  assert.equal(sent.error, null);
  assert.equal(sent.sending_since.getTime(), NOW);
  // Já enviado: um segundo dispatch não volta a enviar.
  assert.deepEqual(await dispatch(deps), { sent: 0, failed: 0 });
  assert.equal(transport.sent.length, 1);
});

test('falha SMTP → failed com a mensagem genérica, sem detalhes do servidor, e nunca repetido automaticamente', async () => {
  const { deps, transport, queue, row } = await setup();
  const id = await queue();
  transport.failWith = new Error('535 5.7.8 autenticação falhou para suporte@marcohorizonte.pt em servidor.equiregis.eu');
  const logged = [];
  const original = { log: console.log, error: console.error, warn: console.warn };
  for (const level of Object.keys(original)) console[level] = (...args) => logged.push(args.join(' '));
  try {
    assert.deepEqual(await dispatch(deps), { sent: 0, failed: 1 });
  } finally {
    Object.assign(console, original);
  }
  const failed = await row(id);
  assert.equal(failed.state, 'failed');
  assert.equal(failed.error, FAILED);
  // O MIME fica, para a equipa poder repetir à mão (Tarefa 10).
  assert.ok(Buffer.isBuffer(failed.mime));
  for (const line of logged) {
    for (const secret of ['pessoa@example.test', 'suporte@', 'equiregis', '535']) assert.ok(!line.includes(secret), line);
  }
  transport.failWith = null;
  assert.deepEqual(await dispatch(deps), { sent: 0, failed: 0 });
  assert.equal(transport.sent.length, 0);
});

test('modo local nunca chama o transporte; sem SMTP configurado também não', async () => {
  const local = await setup(devEnv);
  await local.queue();
  // Uma linha em fila (por exemplo de antes de mudar o modo) também não sai em modo local.
  await local.db.query("UPDATE mail SET state = 'queued'");
  assert.deepEqual(await dispatch(local.deps), { sent: 0, failed: 0 });
  assert.equal(local.transport.sent.length, 0);
  assert.deepEqual(await local.states(), ['queued:1']);
  assert.equal(smtpConfigured(local.deps.config), false);
  assert.equal(smtpConfigured(loadConfig({ ...SMTP_ENV, MH_SMTP_HOST: '' })), false);
  assert.equal(smtpConfigured(loadConfig({ ...SMTP_ENV, MH_MAIL_FROM: '' })), false);
  assert.equal(smtpConfigured(loadConfig(SMTP_ENV)), true);
  const noTransport = await setup();
  await noTransport.queue();
  noTransport.deps.transport = null;
  assert.deepEqual(await dispatch(noTransport.deps), { sent: 0, failed: 0 });
  assert.deepEqual(await noTransport.states(), ['queued:1']);
});

test('limite por hora: com MH_SMTP_HOURLY_LIMIT=2 e 2 enviados na última hora, o 3.º fica em fila', async () => {
  const { db, deps, transport, queue, row, setNow } = await setup({ ...SMTP_ENV, MH_SMTP_HOURLY_LIMIT: '2' });
  await queue('a@example.test');
  await queue('b@example.test');
  assert.deepEqual(await dispatch(deps), { sent: 2, failed: 0 });
  const third = await queue('c@example.test');
  setNow(NOW + 59 * MINUTE);
  assert.deepEqual(await dispatch(deps), { sent: 0, failed: 0 });
  assert.equal((await row(third)).state, 'queued');
  // Uma hora depois do primeiro envio, há lugar outra vez.
  setNow(NOW + 60 * MINUTE + 1);
  assert.deepEqual(await dispatch(deps), { sent: 1, failed: 0 });
  assert.equal(transport.sent.length, 3);
  // Os que falharam não contam para o limite (a Equiregis não os aceitou).
  await db.query("UPDATE mail SET state = 'failed'");
  await queue('d@example.test');
  await queue('e@example.test');
  assert.deepEqual(await dispatch(deps), { sent: 2, failed: 0 });
});

test('dispatch com ids só envia esses; max e deadline param o ciclo', async () => {
  const { deps, transport, queue } = await setup();
  const a = await queue('a@example.test');
  await queue('b@example.test');
  const c = await queue('c@example.test');
  assert.deepEqual(await dispatch(deps, { ids: [a, c] }), { sent: 2, failed: 0 });
  assert.deepEqual(transport.sent.map(m => m.to).sort(), ['a@example.test', 'c@example.test']);
  await queue('d@example.test');
  assert.deepEqual(await dispatch(deps, { max: 1 }), { sent: 1, failed: 0 });
  // Prazo já esgotado: nada é reclamado.
  assert.deepEqual(await dispatch(deps, { deadlineMs: 0 }), { sent: 0, failed: 0 });
  assert.equal(transport.sent.length, 3);
});

test('subscritor cancelado entre a fila e o envio → cancelled, sem chamar o transporte', async () => {
  const { db, deps, transport, row } = await setup();
  const { mailId, subscriberId } = await campaignFor(db, deps);
  await db.query("UPDATE subscribers SET status = 'unsubscribed' WHERE id = $1", [subscriberId]);
  assert.deepEqual(await dispatch(deps), { sent: 0, failed: 0 });
  assert.equal(transport.sent.length, 0);
  const cancelled = await row(mailId);
  assert.equal(cancelled.state, 'cancelled');
  assert.equal(cancelled.mime, null);
});

test('a campanha passa a sent quando todos saem, ou a failed se algum falhou', async () => {
  const { db, deps, transport } = await setup();
  const ok = await campaignFor(db, deps, { campaignId: 'a'.repeat(32), email: 'um@example.test' });
  await campaignFor(db, deps, { campaignId: 'a'.repeat(32), email: 'dois@example.test' });
  await dispatch(deps);
  const state = async id => (await db.query('SELECT state FROM campaigns WHERE id = $1', [id])).rows[0].state;
  assert.equal(await state(ok.campaignId), 'sent');
  await campaignFor(db, deps, { campaignId: 'b'.repeat(32), email: 'tres@example.test' });
  transport.failWith = new Error('recusado');
  await dispatch(deps);
  assert.equal(await state('b'.repeat(32)), 'failed');
});

test('sending antigo passa a uncertain (há mais de 15 min) e nunca é repetido', async () => {
  const { db, deps, transport, queue, row } = await setup();
  const old = await queue('velho@example.test');
  const recent = await queue('recente@example.test');
  await db.query("UPDATE mail SET state = 'sending', sending_since = to_timestamp($2::float8 / 1000.0) WHERE id = $1", [old, NOW - 16 * MINUTE]);
  await db.query("UPDATE mail SET state = 'sending', sending_since = to_timestamp($2::float8 / 1000.0) WHERE id = $1", [recent, NOW - 14 * MINUTE]);
  assert.equal(await markUncertain(db, NOW), 1);
  const uncertain = await row(old);
  assert.equal(uncertain.state, 'uncertain');
  assert.equal(uncertain.error, UNCERTAIN);
  assert.equal((await row(recent)).state, 'sending');
  assert.deepEqual(await dispatch(deps), { sent: 0, failed: 0 });
  assert.equal(transport.sent.length, 0);
});

test('linha em fila sem MIME (das previews da Tarefa 7) → failed, sem chamar o transporte', async () => {
  const { db, deps, transport, queue, row } = await setup();
  const id = await queue();
  await db.query('UPDATE mail SET mime = NULL WHERE id = $1', [id]);
  assert.deepEqual(await dispatch(deps), { sent: 0, failed: 1 });
  assert.equal(transport.sent.length, 0);
  assert.equal((await row(id)).state, 'failed');
});

test('dispatchSoon: envia em segundo plano (waitUntil) só os ids dados; em modo local não agenda nada', async () => {
  const { deps, transport, pending, queue } = await setup();
  const other = await queue('outro@example.test');
  const id = await queue();
  dispatchSoon(deps, [id]);
  assert.equal(pending.length, 1);
  await Promise.all(pending);
  assert.deepEqual(transport.sent.map(m => m.to), ['pessoa@example.test']);
  assert.ok(other);
  const local = await setup(devEnv);
  dispatchSoon(local.deps, [await local.queue()]);
  dispatchSoon(deps, []);
  assert.equal(local.pending.length, 0);
  assert.equal(pending.length, 1);
});

test('dispatchSoon nunca rejeita: um erro da base fica registado sem dados pessoais', async () => {
  const { db, deps, pending, queue } = await setup();
  const id = await queue();
  await db.query('DROP TABLE campaigns');
  await db.query('ALTER TABLE mail RENAME TO mail_antiga');
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    dispatchSoon(deps, [id]);
    await Promise.all(pending);
  } finally {
    console.error = original;
  }
  assert.ok(logged.length > 0);
  for (const line of logged) assert.ok(!line.includes('pessoa@example.test'), line);
});

test('mensagem de contacto em modo SMTP sai logo a seguir ao pedido (waitUntil)', async () => {
  const { deps, transport, pending, states } = await setup();
  const response = await handle(new Request(`${ORIGIN}/api/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-real-ip': '198.51.100.9' },
    body: JSON.stringify({ email: 'ana@example.test', message: 'Olá', category: 'Comentário', stores: [], privacy: true })
  }), deps);
  assert.equal(response.status, 200);
  await Promise.all(pending);
  assert.equal(transport.sent.length, 1);
  assert.equal(transport.sent[0].to, 'atendimento@example.test');
  assert.equal(parseMail(transport.sent[0].raw).headers['reply-to'], 'ana@example.test');
  assert.deepEqual(await states(), ['sent:1']);
});

test('confirmação da newsletter em modo SMTP sai logo a seguir ao pedido', async () => {
  const { deps, transport, pending } = await setup();
  const response = await handle(new Request(`${ORIGIN}/api/newsletter/subscribe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-real-ip': '198.51.100.10' },
    body: JSON.stringify({ email: 'nova@example.test', consent: true })
  }), deps);
  assert.equal(response.status, 200);
  await Promise.all(pending);
  assert.deepEqual(transport.sent.map(m => m.to), ['nova@example.test']);
});

test('createTransport: SSL → secure; STARTTLS → requireTLS; timeout de 12 s; login só com utilizador; modo local → null', () => {
  const calls = [];
  const factory = options => {
    calls.push(options);
    return { sendMail: async message => calls.push(message) };
  };
  assert.equal(createTransport(loadConfig(devEnv), factory), null);
  assert.equal(createTransport(loadConfig({ ...SMTP_ENV, MH_SMTP_HOST: '' }), factory), null);
  createTransport(loadConfig({ ...SMTP_ENV, MH_SMTP_SECURITY: 'ssl', MH_SMTP_USER: 'suporte@marcohorizonte.pt', MH_SMTP_PASSWORD: 'x' }), factory);
  assert.deepEqual(calls[0], {
    host: 'smtp.example.test', port: 465, secure: true, requireTLS: false,
    auth: { user: 'suporte@marcohorizonte.pt', pass: 'x' },
    connectionTimeout: 12_000, greetingTimeout: 12_000, socketTimeout: 12_000, logger: false
  });
  const starttls = createTransport(loadConfig({ ...SMTP_ENV, MH_SMTP_SECURITY: 'starttls' }), factory);
  assert.equal(calls[1].port, 587);
  assert.equal(calls[1].secure, false);
  assert.equal(calls[1].requireTLS, true);
  assert.equal(calls[1].auth, undefined);
  return starttls.send({ from: 'a@x.pt', to: 'b@x.pt', raw: Buffer.from('mime') }).then(() => {
    assert.deepEqual(calls[2], { envelope: { from: 'a@x.pt', to: ['b@x.pt'] }, raw: Buffer.from('mime') });
  });
});
