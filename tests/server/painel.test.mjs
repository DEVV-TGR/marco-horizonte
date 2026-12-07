import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { createSession, passwordRecord } from '../../server/auth.js';
import { loadConfig } from '../../server/config.js';
import { createTestDb } from './helpers/db.mjs';
import { prodEnv, req } from './helpers/request.mjs';

const RECORD = await passwordRecord('uma-palavra-passe-de-teste');
const EMAIL = 'ana@mh.pt';
const NOW = Date.parse('2026-12-07T10:00:00Z');
const LOGIN = '/login/?next=%2Fpainel%2F';

const db = await createTestDb();
await db.query('INSERT INTO accounts (email, password_hash) VALUES ($1, $2)', [EMAIL, RECORD]);
const deps = { config: loadConfig(prodEnv), db, now: () => NOW, waitUntil() {} };
const token = await createSession(db, EMAIL, NOW);
const COOKIE = `mh_panel_session=${token}`;

const get = (path, { cookie, method = 'GET' } = {}) => handle(req(method, path, { headers: cookie ? { cookie } : {} }), deps);
const read = file => readFileSync(new URL(`../../privado/${file}`, import.meta.url));

const RESOURCES = [
  ['/painel/', 'painel/index.html', 'text/html'],
  ['/js/panel.js', 'js/panel.js', 'text/javascript'],
  ['/js/content-client.js', 'js/content-client.js', 'text/javascript'],
  ['/js/panel-pdf-preview.js', 'js/panel-pdf-preview.js', 'text/javascript'],
  ['/js/panel-communications.js', 'js/panel-communications.js', 'text/javascript'],
  ['/css/panel.css', 'css/panel.css', 'text/css'],
  ['/css/panel-communications.css', 'css/panel-communications.css', 'text/css']
];

test('sem sessão, o HTML do painel dá 303 para o login com cookie expirado', async () => {
  for (const path of ['/painel', '/painel/', '/painel/index.html', '/%70ainel/', '/painel/?demo=1']) {
    const response = await get(path);
    assert.equal(response.status, 303, path);
    assert.equal(response.headers.get('location'), LOGIN);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('set-cookie'), /^mh_panel_session=; .*Max-Age=0/);
    assert.equal(await response.text(), '');
  }
});

test('sem sessão, o JS e o CSS dão 401 JSON com cookie expirado', async () => {
  for (const path of ['/js/panel.js', '/js/%70anel.js?v=1', '/css/panel.css', '/js/panel-communications.js']) {
    const response = await get(path);
    assert.equal(response.status, 401, path);
    assert.deepEqual(await response.json(), { error: 'É necessário iniciar sessão.' });
    assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
  }
});

test('cookie forjado ou inválido é tratado como sem sessão', async () => {
  const html = await get('/painel/', { cookie: 'mh_panel_session=forjado' });
  assert.equal(html.status, 303);
  assert.equal((await get('/js/panel.js', { cookie: 'mh_panel_session=forjado' })).status, 401);
});

test('com sessão, cada um dos 7 recursos dá 200, o tipo certo, no-store e o conteúdo do ficheiro', async () => {
  for (const [path, file, type] of RESOURCES) {
    const response = await get(path, { cookie: COOKIE });
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.get('content-type').startsWith(`${type};`), path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), read(file), path);
  }
  assert.match(await (await get('/painel/', { cookie: COOKIE })).text(), /id="panel"/);
  for (const path of ['/painel', '/painel/index.html', '/%70ainel/', '/painel/?demo=1', '/js/%70anel.js?v=1']) {
    assert.equal((await get(path, { cookie: COOKIE })).status, 200, path);
  }
});

test('caminhos fora do mapa dão 404, com ou sem sessão', async () => {
  for (const path of ['/painel/../server/app.js', '/painel/%2e%2e/server/app.js', '/painel/x', '/js/panel.js/', '/js/PANEL.js', '/js/utils.js', '/painel//', '//painel/', '/painel/%5c..%5cserver', '/js/panel.js%00', '/js/%ff']) {
    for (const cookie of [undefined, COOKIE]) {
      const response = await get(path, { cookie });
      assert.equal(response.status, 404, path);
    }
  }
});

test('HEAD devolve o mesmo estado e cabeçalhos, sem corpo', async () => {
  assert.equal((await get('/painel/', { method: 'HEAD' })).status, 303);
  assert.equal((await get('/js/panel.js', { method: 'HEAD' })).status, 401);
  const ok = await get('/js/panel.js', { method: 'HEAD', cookie: COOKIE });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(ok.headers.get('content-length'), String(read('js/panel.js').byteLength));
  assert.equal(await ok.text(), '');
  const miss = await get('/painel/x', { method: 'HEAD' });
  assert.equal(miss.status, 404);
});

test('HEAD funciona em qualquer rota GET e não em rotas só POST', async () => {
  const saude = await handle(req('HEAD', '/api/saude'), deps);
  assert.equal(saude.status, 200);
  assert.equal(await saude.text(), '');
  assert.equal((await handle(req('HEAD', '/api/auth/login'), deps)).status, 404);
});

test('HEAD nunca tem corpo: também em 503, 404 e erros do handler', async () => {
  const empty = async (response, status) => {
    assert.equal(response.status, status);
    assert.equal(await response.text(), '');
  };
  await empty(await handle(req('HEAD', '/api/saude'), { ...deps, configError: true }), 503);
  await empty(await handle(req('HEAD', '/api/desconhecida'), deps), 404);
  await empty(await handle(req('HEAD', '/api/auth/login'), deps), 404);
  const original = console.error;
  console.error = () => {};
  try {
    await empty(await handle(req('HEAD', '/rebenta'), deps, [['GET', '/rebenta', () => { throw new Error('x'); }]]), 500);
  } finally { console.error = original; }
});
