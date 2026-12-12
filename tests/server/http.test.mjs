import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { HttpError, clientKey, expiredCookie, json, readJson, readMultipart, sameOrigin, sessionCookie } from '../../server/http.js';
import { loadConfig } from '../../server/config.js';
import { jsonReq, multipartReq, prodEnv, req } from './helpers/request.mjs';

const config = loadConfig(prodEnv);
const rejects = (promise, status) => assert.rejects(promise, e => e instanceof HttpError && e.status === status);

function depsWithConfigError(variable) {
  return { configError: Object.assign(new Error('x'), { variable }) };
}
const noDb = { config, db: new Proxy({}, { get() { throw new Error('a base de dados não devia ser usada'); } }) };

test('qualquer /api com config inválida responde 503 sem detalhes', async () => {
  for (const path of ['/api/auth/session', '/api/saude', '/painel/']) {
    const r = await handle(req('GET', path), depsWithConfigError('MH_HASH_KEY'));
    assert.equal(r.status, 503);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await r.json(), { error: 'Serviço em configuração. Tente mais tarde.' });
  }
});

test('rota /api desconhecida dá 404 {"error":"Pedido indisponível."}', async () => {
  const r = await handle(req('GET', '/api/xpto'), noDb);
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { error: 'Pedido indisponível.' });
  assert.equal((await handle(req('POST', '/api/saude'), noDb)).status, 404);
});

test('GET /api/saude dá {"ok":true} sem tocar na base', async () => {
  const r = await handle(req('GET', '/api/saude'), noDb);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('o router extrai parâmetros e converte erros HttpError e inesperados', async (t) => {
  const logs = [];
  t.mock.method(console, 'error', (...args) => logs.push(args.join(' ')));
  const table = [
    ['GET', '/api/item/:id', (_r, _d, p) => json(200, p)],
    ['POST', '/api/http', () => { throw new HttpError(413, 'O pedido excede o limite permitido.'); }],
    ['POST', '/api/boom', () => { throw new Error('dados: ana@exemplo.pt'); }]
  ];
  assert.deepEqual(await (await handle(req('GET', '/api/item/abc'), noDb, table)).json(), { id: 'abc' });
  assert.equal((await handle(req('GET', '/api/item/'), noDb, table)).status, 404);
  const limited = await handle(req('POST', '/api/http'), noDb, table);
  assert.equal(limited.status, 413);
  const boom = await handle(req('POST', '/api/boom', { body: 'ana@exemplo.pt' }), noDb, table);
  assert.equal(boom.status, 500);
  assert.deepEqual(logs, ['[mh] POST /api/boom 500']);
});

test('multipart exige Origin permitida', () => {
  assert.equal(sameOrigin(multipartReq({ origin: null }), config, { requireOrigin: true }), false);
  assert.equal(sameOrigin(multipartReq({ origin: 'https://evil.test' }), config, { requireOrigin: true }), false);
  assert.equal(sameOrigin(multipartReq({ origin: 'https://marcohorizonte.pt' }), config, { requireOrigin: true }), true);
  assert.equal(sameOrigin(multipartReq({ origin: null }), config, { requireOrigin: false }), true);
});

test('Sec-Fetch-Site cross-site é sempre recusado', async () => {
  const request = () => jsonReq({ a: 1 }, { headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(sameOrigin(request(), config), false);
  assert.equal(sameOrigin(request(), config, { requireOrigin: true }), false);
  await rejects(readJson(request(), 4096, config), 403);
  const ok = jsonReq({ a: 1 }, { headers: { 'sec-fetch-site': 'same-origin' } });
  assert.deepEqual(await readJson(ok, 4096, config), { a: 1 });
});

test('JSON com Origin de outro domínio ou sem Content-Type JSON dá 403', async () => {
  await rejects(readJson(jsonReq({ a: 1 }, { origin: 'https://evil.test' }), 4096, config), 403);
  await rejects(readJson(jsonReq({ a: 1 }, { headers: { 'content-type': 'text/plain' } }), 4096, config), 403);
  assert.deepEqual(await readJson(jsonReq({ a: 1 }, { origin: null }), 4096, config), { a: 1 });
});

test('JSON acima do limite dá 413 e corpo não-JSON dá 403', async () => {
  await rejects(readJson(jsonReq({ texto: 'x'.repeat(5000) }), 4096, config), 413);
  const chunked = new Request('https://marcohorizonte.pt/api/x', {
    method: 'POST', headers: { 'content-type': 'application/json' }, duplex: 'half',
    body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"a":"' + 'x'.repeat(5000) + '"}')); c.close(); } })
  });
  await rejects(readJson(chunked, 4096, config), 413);
  await rejects(readJson(jsonReq(null, { headers: { 'content-type': 'text/plain' }, raw: 'olá' }), 4096, config), 403);
  await rejects(readJson(req('POST', '/api/x', { headers: { 'content-type': 'multipart/form-data; boundary=a' }, body: 'x' }), 4096, config), 403);
});

test('JSON com NaN/Infinity ou que não é objeto dá 400', async () => {
  for (const raw of ['{"a":NaN}', '{"a":Infinity}', '{"a":1e999}', '[1]', '"x"', 'null', '42', '{', '']) {
    await rejects(readJson(jsonReq(null, { raw }), 4096, config), 400);
  }
  assert.deepEqual(await readJson(jsonReq({ a: [1, { b: 2 }] }), 4096, config), { a: [1, { b: 2 }] });
});

test('readMultipart devolve FormData, recusa excesso e tipo errado', async () => {
  const form = await readMultipart(multipartReq({ origin: 'https://marcohorizonte.pt', parts: { nome: 'Ana' } }), 4096, config);
  assert.equal(form.get('nome'), 'Ana');
  await rejects(readMultipart(multipartReq({ origin: 'https://marcohorizonte.pt', parts: { cv: 'x'.repeat(5000) } }), 1000, config), 413);
  await rejects(readMultipart(jsonReq({ a: 1 }), 4096, config), 403);
});

test('readMultipart sem Origin ou com Origin alheia dá 403', async () => {
  await rejects(readMultipart(multipartReq({ origin: null }), 4096, config), 403);
  await rejects(readMultipart(multipartReq({ origin: 'https://evil.test' }), 4096, config), 403);
});

test('readJson e readMultipart sem config falham alto', async () => {
  await assert.rejects(readJson(jsonReq({ a: 1 }), 4096), TypeError);
  await assert.rejects(readMultipart(multipartReq({ origin: 'https://marcohorizonte.pt' }), 4096), TypeError);
});

test('json() define no-store, cookie e Retry-After', async () => {
  const r = json(429, { error: 'x' }, { cookie: 'a=b', retryAfter: 30 });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('set-cookie'), 'a=b');
  assert.equal(r.headers.get('retry-after'), '30');
  assert.match(r.headers.get('content-type'), /^application\/json/);
});

test('clientKey é HMAC hex estável, depende da chave e não contém o IP', () => {
  const a = clientKey(req('GET', '/', { headers: { 'x-real-ip': '203.0.113.7' } }), config);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, clientKey(req('GET', '/', { headers: { 'x-real-ip': '203.0.113.7' } }), config));
  assert.notEqual(a, clientKey(req('GET', '/', { headers: { 'x-real-ip': '203.0.113.8' } }), config));
  assert.notEqual(a, clientKey(req('GET', '/', { headers: { 'x-real-ip': '203.0.113.7' } }), { hashKey: Buffer.alloc(32, 1) }));
});

test('cookies de sessão', () => {
  const token = 'a'.repeat(43);
  assert.match(sessionCookie(token, config), /^mh_panel_session=[\w-]{40,}; Path=\/; Max-Age=28800; .*HttpOnly; SameSite=Lax; Secure/);
  assert.equal(sessionCookie(token, config), `mh_panel_session=${token}; Path=/; Max-Age=28800; HttpOnly; SameSite=Lax; Secure`);
  assert.equal(expiredCookie(config), 'mh_panel_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure');
});
