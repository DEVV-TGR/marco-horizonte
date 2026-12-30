// Tarefa 5: conteúdo das lojas, dados públicos e snapshot.
// Proveniência histórica: tests/test_shared_content.py do backend removido (o que se aplica sem SQLite e sem PDF) e acrescenta os casos do plano.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { createSession, passwordRecord } from '../../server/auth.js';
import { loadConfig } from '../../server/config.js';
import { BASE } from '../../server/content/base.js';
import { SNAPSHOT } from '../../server/content/publish.js';
import { ContentError, validateSlots, validateStore, validateStores } from '../../server/content/validate.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob, createFakeCdn } from './helpers/fake-blob.mjs';
import { prodEnv, req } from './helpers/request.mjs';

const RECORD = await passwordRecord('uma-palavra-passe-de-teste');
const EMAIL = 'ana@mh.pt';
const NOW = Date.parse('2026-12-07T10:00:00Z');
const ORIGIN = 'https://marcohorizonte.pt';
const PUBLIC_CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
const PUBLISH_ERROR = 'Não foi possível publicar as alterações no site. Ficaram guardadas e serão publicadas na próxima gravação.';
const baseFile = name => JSON.parse(readFileSync(new URL(`../../conteudo/base/${name}.json`, import.meta.url), 'utf8'));
const copy = value => structuredClone(value);
/** O snapshot publicado no Blob privado ({ lojas, folheto, pdf }), ou undefined. */
const published = blob => blob.privado.json(SNAPSHOT);

async function setup({ env = prodEnv } = {}) {
  const db = await createTestDb();
  await db.query('INSERT INTO accounts (email, password_hash) VALUES ($1, $2)', [EMAIL, RECORD]);
  const token = await createSession(db, EMAIL, NOW);
  const blob = createFakeBlob();
  const cdn = createFakeCdn();
  const deps = { config: loadConfig(env), db, blob, cdn, now: () => NOW, waitUntil() {} };
  const call = (method, path, { body, auth = true, origin = ORIGIN, cookie } = {}) => {
    const headers = {};
    if (auth) headers.cookie = cookie ?? `mh_panel_session=${token}`;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      if (origin) headers.origin = origin;
    }
    return handle(req(method, path, { headers, body: body === undefined ? undefined : JSON.stringify(body) }), deps);
  };
  const content = async () => (await (await call('GET', '/api/content')).json()).stores;
  return { db, blob, cdn, deps, call, content, token };
}

/** Deps cuja base de dados falha em qualquer utilização: prova que as leituras públicas não a acordam. */
function depsWithoutDb(extra = {}) {
  const forbidden = () => { throw new Error('a base de dados não pode ser usada'); };
  return { config: loadConfig(prodEnv), db: { query: forbidden, transaction: forbidden }, blob: createFakeBlob(), cdn: createFakeCdn(), now: () => NOW, waitUntil() {}, ...extra };
}

// ---------------------------------------------------------------------------------------------
// Portados de tests/test_shared_content.py
// ---------------------------------------------------------------------------------------------

test('publicação partilhada exige sessão e origem em cada alteração', async () => {
  const { call, content } = await setup();
  const store = { ...copy(BASE.stores[0]), morada: 'Rua publicada 42' };
  const anonymous = await call('PUT', '/api/content', { body: { store }, auth: false });
  assert.equal(anonymous.status, 401);
  assert.deepEqual(await anonymous.json(), { error: 'É necessário iniciar sessão.' });
  assert.match(anonymous.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await call('PUT', '/api/content', { body: { store }, origin: 'https://other.example' })).status, 403);
  assert.equal((await call('PUT', '/api/content', { body: { store } })).status, 200);
  const published = await (await call('GET', '/data/lojas.json', { auth: false })).json();
  assert.equal(published[0].morada, 'Rua publicada 42');
  assert.equal((await content())[0].morada, 'Rua publicada 42');
  assert.equal((await (await call('GET', '/data/config.json', { auth: false })).json()).contentMode, 'server');
  assert.equal((await call('POST', '/api/auth/logout', { body: {} })).status, 200);
  assert.equal((await call('PUT', '/api/content', { body: { store } })).status, 401);
});

test('loja inválida é recusada com 400 sem substituir o conteúdo válido nem o snapshot', async () => {
  const { call, content, blob } = await setup();
  const store = copy(BASE.stores[0]);
  assert.equal((await call('PUT', '/api/content', { body: { store } })).status, 200);
  const snapshot = published(blob)?.lojas;
  const invalid = [
    [{ ...store, id: 'unknown' }, 'A loja indicada não existe.'],
    [{ ...store, coordenadas: { lat: 1000, lng: 0 } }, 'Verifique as coordenadas da loja.'],
    [{ ...store, nome: '' }, 'Verifique nome.'],
    [{ ...store, password: 'do-not-publish' }, 'A loja contém campos não previstos.'],
    [{ ...store, fotos: [{ src: 'https://tracker.example/photo.jpg', alt: 'photo' }] }, 'As fotografias devem usar os recursos públicos locais.']
  ];
  for (const [value, message] of invalid) {
    const response = await call('PUT', '/api/content', { body: { store: value } });
    assert.equal(response.status, 400, message);
    assert.deepEqual(await response.json(), { error: message });
    assert.deepEqual((await content())[0], store);
  }
  assert.deepEqual(published(blob)?.lojas, snapshot);
});

test('todas as lojas aceitam o campo moradaPendente enviado pelo painel', async () => {
  const { call, blob } = await setup();
  for (const original of BASE.stores) {
    const store = copy(original);
    store.moradaPendente = store.moradaPendente ?? '';
    store.nome += ' · teste local';
    assert.equal((await call('PUT', '/api/content', { body: { store } })).status, 200, store.id);
    const saved = published(blob)?.lojas.find(item => item.id === store.id);
    assert.equal(saved.nome, store.nome);
    assert.equal(saved.moradaPendente, store.moradaPendente);
  }
});

test('importação inválida não apaga o trabalho anterior; importação vazia repõe tudo', async () => {
  const { call, content, blob } = await setup();
  const store = copy(BASE.stores[0]);
  assert.equal((await call('PUT', '/api/content', { body: { store } })).status, 200);
  const invalid = { stores: [{ ...store, morada: 'Substituição pendente' }, { ...copy(BASE.stores[1]), nome: '' }], flyer: null };
  assert.equal((await call('POST', '/api/content/import', { body: invalid })).status, 400);
  assert.deepEqual(await content(), [store]);
  const repeated = await call('POST', '/api/content/import', { body: { stores: [store, store], flyer: null } });
  assert.deepEqual(await repeated.json(), { error: 'A lista contém lojas repetidas.' });
  const reset = await call('POST', '/api/content/import', { body: { stores: [], flyer: null } });
  assert.equal(reset.status, 200);
  const body = await reset.json();
  assert.deepEqual(body.content.stores, []);
  assert.equal(body.flyer, null);
  assert.deepEqual(await content(), []);
  assert.deepEqual(published(blob)?.lojas, BASE.stores);
});

test('importação substitui todas as alterações pelas lojas importadas', async () => {
  const { call, content, blob } = await setup();
  await call('PUT', '/api/content', { body: { store: { ...copy(BASE.stores[0]), nome: 'Antiga' } } });
  const imported = { ...copy(BASE.stores[1]), nome: 'Importada' };
  assert.equal((await call('POST', '/api/content/import', { body: { stores: [imported], flyer: null } })).status, 200);
  assert.deepEqual((await content()).map(store => store.nome), ['Importada']);
  assert.equal(published(blob)?.lojas[0].nome, BASE.stores[0].nome);
  assert.equal(published(blob)?.lojas[1].nome, 'Importada');
});

test('importação com folheto sem PDF enviado (formato antigo, pdfBase64) é recusada sem alterar nada', async () => {
  const { call, content } = await setup();
  const flyer = { titulo: 'Folheto de teste', inicio: '2026-10-13', fim: '2026-10-20', nomeFicheiro: 'folheto.pdf', paginas: 1 };
  const response = await call('POST', '/api/content/import', { body: { stores: [copy(BASE.stores[0])], flyer, pdfBase64: 'JVBERi0=' } });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'O PDF enviado já não está disponível. Envie-o novamente.' });
  assert.deepEqual(await content(), []);
});

test('horários depois da meia-noite e exceções de feriados sobrevivem à publicação', async () => {
  const { call, blob } = await setup();
  const store = copy(BASE.stores[0]);
  store.horario.semana['5'] = [['22:00', '02:00']];
  store.horario.excecoes = { '2026-12-25': [], '2026-12-31': [['20:00', '01:00']], '2027-01-01': null };
  store.horario.feriadosConfirmados = true;
  assert.equal((await call('PUT', '/api/content', { body: { store } })).status, 200);
  assert.deepEqual(published(blob)?.lojas[0].horario, store.horario);

  const overlap = copy(store);
  overlap.horario.semana['5'] = [['22:00', '02:00'], ['01:00', '03:00']];
  assert.throws(() => validateStore(overlap, BASE.storesById, BASE.serviceIds), new ContentError('Os períodos do horário não podem sobrepor-se.'));
  const badDate = copy(store);
  badDate.horario.excecoes = { '2026-02-31': [] };
  assert.throws(() => validateStore(badDate, BASE.storesById, BASE.serviceIds), new ContentError('Use datas ISO válidas nas exceções ao horário.'));
});

// ---------------------------------------------------------------------------------------------
// Casos do plano (Tarefa 5)
// ---------------------------------------------------------------------------------------------

test('GET /data/lojas.json não consulta a base', async () => {
  const deps = depsWithoutDb();
  for (const path of ['/data/lojas.json', '/data/folheto.json', '/data/config.json', '/data/legal.json', '/data/folheto-publicado.pdf']) {
    const response = await handle(req('GET', path), deps);
    assert.ok([200, 404].includes(response.status), `${path} → ${response.status}`);
  }
  assert.equal((await handle(req('GET', '/data/lojas.json'), deps)).status, 200);
});

test('sem snapshot, /data/lojas.json e /data/folheto.json devolvem a base de conteudo/base', async () => {
  const deps = depsWithoutDb();
  assert.deepEqual(await (await handle(req('GET', '/data/lojas.json'), deps)).json(), baseFile('lojas'));
  assert.deepEqual(await (await handle(req('GET', '/data/folheto.json'), deps)).json(), baseFile('folheto'));
});

test('com snapshot, as leituras públicas devolvem o que está no Blob', async () => {
  const deps = depsWithoutDb();
  const snapshot = { lojas: [{ id: 'x', nome: 'Do snapshot' }], folheto: { titulo: 'Folheto do snapshot' }, pdf: { url: null } };
  await deps.blob.privado.put(SNAPSHOT, JSON.stringify(snapshot), { contentType: 'application/json' });
  assert.deepEqual(await (await handle(req('GET', '/data/lojas.json'), deps)).json(), [{ id: 'x', nome: 'Do snapshot' }]);
  assert.deepEqual(await (await handle(req('GET', '/data/folheto.json'), deps)).json(), { titulo: 'Folheto do snapshot' });
});

test('guardar uma loja regrava o snapshot com a alteração', async () => {
  const { call, blob } = await setup();
  const store = { ...copy(BASE.stores[2]), telefone: '+351 253 000 000' };
  const response = await call('PUT', '/api/content', { body: { store } });
  assert.equal(response.status, 200);
  const snapshot = published(blob)?.lojas;
  assert.equal(snapshot.length, BASE.stores.length);
  assert.equal(snapshot[2].telefone, '+351 253 000 000');
  assert.deepEqual(snapshot[0], BASE.stores[0]);
  assert.deepEqual([...blob.privado.files.keys()], [SNAPSHOT], 'um só ficheiro com tudo o que o site lê');
  const { options } = blob.privado.files.get(SNAPSHOT);
  assert.equal(options.allowOverwrite, true);
  assert.equal(options.cacheControlMaxAge, 60);
  assert.equal(options.contentType, 'application/json; charset=utf-8');
  assert.deepEqual(published(blob)?.folheto, BASE.flyer);
  // O SDK só lê sem cache nos stores privados: um snapshot no público seria servido antigo até 60 s (preview do PR #6).
  assert.deepEqual([...blob.publico.files.keys()], [], 'o snapshot fica no store privado, lido sempre sem cache');
  assert.equal(blob.privado.access, 'private');
  // O site lê o mesmo conteúdo que ficou no Blob.
  assert.deepEqual(await (await call('GET', '/data/lojas.json', { auth: false })).json(), snapshot);
});

test('o snapshot mantém a ordem dos campos da base (o jsonb reordena-os)', async () => {
  const { call, blob, content } = await setup();
  const store = { ...copy(BASE.stores[0]), nome: 'Ordem' };
  await call('PUT', '/api/content', { body: { store } });
  assert.deepEqual(Object.keys(published(blob)?.lojas[0]), Object.keys(BASE.stores[0]));
  assert.deepEqual(Object.keys(published(blob)?.lojas[0].horario), Object.keys(BASE.stores[0].horario));
  assert.deepEqual(Object.keys((await content())[0]), Object.keys(BASE.stores[0]));
});

test('/data/lojas.json tem Cache-Control public, s-maxage=60, stale-while-revalidate=300', async () => {
  const deps = depsWithoutDb();
  for (const path of ['/data/lojas.json', '/data/folheto.json']) {
    const response = await handle(req('GET', path), deps);
    assert.equal(response.headers.get('cache-control'), PUBLIC_CACHE, path);
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8', path);
  }
  for (const path of ['/data/config.json', '/data/legal.json']) {
    assert.equal((await handle(req('GET', path), deps)).headers.get('cache-control'), 'public, s-maxage=300', path);
  }
});

test('as respostas públicas com cache levam a etiqueta da CDN do ambiente', async () => {
  const deps = depsWithoutDb();
  await handle(req('GET', '/data/lojas.json'), deps);
  await handle(req('GET', '/data/folheto.json'), deps);
  assert.deepEqual(deps.cdn.tags, ['mh-conteudo-production', 'mh-conteudo-production']);
});

test('HEAD /data/lojas.json devolve os mesmos cabeçalhos sem corpo', async () => {
  const response = await handle(req('HEAD', '/data/lojas.json'), depsWithoutDb());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), PUBLIC_CACHE);
  assert.equal(await response.text(), '');
});

test('/data/config.json devolve contentMode "server"', async () => {
  const response = await handle(req('GET', '/data/config.json'), depsWithoutDb());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...baseFile('config'), contentMode: 'server' });
});

test('/data/legal.json sobrepõe o operador com MH_OPERATOR_* e MH_PRIVACY_EMAIL', async () => {
  const plain = await (await handle(req('GET', '/data/legal.json'), depsWithoutDb())).json();
  assert.deepEqual(plain.operator, baseFile('legal').operator, 'sem variáveis, o operador da base fica igual');
  const config = loadConfig({ ...prodEnv, MH_OPERATOR_NAME: 'Empresa Teste, Lda.', MH_OPERATOR_ADDRESS: 'Rua de Teste 1, Braga', MH_PRIVACY_EMAIL: 'privacidade@example.test' });
  const legal = await (await handle(req('GET', '/data/legal.json'), depsWithoutDb({ config }))).json();
  assert.equal(legal.operator.legalName, 'Empresa Teste, Lda.');
  assert.equal(legal.operator.registeredAddress, 'Rua de Teste 1, Braga');
  assert.equal(legal.operator.privacyEmail, 'privacidade@example.test');
  const base = baseFile('legal').operator;
  assert.deepEqual({ ...legal.operator, legalName: base.legalName, registeredAddress: base.registeredAddress, privacyEmail: base.privacyEmail }, base);
});

test('/data/legal.json não mostra o estado interno da revisão legal', async () => {
  const text = await (await handle(req('GET', '/data/legal.json'), depsWithoutDb())).text();
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['informationVersion', 'operator', 'version']);
  assert.doesNotMatch(text, /pendingFields|contractReviewed|productionDecisions|assetRightsConfirmed|Equiregis/);
});

test('fotografia com URL externo é recusada com a mensagem atual', () => {
  const store = copy(BASE.stores[0]);
  // O caminho server.py é um payload de ataque histórico, não um ficheiro lido por este teste.
  for (const src of ['https://tracker.example/photo.jpg', 'assets/../server.py', 'assets\\x.jpg', 'assets/x.jpg?track=1', 'assets/x.jpg#a', 'img/x.jpg']) {
    store.fotos = [{ src, alt: 'photo' }];
    assert.throws(() => validateStore(store, BASE.storesById, BASE.serviceIds), new ContentError('As fotografias devem usar os recursos públicos locais.'), src);
  }
  store.fotos = [{ src: 'assets/x.jpg', alt: 'x', srcset: 'assets/x-640.jpg 640w, https://evil.example/x.jpg 1280w' }];
  assert.throws(() => validateStore(store, BASE.storesById, BASE.serviceIds), new ContentError('As variantes da fotografia devem usar recursos locais.'));
});

test('horários sobrepostos (incluindo depois da meia-noite) são recusados', () => {
  const overlap = new ContentError('Os períodos do horário não podem sobrepor-se.');
  assert.throws(() => validateSlots([['08:00', '12:00'], ['11:00', '14:00']]), overlap);
  assert.throws(() => validateSlots([['22:00', '02:00'], ['01:00', '03:00']]), overlap);
  assert.throws(() => validateSlots([['01:00', '03:00'], ['22:00', '02:00']]), overlap);
  assert.throws(() => validateSlots([['10:00', '10:00']]), new ContentError('A abertura e o fecho devem ter horas diferentes.'));
  for (const bad of [[['8:00', '12:00']], [['24:00', '01:00']], [['08:00']], 'x', [[8, 12]], Array.from({ length: 25 }, () => ['08:00', '09:00'])]) {
    assert.throws(() => validateSlots(bad), new ContentError('Verifique os períodos do horário.'), JSON.stringify(bad));
  }
  validateSlots(null);
  validateSlots([]);
  validateSlots([['08:00', '12:00'], ['12:00', '14:00']]);
  validateSlots([['22:00', '02:00'], ['02:00', '06:00']]);
});

test('PUT /api/content sem sessão → 401', async () => {
  const { call } = await setup();
  for (const [method, path, body] of [['PUT', '/api/content', { store: BASE.stores[0] }], ['DELETE', '/api/content', { all: true }], ['POST', '/api/content/import', { stores: [] }], ['GET', '/api/content'], ['GET', '/api/flyer']]) {
    const response = await call(method, path, { body, auth: false });
    assert.equal(response.status, 401, `${method} ${path}`);
    assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
  }
  assert.equal((await call('PUT', '/api/content', { body: { store: BASE.stores[0] }, cookie: 'mh_panel_session=forjado' })).status, 401);
});

// ---------------------------------------------------------------------------------------------
// Casos extra: contrato, repor, falhas e cache
// ---------------------------------------------------------------------------------------------

test('GET /api/content devolve o contrato atual: mode, version, stores e updatedAt', async () => {
  const { call } = await setup();
  const empty = await call('GET', '/api/content');
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await empty.json(), { mode: 'server', version: 1, stores: [], updatedAt: null });
  const saved = await (await call('PUT', '/api/content', { body: { store: copy(BASE.stores[1]) } })).json();
  assert.equal(saved.mode, 'server');
  assert.equal(saved.version, 1);
  assert.deepEqual(saved.stores, [BASE.stores[1]]);
  assert.equal(saved.updatedAt, '2026-12-07T10:00:00.000Z');
});

test('GET /api/flyer com sessão devolve { flyer: null } enquanto não há folheto publicado', async () => {
  const { call } = await setup();
  const response = await call('GET', '/api/flyer');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { flyer: null });
});

test('guardar várias lojas de uma vez substitui todas as alterações', async () => {
  const { call, content } = await setup();
  await call('PUT', '/api/content', { body: { store: { ...copy(BASE.stores[0]), nome: 'Primeira' } } });
  const stores = [{ ...copy(BASE.stores[3]), nome: 'Terceira' }, { ...copy(BASE.stores[1]), nome: 'Segunda' }];
  assert.equal((await call('PUT', '/api/content', { body: { stores } })).status, 200);
  // Ordenadas pelo id, como no Python (ORDER BY id).
  assert.deepEqual((await content()).map(store => store.id), [BASE.stores[1].id, BASE.stores[3].id].sort());
  assert.equal((await call('PUT', '/api/content', { body: { stores: 'x' } })).status, 400);
  assert.equal((await call('PUT', '/api/content', { body: {} })).status, 400);
});

test('repor uma loja e repor todas regravam o snapshot', async () => {
  const { call, content, blob } = await setup();
  await call('PUT', '/api/content', { body: { store: { ...copy(BASE.stores[0]), nome: 'Alterada 0' } } });
  await call('PUT', '/api/content', { body: { store: { ...copy(BASE.stores[1]), nome: 'Alterada 1' } } });
  assert.equal((await call('DELETE', '/api/content', { body: { id: BASE.stores[0].id } })).status, 200);
  assert.deepEqual((await content()).map(store => store.nome), ['Alterada 1']);
  assert.equal(published(blob)?.lojas[0].nome, BASE.stores[0].nome);
  assert.equal(published(blob)?.lojas[1].nome, 'Alterada 1');
  assert.equal((await call('DELETE', '/api/content', { body: { all: true } })).status, 200);
  assert.deepEqual(await content(), []);
  assert.deepEqual(published(blob)?.lojas, BASE.stores);
  for (const body of [{}, { id: 'nao-existe' }, { all: 'true' }, { id: 7 }]) {
    const response = await call('DELETE', '/api/content', { body });
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(await response.json(), { error: 'Indique a loja a repor.' });
  }
});

test('falha ao escrever no Blob: 503, a base fica gravada e a gravação seguinte publica', async () => {
  const { call, content, blob } = await setup();
  const store = { ...copy(BASE.stores[0]), nome: 'Guardada sem publicar' };
  blob.privado.failNext = 'put';
  const failed = await call('PUT', '/api/content', { body: { store } });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: PUBLISH_ERROR });
  assert.equal((await content())[0].nome, 'Guardada sem publicar');
  assert.equal(published(blob)?.lojas, undefined);
  const other = { ...copy(BASE.stores[1]), nome: 'Outra' };
  assert.equal((await call('PUT', '/api/content', { body: { store: other } })).status, 200);
  const snapshot = published(blob)?.lojas;
  assert.equal(snapshot[0].nome, 'Guardada sem publicar');
  assert.equal(snapshot[1].nome, 'Outra');
});

test('publicar é uma só escrita no Blob: se falhar, o site continua a ver a publicação anterior inteira', async () => {
  const { call, blob } = await setup();
  await call('PUT', '/api/content', { body: { store: { ...copy(BASE.stores[0]), nome: 'Primeira' } } });
  const before = published(blob);
  const puts = blob.privado.calls.filter(operation => operation === 'put').length;
  assert.equal(puts, 1, 'uma publicação = um put');
  blob.privado.failNext = 'put';
  const failed = await call('PUT', '/api/content', { body: { store: { ...copy(BASE.stores[1]), nome: 'Segunda' } } });
  assert.equal(failed.status, 503);
  assert.deepEqual(published(blob), before, 'lojas, folheto e PDF ficam todos da publicação anterior');
  assert.equal((await (await call('GET', '/data/lojas.json', { auth: false })).json())[1].nome, BASE.stores[1].nome);
});

test('publicar apaga a cache da CDN pela etiqueta do ambiente; uma falha na purga não falha a gravação', async (t) => {
  const { call, cdn } = await setup();
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  await call('PUT', '/api/content', { body: { store: copy(BASE.stores[0]) } });
  assert.deepEqual(cdn.purged, ['mh-conteudo-production']);
  cdn.failNext = true;
  assert.equal((await call('PUT', '/api/content', { body: { store: copy(BASE.stores[0]) } })).status, 200);
  assert.deepEqual(logged, ['[mh] purga da cache da CDN falhou']);
});

test('preview usa uma etiqueta de cache própria', async () => {
  const { previewEnv } = await import('./helpers/request.mjs');
  const { call, cdn } = await setup({ env: previewEnv });
  const store = copy(BASE.stores[0]);
  const response = await call('PUT', '/api/content', { body: { store }, origin: 'https://mh-git-x.vercel.app' });
  assert.equal(response.status, 200);
  assert.deepEqual(cdn.purged, ['mh-conteudo-preview']);
});

test('erro da base de dados ao gravar → 503 com a mensagem atual e sem publicar', async () => {
  const { deps, call, blob } = await setup();
  const realTransaction = deps.db.transaction;
  deps.db.transaction = async () => { throw new Error('ligação perdida'); };
  const response = await call('PUT', '/api/content', { body: { store: copy(BASE.stores[0]) } });
  deps.db.transaction = realTransaction;
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Não foi possível guardar o conteúdo. Os dados anteriores foram conservados.' });
  assert.equal(published(blob)?.lojas, undefined);
});

test('Blob indisponível na leitura pública → 503 sem cache', async (t) => {
  t.mock.method(console, 'error', () => {});
  const deps = depsWithoutDb();
  deps.blob.privado.failNext = 'get';
  const response = await handle(req('GET', '/data/lojas.json'), deps);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'Conteúdo temporariamente indisponível. Tente novamente dentro de momentos.' });
});

test('/data/folheto-publicado.pdf: 404 sem folheto; 302 para o Blob quando há folheto publicado', async () => {
  const { call, db, deps } = await setup();
  const missing = await call('GET', '/data/folheto-publicado.pdf', { auth: false });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  // A Tarefa 6 é que grava o folheto; aqui insere-se a linha à mão para provar a leitura pública.
  const url = 'https://teste.public.blob.vercel-storage.com/folhetos/abc.pdf';
  const metadata = { titulo: 'Folheto de teste', inicio: '2026-12-01', fim: '2026-12-14', nomeFicheiro: 'folheto.pdf', paginas: 2, tamanho: 1234, caminho: 'data/folheto-publicado.pdf', exemplo: false, updatedAt: '2026-12-07T10:00:00.000Z' };
  await db.query('INSERT INTO flyer (id, metadata, blob_url, blob_pathname) VALUES (1, $1::jsonb, $2, $3)', [JSON.stringify(metadata), url, 'folhetos/abc.pdf']);
  await call('PUT', '/api/content', { body: { store: copy(BASE.stores[0]) } });
  const pdf = await handle(req('GET', '/data/folheto-publicado.pdf'), { ...deps, db: depsWithoutDb().db });
  assert.equal(pdf.status, 302);
  assert.equal(pdf.headers.get('location'), url);
  assert.equal(pdf.headers.get('cache-control'), 'no-store');
  const flyer = await (await call('GET', '/data/folheto.json', { auth: false })).json();
  assert.deepEqual(flyer, { ...BASE.flyer, ...metadata });
  assert.deepEqual(await (await call('GET', '/api/flyer')).json(), { flyer: metadata });
});

test('o corpo das alterações de lojas está limitado a 256 KB', async () => {
  const { call } = await setup();
  const store = { ...copy(BASE.stores[0]), descricao: 'x'.repeat(300 * 1024) };
  assert.equal((await call('PUT', '/api/content', { body: { store } })).status, 413);
});

// ---------------------------------------------------------------------------------------------
// validateStore: as mesmas mensagens do Python
// ---------------------------------------------------------------------------------------------

test('validateStore recusa cada campo inválido com a mensagem do Python', () => {
  const base = BASE.stores[0];
  const cases = [
    [null, 'A loja indicada não existe.'],
    [[], 'A loja indicada não existe.'],
    [{ ...base, id: 7 }, 'A loja indicada não existe.'],
    [{ ...base, morada: 'x'.repeat(241) }, 'Verifique morada.'],
    [{ ...base, descricao: undefined }, 'Verifique descricao.'],
    [{ ...base, telefone: 'linha\u0001' }, 'Verifique telefone.'],
    [{ ...base, email: '\ud800' }, 'Verifique email.'],
    [{ ...base, nome: '   ' }, 'Verifique nome.'],
    [{ ...base, coordenadas: { lat: 1, lng: 2, alt: 3 } }, 'Verifique as coordenadas da loja.'],
    [{ ...base, coordenadas: { lat: '41', lng: 2 } }, 'Verifique as coordenadas da loja.'],
    [{ ...base, coordenadas: { lat: 41, lng: 181 } }, 'Verifique as coordenadas da loja.'],
    [{ ...base, servicos: ['nao-existe'] }, 'Verifique os serviços da loja.'],
    [{ ...base, servicos: 'talho' }, 'Verifique os serviços da loja.'],
    [{ ...base, fotos: {} }, 'Verifique as fotografias da loja.'],
    [{ ...base, fotos: ['assets/x.jpg'] }, 'Verifique as fotografias da loja.'],
    [{ ...base, fotos: [{ src: '', alt: '' }] }, 'Verifique o caminho da fotografia.'],
    [{ ...base, fotos: [{ src: 'assets/x.jpg' }] }, 'Verifique a descrição da fotografia.'],
    [{ ...base, fotos: [{ src: 'assets/x.jpg', alt: '', onclick: 'x' }] }, 'A fotografia contém campos não previstos.'],
    [{ ...base, fotos: [{ src: 'assets/x.jpg', alt: '', legenda: 3 }] }, 'Verifique os dados da fotografia.'],
    [{ ...base, fotos: [{ src: 'assets/x.jpg', alt: '', width: 0 }] }, 'Verifique as dimensões da fotografia.'],
    [{ ...base, fotos: [{ src: 'assets/x.jpg', alt: '', height: 1.5 }] }, 'Verifique as dimensões da fotografia.'],
    [{ ...base, horario: { ...base.horario, fuso: 'Europe/Madrid' } }, 'Verifique os dados do horário.'],
    [{ ...base, horario: { ...base.horario, extra: 1 } }, 'Verifique os dados do horário.'],
    [{ ...base, horario: 'sempre' }, 'Preencha os sete dias do horário.'],
    [{ ...base, horario: { ...base.horario, semana: { 0: [] } } }, 'Preencha os sete dias do horário.'],
    [{ ...base, horario: { ...base.horario, excecoes: [] } }, 'Verifique as exceções ao horário.'],
    [{ ...base, horario: { ...base.horario, excecoes: null } }, 'Verifique as exceções ao horário.'],
    [{ ...base, horario: { ...base.horario, excecoes: { '2026-1-01': [] } } }, 'Use datas ISO válidas nas exceções ao horário.'],
    [{ ...base, horario: { ...base.horario, excecoes: { '0000-01-01': [] } } }, 'Use datas ISO válidas nas exceções ao horário.'],
    [{ ...base, horario: { ...base.horario, feriadosConfirmados: 'sim' } }, 'Verifique a confirmação dos horários de feriado.'],
    [{ ...base, notaDados: 'x'.repeat(2001) }, 'Verifique notaDados.'],
    [{ ...base, confirmada: 'sim' }, 'Verifique a confirmação dos dados da loja.'],
    [{ ...base, verificadoEm: '07/12/2026' }, 'Verifique a data de revisão da loja.'],
    [{ ...base, verificadoEm: 20261207 }, 'Verifique a data de revisão da loja.'],
    [{ ...base, mapsUrl: 'https://maps.example/x' }, 'Use a ligação do mapa da loja.'],
    [{ ...base, mapsPesquisa: 3 }, 'Verifique a ligação do mapa.'],
    [{ ...base, descricao: 'x'.repeat(600), servicosIntro: 'y'.repeat(2000), notaDados: 'z'.repeat(2000), coordenadasFonte: 'w'.repeat(2000), moradaPendente: 'v'.repeat(2000), fotos: Array.from({ length: 40 }, () => ({ src: 'assets/x.jpg', alt: 'a'.repeat(600), legenda: 'l'.repeat(600) })) }, 'Os dados da loja excedem o limite permitido.']
  ];
  for (const [value, message] of cases) {
    assert.throws(() => validateStore(value, BASE.storesById, BASE.serviceIds), new ContentError(message), message);
  }
});

test('validateStore aceita a base, impõe id, slug e fontes da base e preenche o horário em falta', () => {
  for (const store of BASE.stores) assert.deepEqual(validateStore(copy(store), BASE.storesById, BASE.serviceIds), store);
  const base = BASE.stores[0];
  const result = validateStore({ ...copy(base), slug: 'outro', fontes: ['x'], horario: { semana: base.horario.semana } }, BASE.storesById, BASE.serviceIds);
  assert.equal(result.slug, base.slug);
  assert.deepEqual(result.fontes, base.fontes ?? []);
  assert.deepEqual(result.horario, base.horario);
  const dated = validateStore({ ...copy(base), verificadoEm: '2026-12-07', confirmada: true }, BASE.storesById, BASE.serviceIds);
  assert.equal(dated.verificadoEm, '2026-12-07');
});

test('validateStores recusa listas inválidas, maiores do que a base ou com lojas repetidas', () => {
  assert.throws(() => validateStores('x', BASE.storesById, BASE.serviceIds), new ContentError('Verifique a lista de lojas.'));
  assert.throws(() => validateStores([...BASE.stores, BASE.stores[0]], BASE.storesById, BASE.serviceIds), new ContentError('Verifique a lista de lojas.'));
  assert.throws(() => validateStores([BASE.stores[0], BASE.stores[0]], BASE.storesById, BASE.serviceIds), new ContentError('A lista contém lojas repetidas.'));
  assert.deepEqual(validateStores([], BASE.storesById, BASE.serviceIds), []);
});
