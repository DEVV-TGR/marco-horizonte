import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { createSession, parsePasswordRecord, passwordRecord, requireSession, verifyPassword } from '../../server/auth.js';
import { loadConfig } from '../../server/config.js';
import { clear, hit } from '../../server/rate-limit.js';
import { createTestDb } from './helpers/db.mjs';
import { prodEnv, req } from './helpers/request.mjs';

// Gerado com o código Python real (palavra-passe 'teste-compat-123'); valor só de teste.
const PY_FIXTURE = 'pbkdf2_sha256$600000$d1f34ce764a14dc1ac0d3eea8c418c7a553e7f7354cfc36d82b80adfe6dde368$374a37d6e850e483e9f301e447b834b158042e93a52f92a814c09c94e4496db6';
const PASSWORD = 'uma-palavra-passe-de-teste';
const EMAIL = 'ana@mh.pt';
const RECORD = await passwordRecord(PASSWORD);
const T0 = Date.parse('2026-12-07T10:00:00Z');
const BAD = 'O utilizador ou a palavra-passe não estão corretos.';

async function setup() {
  const db = await createTestDb();
  await db.query('INSERT INTO accounts (email, password_hash) VALUES ($1, $2)', [EMAIL, RECORD]);
  const clock = { t: T0 };
  const deps = { config: loadConfig(prodEnv), db, now: () => clock.t, waitUntil() {} };
  const call = (request, d = deps) => handle(request, d);
  const post = (path, body, opts = {}) => call(new Request(`https://marcohorizonte.pt${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://marcohorizonte.pt', 'x-real-ip': '203.0.113.9', ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(opts.headers ?? {}) },
    body: JSON.stringify(body ?? {})
  }));
  const login = (body = { email: EMAIL, password: PASSWORD }, opts) => post('/api/auth/login', body, opts);
  const session = cookie => call(req('GET', '/api/auth/session', { headers: cookie ? { cookie } : {} }));
  const cookieOf = response => response.headers.get('set-cookie').split(';')[0];
  return { db, deps, clock, call, post, login, session, cookieOf };
}

test('hash gerado pelo Python é aceite (e o errado não)', async () => {
  assert.equal(await verifyPassword(PY_FIXTURE, 'teste-compat-123'), true);
  assert.equal(await verifyPassword(PY_FIXTURE, 'outra'), false);
});

test('registos novos têm 600000 iterações, salt de 32 bytes e verificam-se', async () => {
  const parsed = parsePasswordRecord(RECORD);
  assert.equal(parsed.iterations, 600000);
  assert.equal(parsed.salt.length, 32);
  assert.equal(await verifyPassword(RECORD, PASSWORD), true);
  assert.equal(await verifyPassword(RECORD, `${PASSWORD}x`), false);
});

test('parsePasswordRecord respeita os limites do Python', () => {
  const salt = 'a'.repeat(32);
  const hash = 'b'.repeat(64);
  assert.ok(parsePasswordRecord(`pbkdf2_sha256$600000$${salt}$${hash}`));
  assert.ok(parsePasswordRecord(`pbkdf2_sha256$2000000$${'a'.repeat(128)}$${hash}`));
  for (const bad of [
    `pbkdf2_sha256$599999$${salt}$${hash}`, `pbkdf2_sha256$2000001$${salt}$${hash}`,
    `pbkdf2_sha256$600000$${'a'.repeat(30)}$${hash}`, `pbkdf2_sha256$600000$${'a'.repeat(130)}$${hash}`,
    `pbkdf2_sha256$600000$${salt}$${'b'.repeat(62)}`, `outro$600000$${salt}$${hash}`,
    `pbkdf2_sha256$600000$${salt}$zz`, `pbkdf2_sha256$600000$${salt}`, null, 42
  ]) assert.equal(parsePasswordRecord(bad), null, String(bad));
});

test('conta inexistente ou registo inválido: falso, mas com o custo de um hash', async () => {
  assert.equal(await verifyPassword(null, PASSWORD), false);
  assert.equal(await verifyPassword('lixo', PASSWORD), false);
  const t = performance.now();
  await verifyPassword(null, PASSWORD);
  assert.ok(performance.now() - t > 20, 'o hash falso deve ser calculado');
});

test('login certo define cookie seguro de 8 h', async () => {
  const { login } = await setup();
  const r = await login();
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /^mh_panel_session=[\w-]{40,}; Path=\/; Max-Age=28800; .*HttpOnly; SameSite=Lax; Secure/);
  assert.deepEqual(await r.json(), { authenticated: true, redirect: '/painel/' });
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('o e-mail é normalizado (espaços e maiúsculas)', async () => {
  const { login } = await setup();
  assert.equal((await login({ email: ' ANA@MH.PT ', password: PASSWORD })).status, 200);
});

test('a base guarda só o hash do token', async () => {
  const { db, login, cookieOf } = await setup();
  const token = cookieOf(await login()).split('=')[1];
  const { rows } = await db.query('SELECT token_hash, email, account_version FROM sessions');
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].token_hash, token);
  assert.equal(rows[0].token_hash, createHash('sha256').update(token).digest('hex'));
  assert.equal(rows[0].email, EMAIL);
  assert.equal(rows[0].account_version, RECORD);
});

test('GET session com sessão devolve email, expiresAt (ms) e contentMode', async () => {
  const { login, session, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  const r = await session(cookie);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { authenticated: true, email: EMAIL, expiresAt: T0 + 8 * 3600 * 1000, contentMode: 'server' });
});

test('GET session sem sessão ou com cookie forjado → 401 e cookie expirado', async () => {
  const { session } = await setup();
  for (const cookie of [undefined, 'mh_panel_session=forged']) {
    const r = await session(cookie);
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { authenticated: false });
    assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
  }
});

test('credenciais inválidas → 401 genérico, sem cookie nem sessão', async () => {
  const { db, login } = await setup();
  const cases = [
    { email: 'outra@mh.pt', password: PASSWORD }, { email: EMAIL, password: 'errada' },
    { email: [], password: {} }, { email: 'x'.repeat(255), password: PASSWORD }, { email: EMAIL, password: 'x'.repeat(513) },
    { email: '\ud800', password: PASSWORD }, { email: EMAIL, password: '\udfff' }
  ];
  for (const body of cases) {
    const r = await login(body, { headers: { 'x-real-ip': `198.51.100.${cases.indexOf(body)}` } });
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('set-cookie'), null);
    assert.deepEqual(await r.json(), { error: BAD });
  }
  assert.equal((await db.query('SELECT count(*)::int AS n FROM sessions')).rows[0].n, 0);
});

test('6.ª tentativa em 60 s → 429 com Retry-After; o IP não aparece em claro', async () => {
  const { db, login, clock } = await setup();
  for (let i = 0; i < 5; i += 1) assert.equal((await login({ email: EMAIL, password: 'errada' })).status, 401);
  const r = await login();
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: 'Demasiadas tentativas. Aguarde um minuto e tente novamente.' });
  const retry = Number(r.headers.get('retry-after'));
  assert.ok(retry >= 1 && retry <= 60);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM sessions')).rows[0].n, 0);
  const { rows } = await db.query('SELECT * FROM rate_limits');
  assert.equal(rows.length, 1);
  assert.match(rows[0].key_hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(rows).includes('203.0.113.9'));
  clock.t += 61_000;
  assert.equal((await login()).status, 200);
});

test('login bem-sucedido limpa as tentativas desse IP', async () => {
  const { db, login } = await setup();
  for (let i = 0; i < 4; i += 1) await login({ email: EMAIL, password: 'errada' });
  assert.equal((await login()).status, 200);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rate_limits')).rows[0].n, 0);
  for (let i = 0; i < 5; i += 1) assert.equal((await login({ email: EMAIL, password: 'errada' })).status, 401);
});

test('o contador é por IP', async () => {
  const { login } = await setup();
  for (let i = 0; i < 6; i += 1) await login({ email: EMAIL, password: 'errada' });
  assert.equal((await login(undefined, { headers: { 'x-real-ip': '203.0.113.77' } })).status, 200);
});

test('hit: limite, janela e clear', async () => {
  const db = await createTestDb();
  const opts = { max: 2, windowSeconds: 10, now: T0 };
  assert.equal(await hit(db, 'b', 'k', opts), 0);
  assert.equal(await hit(db, 'b', 'k', { ...opts, now: T0 + 1000 }), 0);
  assert.equal(await hit(db, 'b', 'k', { ...opts, now: T0 + 4000 }), 6);
  assert.equal(await hit(db, 'b', 'outro', opts), 0);
  assert.equal(await hit(db, 'b', 'k', { ...opts, now: T0 + 10_000 }), 0, 'janela terminada reinicia');
  await clear(db, 'b', 'k');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM rate_limits WHERE key_hash = 'k'")).rows[0].n, 0);
});

test('hit é atómico com pedidos em simultâneo', async () => {
  const db = await createTestDb();
  const results = await Promise.all(Array.from({ length: 8 }, () => hit(db, 'b', 'k', { max: 5, windowSeconds: 60, now: T0 })));
  assert.equal(results.filter(r => r === 0).length, 5);
  assert.ok(results.filter(r => r > 0).every(r => r === 60));
});

test('conta desativada revoga sessões existentes e impede novo login', async () => {
  const { db, login, session, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  assert.equal((await session(cookie)).status, 200);
  await db.query('UPDATE accounts SET active = false WHERE email = $1', [EMAIL]);
  assert.equal((await session(cookie)).status, 401);
  assert.equal((await login()).status, 401);
  await db.query('UPDATE accounts SET active = true WHERE email = $1', [EMAIL]);
  assert.equal((await session(cookie)).status, 200);
});

test('mudança de palavra-passe revoga sessões', async () => {
  const { db, login, session, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  const novo = await passwordRecord('outra-palavra-passe-longa');
  await db.query('UPDATE accounts SET password_hash = $2 WHERE email = $1', [EMAIL, novo]);
  assert.equal((await session(cookie)).status, 401);
  assert.equal((await login()).status, 401);
  assert.equal((await login({ email: EMAIL, password: 'outra-palavra-passe-longa' })).status, 200);
});

test('conta apagada revoga sessões', async () => {
  const { db, login, session, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  await db.query('DELETE FROM accounts');
  assert.equal((await session(cookie)).status, 401);
});

test('logout apaga a sessão e expira o cookie', async () => {
  const { db, login, post, session, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  const r = await post('/api/auth/logout', {}, { cookie });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { authenticated: false });
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM sessions')).rows[0].n, 0);
  assert.equal((await session(cookie)).status, 401);
});

test('logout sem sessão responde 200 e cookie expirado', async () => {
  const { post } = await setup();
  const r = await post('/api/auth/logout', {});
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
});

test('sessão expirada → 401 e cookie expirado', async () => {
  const { login, session, clock, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  clock.t += 8 * 3600 * 1000 - 1000;
  assert.equal((await session(cookie)).status, 200);
  clock.t = T0 + 8 * 3600 * 1000 + 1000;
  const r = await session(cookie);
  assert.equal(r.status, 401);
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
});

test('novo login roda a sessão: a anterior deixa de valer', async () => {
  const { db, login, session, cookieOf } = await setup();
  const first = cookieOf(await login());
  const second = cookieOf(await login(undefined, { cookie: first }));
  assert.notEqual(first, second);
  assert.equal((await session(first)).status, 401);
  assert.equal((await session(second)).status, 200);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM sessions')).rows[0].n, 1);
});

test('POST cross-origin → 403 (login e logout); content-type errado → 403', async () => {
  const { login, post, session, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  assert.equal((await login(undefined, { headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await post('/api/auth/logout', {}, { cookie, headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await post('/api/auth/logout', {}, { cookie, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await post('/api/auth/login', {}, { headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 403);
  assert.equal((await session(cookie)).status, 200);
});

test('JSON malformado → 400 e excessivo (> 4096 bytes) → 413, sem sessão', async () => {
  const { db, deps, call } = await setup();
  const raw = body => call(new Request('https://marcohorizonte.pt/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://marcohorizonte.pt' }, body }), deps);
  for (const body of ['[]', '{"email":', '{"email": NaN}', 'null']) assert.equal((await raw(body)).status, 400, body);
  const big = await raw(JSON.stringify({ email: 'x'.repeat(5000) }));
  assert.equal(big.status, 413);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM sessions')).rows[0].n, 0);
});

test('next externo ou qualquer outro é ignorado', async () => {
  const { login } = await setup();
  for (const next of ['https://evil.test', '//example.com/', '/\\example.com', '/painel/../login/', '/painel/?x=1', 42, null]) {
    assert.equal((await (await login({ email: EMAIL, password: PASSWORD, next })).json()).redirect, '/painel/');
  }
});

test('requireSession devolve a sessão ou uma resposta 401 com cookie expirado', async () => {
  const { deps, login, cookieOf } = await setup();
  const cookie = cookieOf(await login());
  const ok = await requireSession(req('GET', '/x', { headers: { cookie } }), deps);
  assert.equal(ok.email, EMAIL);
  const denied = await requireSession(req('GET', '/x'), deps);
  assert.ok(denied instanceof Response);
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), { error: 'É necessário iniciar sessão.' });
  assert.match(denied.headers.get('set-cookie'), /Max-Age=0/);
});

test('createSession devolve null se a palavra-passe mudou entre a verificação e a sessão', async () => {
  const { db } = await setup();
  assert.equal(await createSession(db, EMAIL, T0, 'pbkdf2_sha256$600000$antigo$antigo'), null);
  assert.equal(await createSession(db, 'outra@mh.pt', T0), null);
  assert.equal(typeof await createSession(db, EMAIL, T0, RECORD), 'string');
});

test('login: palavra-passe mudada a meio → 401; falha da base de dados → 500, não 401', async () => {
  const { db, deps, login } = await setup();
  const novo = await passwordRecord('outra-palavra-passe-longa');
  const racing = { ...db, query: async (text, params) => {
    const result = await db.query(text, params);
    if (text.startsWith('SELECT password_hash')) await db.query('UPDATE accounts SET password_hash = $1', [novo]);
    return result;
  } };
  const r = await handle(new Request('https://marcohorizonte.pt/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://marcohorizonte.pt' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) }), { ...deps, db: racing });
  assert.equal(r.status, 401);
  assert.deepEqual(await r.json(), { error: BAD });
  await db.query('UPDATE accounts SET password_hash = $1', [RECORD]);
  const broken = failing(db, 'INSERT INTO sessions');
  const original = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  let failed;
  try {
    failed = await handle(new Request('https://marcohorizonte.pt/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://marcohorizonte.pt' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) }), { ...deps, db: broken });
  } finally { console.error = original; }
  assert.equal(failed.status, 500);
  assert.equal(failed.headers.get('set-cookie'), null);
  assert.ok(logged.some(line => line.includes('POST /api/auth/login 500')));
  assert.ok(logged.every(line => !line.includes(EMAIL) && !line.includes('em baixo')));
});

test('login conta caracteres como o Python: 512 emojis entram, 513 não', async () => {
  const { db, login } = await setup();
  const longa = '😀'.repeat(512);
  await db.query('UPDATE accounts SET password_hash = $1', [await passwordRecord(longa)]);
  assert.equal((await login({ email: EMAIL, password: longa })).status, 200);
  const demasiado = '😀'.repeat(513);
  await db.query('UPDATE accounts SET password_hash = $1', [await passwordRecord(demasiado)]);
  assert.equal((await login({ email: EMAIL, password: demasiado })).status, 401);
});

/** Envolve a base de dados para falhar numa query, também dentro de transações. */
function failing(db, prefix) {
  const wrap = runner => ({
    ...runner,
    async query(text, params) {
      if (text.trimStart().startsWith(prefix)) throw new Error('base de dados em baixo');
      return runner.query(text, params);
    }
  });
  return { ...wrap(db), transaction: fn => db.transaction(tx => fn(wrap(tx))) };
}

test('login: se a rotação falhar a meio, nada muda (sessão anterior e contador ficam)', async () => {
  const { db, deps, login, session, cookieOf } = await setup();
  const first = cookieOf(await login());
  await login({ email: EMAIL, password: 'errada-errada' }, { cookie: first });
  const before = (await db.query('SELECT count(*)::int AS n FROM rate_limits')).rows[0].n;
  const original = console.error;
  console.error = () => {};
  let failed;
  try {
    failed = await handle(new Request('https://marcohorizonte.pt/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://marcohorizonte.pt', 'x-real-ip': '203.0.113.9', cookie: first },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD })
    }), { ...deps, db: failing(db, 'DELETE FROM rate_limits') });
  } finally { console.error = original; }
  assert.equal(failed.status, 500);
  assert.equal(failed.headers.get('set-cookie'), null);
  assert.equal((await session(first)).status, 200);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM sessions')).rows[0].n, 1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rate_limits')).rows[0].n, before);
  assert.ok(before > 0);
});

test('mudar a palavra-passe exige sessão e a credencial atual e invalida as sessões antigas', async () => {
  const { login, post, cookieOf, session } = await setup();
  const path = '/api/auth/change-password';
  const password = 'nova-palavra-passe-de-teste';
  const body = { currentPassword: PASSWORD, password };
  assert.equal((await post(path, body)).status, 401);
  const cookie = cookieOf(await login());
  const secondCookie = cookieOf(await login());
  assert.equal((await post(path, body, { cookie, headers: { origin: 'https://outro.example' } })).status, 403);
  assert.equal((await post(path, { ...body, currentPassword: 'incorreta' }, { cookie })).status, 400);
  const response = await post(path, body, { cookie });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await session(cookie)).status, 401);
  assert.equal((await session(secondCookie)).status, 401);
  assert.equal((await login()).status, 401);
  assert.equal((await login({ email: EMAIL, password })).status, 200);
});

test('recuperação responde por igual, envia pelo SMTP e só aceita uma utilização da ligação', async () => {
  const { db, deps, clock, post, login, cookieOf, session } = await setup();
  const { readText } = await import('../../server/communications/mail.js');
  const sent = [];
  const pending = [];
  deps.config = loadConfig({ ...prodEnv, MH_MAIL_MODE: 'smtp', MH_SMTP_HOST: 'smtp.example.test', MH_MAIL_FROM: 'Marco Horizonte <envio@example.test>' });
  deps.waitUntil = promise => pending.push(promise);
  deps.transport = { async send(message) { sent.push(message); } };
  const recover = email => post('/api/auth/recovery', { email });
  const reset = (token, password) => post('/api/auth/reset-password', { token, password });
  const password = 'a-nova-palavra-passe';
  const cookie = cookieOf(await login());

  const known = await recover(EMAIL);
  const unknown = await recover('desconhecido@mh.pt');
  assert.equal(known.status, 200);
  assert.equal(unknown.status, 200);
  assert.deepEqual(await known.json(), await unknown.json());
  await Promise.all(pending);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, EMAIL);
  const getToken = message => readText(message.raw).match(/https:\/\/marcohorizonte\.pt\/login\/\?action=reset#token=([\w-]{43})/)[1];
  const expiredToken = getToken(sent[0]);
  const { rows } = await db.query('SELECT recovery_hash FROM accounts WHERE email = $1', [EMAIL]);
  assert.equal(rows[0].recovery_hash, createHash('sha256').update(expiredToken).digest('hex'));
  assert.equal((await db.query('SELECT id FROM mail')).rows.length, 0);
  clock.t += 31 * 60 * 1000;
  assert.equal((await reset(expiredToken, password)).status, 400);
  assert.equal((await recover(EMAIL)).status, 200);
  await Promise.all(pending);
  const token = getToken(sent[1]);
  const attempts = await Promise.all([reset(token, password), reset(token, password)]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 400]);
  assert.equal((await session(cookie)).status, 401);
  assert.equal((await login({ email: EMAIL, password })).status, 200);
});

test('o e-mail de recuperação segue o modelo HTML dos outros e-mails (logo, botão) e mantém a parte de texto', async () => {
  const { deps, post } = await setup();
  const { parseMail } = await import('./helpers/mail.mjs');
  const sent = [];
  const pending = [];
  deps.config = loadConfig({ ...prodEnv, MH_MAIL_MODE: 'smtp', MH_SMTP_HOST: 'smtp.example.test', MH_MAIL_FROM: 'Marco Horizonte <envio@example.test>' });
  deps.waitUntil = promise => pending.push(promise);
  deps.transport = { async send(message) { sent.push(message); } };
  assert.equal((await post('/api/auth/recovery', { email: EMAIL })).status, 200);
  await Promise.all(pending);
  assert.equal(sent.length, 1);
  const { text, html } = parseMail(sent[0].raw);
  const link = text.match(/https:\/\/marcohorizonte\.pt\/login\/\?action=reset#token=[\w-]{43}/)?.[0];
  assert.ok(link, 'a parte de texto continua a ter a ligação');
  assert.ok(html?.startsWith('<!DOCTYPE html>'), 'tem parte HTML');
  assert.ok(html.includes('https://marcohorizonte.pt/assets/email/logo-marco-horizonte-466.png'), 'tem o logo');
  assert.ok(html.includes(`href="${link}"`), 'o botão leva à ligação');
  assert.ok(html.includes('Definir nova palavra-passe'), 'tem o texto do botão');
  assert.ok(html.includes('30 minutos'));
});
