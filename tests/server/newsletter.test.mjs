// Tarefa 8: newsletter com dupla confirmação (inscrição, confirmação, cancelamento).
// Porta os casos de newsletter de tests/test_communications.py e acrescenta os casos do plano.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { CONSENT, unsubscribeToken } from '../../server/communications/newsletter.js';
import { loadConfig } from '../../server/config.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob } from './helpers/fake-blob.mjs';
import { linkToken, parseMail } from './helpers/mail.mjs';
import { devEnv, prodEnv } from './helpers/request.mjs';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const EMAIL = 'subscriber@example.test';
const CONFIRM_SUBJECT = 'Confirme a sua newsletter Marco Horizonte';
const WELCOME_SUBJECT = 'Bem-vindo ao nosso horizonte';
const LOCAL_OK = 'Inscrição de teste registada. A confirmação está na caixa de saída local do painel; não foi enviado e-mail.';
const SMTP_OK = 'Se necessário, será enviada uma ligação de confirmação. Verifique o seu e-mail.';
const CONFIRMED = 'Inscrição confirmada. Bem-vindo ao nosso horizonte!';
const CANCELLED = 'Subscrição cancelada. Deixará de receber a newsletter.';
const EXPIRED = 'A confirmação expirou ou já foi utilizada. Pode voltar a inscrever-se.';
const INVALID = 'Esta ligação é inválida ou expirou.';
const UNAVAILABLE = 'Os formulários estão temporariamente indisponíveis. Contacte a sua loja.';
const SMTP_ENV = {
  MH_MAIL_MODE: 'smtp', MH_SMTP_HOST: 'smtp.example.test', MH_MAIL_FROM: 'Marco Horizonte <suporte@example.test>',
  MH_MESSAGES_EMAIL: 'atendimento@example.test', MH_CAREERS_EMAIL: 'recrutamento@example.test', MH_PRIVACY_EMAIL: 'privacidade@example.test',
  MH_OPERATOR_NAME: 'Operador de teste', MH_OPERATOR_ADDRESS: 'Morada de teste', MH_LEGAL_READY: '1'
};
const sha256 = value => createHash('sha256').update(value).digest('hex');

let ipCounter = 0;
const nextIp = () => `198.51.100.${(++ipCounter % 250) + 1}`;

async function setup(env = devEnv, shared = null) {
  const db = shared ?? await createTestDb();
  let now = NOW;
  const deps = { config: loadConfig(env), db, blob: createFakeBlob(), now: () => now, waitUntil() {} };
  const origin = deps.config.siteUrl;
  const post = (path, body, { ip = nextIp() } = {}) => handle(new Request(`${origin}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-real-ip': ip },
    body: JSON.stringify(body)
  }), deps);
  const subscribe = (email = EMAIL, extra = {}, options) => post('/api/newsletter/subscribe', { email, consent: true, ...extra }, options);
  const action = (action, token, options) => post('/api/newsletter/action', { action, token }, options);
  const mails = async (subject = null) => (await db.query('SELECT * FROM mail ORDER BY created_at, id')).rows.filter(row => subject === null || row.subject === subject);
  /** Token da ligação no e-mail mais recente com este assunto (como o Python lia da caixa de saída). */
  const token = async (subject, kind) => linkToken(parseMail((await mails(subject)).at(-1).mime).text, kind);
  const subscriber = async (email = EMAIL) => (await db.query('SELECT * FROM subscribers WHERE email = $1', [email])).rows[0];
  return { db, deps, subscribe, action, mails, token, subscriber, setNow: value => { now = value; } };
}

async function expectMessage(response, status, key, value) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body[key], value, JSON.stringify(body));
  return body;
}

test('inscrição em modo local: pendente, consentimento registado e e-mail de confirmação com o token no fragmento', async () => {
  const { subscribe, subscriber, mails, token } = await setup();
  const body = await expectMessage(await subscribe(' Subscriber@Example.TEST '), 200, 'message', LOCAL_OK);
  assert.equal(body.testMode, true);
  const row = await subscriber();
  assert.equal(row.status, 'pending');
  assert.equal(row.version, '2026-12-14');
  assert.equal(row.consent, CONSENT);
  assert.equal(row.created_at.getTime(), NOW);
  assert.equal(row.expires_at.getTime(), NOW + 24 * HOUR);
  assert.equal(row.confirmed_at, null);
  const [mail] = await mails();
  assert.equal(mail.recipient, EMAIL);
  assert.equal(mail.subject, CONFIRM_SUBJECT);
  assert.equal(mail.state, 'local');
  assert.equal(mail.subscriber_id, row.id);
  const { text } = parseMail(mail.mime);
  assert.match(text, /^Pediu para receber as novidades e o folheto\.\n\nConfirme a inscrição nas próximas 24 horas:\nhttp:\/\/localhost:3000\/newsletter\/\?action=confirm#token=[A-Za-z0-9_-]{43}\n\nSe não fez este pedido, ignore esta mensagem\. Não receberá campanhas sem confirmar\.\n\n—\n/);
  assert.match(await token(CONFIRM_SUBJECT, 'confirm'), /^[A-Za-z0-9_-]{43}$/);
});

test('inscrição em modo SMTP: texto de sucesso sem modo de teste e e-mail em fila', async () => {
  const { subscribe, mails } = await setup({ ...devEnv, ...SMTP_ENV });
  const body = await expectMessage(await subscribe(), 200, 'message', SMTP_OK);
  assert.equal(body.testMode, false);
  assert.equal((await mails())[0].state, 'queued');
});

test('inscrição: textos de erro do Python e nada gravado', async () => {
  const { subscribe, subscriber, mails } = await setup();
  await expectMessage(await subscribe(EMAIL, { consent: false }), 400, 'error', 'É necessário consentimento para receber a newsletter.');
  await expectMessage(await subscribe(EMAIL, { consent: 'true' }), 400, 'error', 'É necessário consentimento para receber a newsletter.');
  await expectMessage(await subscribe('sem-arroba'), 400, 'error', 'Indique um endereço de e-mail válido.');
  await expectMessage(await subscribe(''), 400, 'error', 'Preencha todos os campos obrigatórios.');
  await expectMessage(await subscribe(42), 400, 'error', 'Verifique os campos do formulário.');
  await expectMessage(await subscribe(EMAIL, { website: 'http://spam.example' }), 400, 'error', 'Não foi possível aceitar o pedido.');
  assert.equal(await subscriber(), undefined);
  assert.deepEqual(await mails(), []);
});

test('pedido repetido em 15 min não envia novo e-mail; depois, envia e o token anterior deixa de valer', async () => {
  const { subscribe, action, mails, token, setNow } = await setup();
  await subscribe();
  const first = await token(CONFIRM_SUBJECT, 'confirm');
  setNow(NOW + 15 * MINUTE - 1);
  await expectMessage(await subscribe(), 200, 'message', LOCAL_OK);
  assert.equal((await mails(CONFIRM_SUBJECT)).length, 1);
  setNow(NOW + 15 * MINUTE);
  await expectMessage(await subscribe(), 200, 'message', LOCAL_OK);
  assert.equal((await mails(CONFIRM_SUBJECT)).length, 2);
  const second = await token(CONFIRM_SUBJECT, 'confirm');
  assert.notEqual(second, first);
  await expectMessage(await action('confirm', first), 400, 'error', EXPIRED);
  await expectMessage(await action('confirm', second), 200, 'message', CONFIRMED);
  // Um subscritor ativo nunca recebe novo pedido de confirmação, nem passadas horas.
  setNow(NOW + 5 * HOUR);
  await expectMessage(await subscribe(), 200, 'message', LOCAL_OK);
  assert.equal((await mails(CONFIRM_SUBJECT)).length, 2);
});

test('dois pedidos ao mesmo tempo para o mesmo e-mail: um só subscritor e um só e-mail', async () => {
  const { subscribe, mails, db } = await setup();
  const responses = await Promise.all([subscribe(), subscribe(), subscribe()]);
  for (const response of responses) assert.equal(response.status, 200);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM subscribers')).rows[0].n, 1);
  assert.equal((await mails(CONFIRM_SUBJECT)).length, 1);
});

test('confirmação expira em 24 h', async () => {
  const { subscribe, action, token, setNow, subscriber } = await setup();
  await subscribe();
  const confirmToken = await token(CONFIRM_SUBJECT, 'confirm');
  setNow(NOW + 24 * HOUR);
  await expectMessage(await action('confirm', confirmToken), 400, 'error', EXPIRED);
  assert.equal((await subscriber()).status, 'pending');
  // Mesmo antes do fim do prazo funciona.
  const other = await setup();
  await other.subscribe();
  const valid = await other.token(CONFIRM_SUBJECT, 'confirm');
  other.setNow(NOW + 24 * HOUR - 1);
  await expectMessage(await other.action('confirm', valid), 200, 'message', CONFIRMED);
});

test('confirmar cria o e-mail de boas-vindas com ligação de cancelamento estável; o token só se usa uma vez', async () => {
  const { deps, subscribe, action, token, subscriber, mails, setNow } = await setup();
  await subscribe();
  const confirmToken = await token(CONFIRM_SUBJECT, 'confirm');
  setNow(NOW + 10 * MINUTE);
  await expectMessage(await action('confirm', confirmToken), 200, 'message', CONFIRMED);
  const row = await subscriber();
  assert.equal(row.status, 'active');
  assert.equal(row.confirmed_at.getTime(), NOW + 10 * MINUTE);
  assert.equal(row.token_hash, null);
  const [welcome] = await mails(WELCOME_SUBJECT);
  assert.equal(welcome.recipient, EMAIL);
  assert.equal(welcome.subscriber_id, row.id);
  assert.equal(welcome.campaign_id, null);
  const { text } = parseMail(welcome.mime);
  assert.match(text, /^A sua inscrição está confirmada\.\n\nPode cancelar a qualquer momento:\nhttp:\/\/localhost:3000\/newsletter\/\?action=unsubscribe#token=[0-9a-f]{64}\n/);
  const cancel = await token(WELCOME_SUBJECT, 'unsubscribe');
  // Estável: HMAC do id com MH_NEWSLETTER_KEY (as campanhas da Tarefa 10 usam o mesmo).
  assert.equal(cancel, unsubscribeToken(deps.config, row.id));
  assert.equal(row.unsubscribe_token_hash, sha256(cancel));
  await expectMessage(await action('confirm', confirmToken), 400, 'error', EXPIRED);
  assert.equal((await mails(WELCOME_SUBJECT)).length, 1);
});

test('confirmação e boas-vindas em HTML', async () => {
  const { subscribe, action, token, mails } = await setup();
  await subscribe();
  const { text, html } = parseMail((await mails(CONFIRM_SUBJECT))[0].mime);
  const confirmToken = linkToken(text, 'confirm');
  const url = `http://localhost:3000/newsletter/?action=confirm#token=${confirmToken}`;
  assert.ok(html.includes('Confirme a sua inscrição'));
  assert.ok(html.includes(`href="${url}"`), html);
  // O mesmo endereço também aparece escrito, para quem não vê o botão.
  assert.ok(html.split(url).length > 2);
  assert.ok(html.includes('Se não fez este pedido, ignore esta mensagem.'));
  await action('confirm', confirmToken);
  const welcome = parseMail((await mails(WELCOME_SUBJECT))[0].mime);
  const cancel = linkToken(welcome.text, 'unsubscribe');
  assert.ok(welcome.html.includes('Bem-vindo ao nosso horizonte'));
  assert.ok(welcome.html.includes(`href="http://localhost:3000/newsletter/?action=unsubscribe#token=${cancel}"`), welcome.html);
  assert.ok(welcome.html.includes('Pode cancelar a qualquer momento.'));
  assert.equal(await token(WELCOME_SUBJECT, 'unsubscribe'), cancel);
});

test('cancelar marca unsubscribed e cancela as campanhas em fila desse subscritor (só essas)', async () => {
  const { db, subscribe, action, token, subscriber, setNow } = await setup();
  await subscribe();
  await action('confirm', await token(CONFIRM_SUBJECT, 'confirm'));
  const { id } = await subscriber();
  await subscribe('outra@example.test');
  const other = (await subscriber('outra@example.test')).id;
  const insert = (mailId, subscriberId, campaignId, state) => db.query(
    "INSERT INTO mail (id, recipient, subject, mime, state, campaign_id, subscriber_id) VALUES ($1, 'x@example.test', 'Campanha', '\\x00'::bytea, $2, $3, $4)",
    [mailId, state, campaignId, subscriberId]
  );
  await insert('c1', id, 'campanha-1', 'queued');
  await insert('c2', id, 'campanha-2', 'local');
  await insert('c3', id, 'campanha-3', 'sent');
  await insert('c4', other, 'campanha-1', 'queued');
  const cancel = await token(WELCOME_SUBJECT, 'unsubscribe');
  setNow(NOW + HOUR);
  await expectMessage(await action('unsubscribe', cancel), 200, 'message', CANCELLED);
  const row = await subscriber();
  assert.equal(row.status, 'unsubscribed');
  assert.equal(row.withdrawn_at.getTime(), NOW + HOUR);
  const states = Object.fromEntries((await db.query("SELECT id, state, mime IS NULL AS sem_mime FROM mail WHERE id = ANY($1)", [['c1', 'c2', 'c3', 'c4']])).rows.map(r => [r.id, [r.state, r.sem_mime]]));
  assert.deepEqual(states, { c1: ['cancelled', true], c2: ['cancelled', true], c3: ['sent', false], c4: ['queued', false] });
  // O e-mail de boas-vindas (sem campanha) não é tocado.
  assert.equal((await db.query("SELECT state FROM mail WHERE subject = $1", [WELCOME_SUBJECT])).rows[0].state, 'local');
  // Cancelar de novo responde igual e mantém a data do primeiro cancelamento.
  setNow(NOW + 2 * HOUR);
  await expectMessage(await action('unsubscribe', cancel), 200, 'message', CANCELLED);
  assert.equal((await subscriber()).withdrawn_at.getTime(), NOW + HOUR);
});

test('reinscrever depois de cancelar volta a pendente, com nova confirmação', async () => {
  const { subscribe, action, token, subscriber, mails, setNow } = await setup();
  await subscribe();
  await action('confirm', await token(CONFIRM_SUBJECT, 'confirm'));
  await action('unsubscribe', await token(WELCOME_SUBJECT, 'unsubscribe'));
  setNow(NOW + HOUR);
  await subscribe();
  const row = await subscriber();
  assert.equal(row.status, 'pending');
  assert.equal(row.withdrawn_at, null);
  assert.equal(row.confirmed_at, null);
  assert.equal((await mails(CONFIRM_SUBJECT)).length, 2);
  await expectMessage(await action('confirm', await token(CONFIRM_SUBJECT, 'confirm')), 200, 'message', CONFIRMED);
});

test('a base guarda só hashes dos tokens', async () => {
  const { db, subscribe, action, token } = await setup();
  await subscribe();
  const confirmToken = await token(CONFIRM_SUBJECT, 'confirm');
  const pending = (await db.query('SELECT * FROM subscribers')).rows[0];
  assert.equal(pending.token_hash, sha256(confirmToken));
  assert.match(pending.unsubscribe_token_hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(pending).includes(confirmToken));
  await action('confirm', confirmToken);
  const cancel = await token(WELCOME_SUBJECT, 'unsubscribe');
  const active = (await db.query('SELECT * FROM subscribers')).rows[0];
  assert.equal(active.unsubscribe_token_hash, sha256(cancel));
  for (const value of [confirmToken, cancel]) assert.ok(!JSON.stringify(active).includes(value));
  // Nenhuma outra tabela (além do MIME do e-mail, que é o envio) tem os tokens.
  const dump = JSON.stringify((await db.query('SELECT * FROM rate_limits')).rows);
  assert.ok(!dump.includes(confirmToken) && !dump.includes(cancel));
});

test('ligações inválidas: ação desconhecida, token curto, longo, não texto ou inexistente', async () => {
  const { action, deps } = await setup();
  const post = body => handle(new Request('http://localhost:3000/api/newsletter/action', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'x-real-ip': nextIp() }, body: JSON.stringify(body)
  }), deps);
  for (const body of [
    { action: 'apagar', token: 'x'.repeat(43) },
    { action: 'confirm', token: 'x'.repeat(19) },
    { action: 'confirm', token: 'x'.repeat(101) },
    { action: 'unsubscribe', token: 42 },
    { action: ['unsubscribe'], token: 'x'.repeat(43) },
    {}
  ]) await expectMessage(await post(body), 400, 'error', INVALID);
  await expectMessage(await action('unsubscribe', 'f'.repeat(64)), 400, 'error', INVALID);
  await expectMessage(await action('confirm', 'f'.repeat(43)), 400, 'error', EXPIRED);
});

test('cancelar é permitido mesmo com os formulários indisponíveis; inscrever e confirmar não', async () => {
  const dev = await setup();
  await dev.subscribe();
  await dev.action('confirm', await dev.token(CONFIRM_SUBJECT, 'confirm'));
  const cancel = await dev.token(WELCOME_SUBJECT, 'unsubscribe');
  await dev.subscribe('pendente@example.test');
  const pendingToken = await dev.token(CONFIRM_SUBJECT, 'confirm');
  // Produção com MH_LEGAL_READY=0 (como está até se abrirem os formulários): fechados.
  const prod = await setup({ ...prodEnv, ...SMTP_ENV, MH_LEGAL_READY: '0' }, dev.db);
  await expectMessage(await prod.subscribe('nova@example.test'), 400, 'error', UNAVAILABLE);
  await expectMessage(await prod.action('confirm', pendingToken), 400, 'error', UNAVAILABLE);
  await expectMessage(await prod.action('unsubscribe', cancel), 200, 'message', CANCELLED);
  assert.equal((await dev.subscriber()).status, 'unsubscribed');
});

test('newsletter partilha o limite de 10 pedidos/10 min por IP com os formulários', async () => {
  const { subscribe, action } = await setup();
  const ip = '203.0.113.60';
  for (let i = 0; i < 10; i += 1) assert.equal((await subscribe(`p${i}@example.test`, {}, { ip })).status, 200);
  const blocked = await subscribe('p10@example.test', {}, { ip });
  await expectMessage(blocked, 429, 'error', 'Demasiados pedidos. Aguarde dez minutos e tente novamente.');
  assert.equal(blocked.headers.get('retry-after'), '600');
  await expectMessage(await action('unsubscribe', 'f'.repeat(64), { ip }), 429, 'error', 'Demasiados pedidos. Aguarde dez minutos e tente novamente.');
});

test('erro da base de dados: 503 e nada fica gravado', async () => {
  const { db, subscribe } = await setup();
  await db.query('DROP TABLE mail');
  const original = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  try {
    await expectMessage(await subscribe(), 503, 'error', 'Não foi possível registar o pedido. Tente novamente.');
  } finally {
    console.error = original;
  }
  assert.equal((await db.query('SELECT count(*)::int AS n FROM subscribers')).rows[0].n, 0);
  for (const line of logged) assert.ok(!line.includes(EMAIL), line);
});
