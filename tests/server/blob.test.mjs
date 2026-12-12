// server/blob.js: cada store usa sempre o seu token e o seu tipo de acesso (o privado nunca fica público).
import assert from 'node:assert/strict';
import test from 'node:test';
import { getPayloadFromClientToken } from '@vercel/blob/client';
import { createBlobStores } from '../../server/blob.js';
import { loadConfig } from '../../server/config.js';
import { BLOB_TOKENS, prodEnv } from './helpers/request.mjs';

const PRIVADO = BLOB_TOKENS.MH_BLOB_PRIVADO_READ_WRITE_TOKEN;
const PUBLICO = BLOB_TOKENS.MH_BLOB_PUBLICO_READ_WRITE_TOKEN;

function fakeSdk() {
  const calls = [];
  const pages = [
    { blobs: [{ pathname: 'cv/a.pdf', url: 'u/a', size: 1, uploadedAt: new Date(0) }], hasMore: true, cursor: 'c1' },
    { blobs: [{ pathname: 'cv/b.pdf', url: 'u/b', size: 2, uploadedAt: new Date(0) }], hasMore: false }
  ];
  return {
    calls,
    sdk: {
      async put(pathname, body, options) { calls.push(['put', pathname, options]); return { url: `https://x/${pathname}`, pathname }; },
      async get(pathname, options) {
        calls.push(['get', pathname, options]);
        if (pathname === 'falta.json') return null;
        return { statusCode: 200, stream: new Response('{}').body, headers: new Headers(), blob: { contentType: 'application/json', size: 2, url: `https://x/${pathname}` } };
      },
      async del(target, options) { calls.push(['del', target, options]); },
      async copy(from, to, options) { calls.push(['copy', from, to, options]); return { url: `https://x/${to}`, pathname: to, downloadUrl: 'ignorado' }; },
      async list(options) { calls.push(['list', options]); return pages[options.cursor ? 1 : 0]; }
    }
  };
}

const config = loadConfig(prodEnv);

test('o store privado usa sempre access private e o token privado', async () => {
  const { sdk, calls } = fakeSdk();
  const { privado } = createBlobStores(config, sdk);
  await privado.put('cv/x.pdf', Buffer.from('x'), { contentType: 'application/pdf', access: 'public', token: PUBLICO });
  await privado.get('cv/x.pdf');
  await privado.del('cv/x.pdf');
  const [put, get, del] = calls;
  assert.equal(put[2].access, 'private');
  assert.equal(put[2].token, PRIVADO);
  assert.equal(put[2].addRandomSuffix, false);
  assert.equal(put[2].allowOverwrite, false);
  assert.equal(get[2].access, 'private');
  assert.equal(get[2].token, PRIVADO);
  assert.equal(get[2].useCache, false);
  assert.equal(del[2].token, PRIVADO);
});

test('o store público usa access public, o token público e passa as opções de cache', async () => {
  const { sdk, calls } = fakeSdk();
  const { publico } = createBlobStores(config, sdk);
  const result = await publico.put('publicado/lojas.json', '[]', { contentType: 'application/json; charset=utf-8', allowOverwrite: true, cacheControlMaxAge: 60 });
  assert.deepEqual(result, { url: 'https://x/publicado/lojas.json', pathname: 'publicado/lojas.json' });
  const options = calls[0][2];
  assert.equal(options.access, 'public');
  assert.equal(options.token, PUBLICO);
  assert.equal(options.addRandomSuffix, false, 'o snapshot fica sempre no mesmo caminho');
  assert.equal(options.allowOverwrite, true);
  assert.equal(options.cacheControlMaxAge, 60);
  assert.equal(options.contentType, 'application/json; charset=utf-8');
});

test('get devolve null quando não existe e { stream, contentType, size, url } quando existe', async () => {
  const { sdk } = fakeSdk();
  const { publico } = createBlobStores(config, sdk);
  assert.equal(await publico.get('falta.json'), null);
  const found = await publico.get('publicado/lojas.json');
  assert.equal(found.contentType, 'application/json');
  assert.equal(found.size, 2);
  assert.equal(await new Response(found.stream).text(), '{}');
});

test('list percorre todas as páginas com o prefixo pedido', async () => {
  const { sdk, calls } = fakeSdk();
  const { privado } = createBlobStores(config, sdk);
  const all = await privado.list('cv/');
  assert.deepEqual(all.map(item => item.pathname), ['cv/a.pdf', 'cv/b.pdf']);
  assert.equal(calls[0][1].prefix, 'cv/');
  assert.equal(calls[0][1].token, PRIVADO);
  assert.equal(calls[1][1].cursor, 'c1');
});

// Fixa o comportamento do SDK que decidiu onde fica o snapshot (server/content/publish.js): com useCache:false,
// o @vercel/blob só pede a origem (?cache=0) nos stores privados. Se uma versão nova mudar isto, este teste avisa.
// O undici é o fetch que o @vercel/blob usa; o MockAgent apanha os pedidos sem rede.
test('@vercel/blob: useCache:false só evita a cache nos stores privados (por isso o snapshot é privado)', async (t) => {
  const { MockAgent, getGlobalDispatcher, setGlobalDispatcher } = await import('undici');
  const { get } = await import('@vercel/blob');
  const previous = getGlobalDispatcher();
  const agent = new MockAgent();
  agent.disableNetConnect();
  setGlobalDispatcher(agent);
  t.after(() => setGlobalDispatcher(previous));
  const seen = new Set();
  for (const access of ['private', 'public']) {
    agent.get(`https://loja123.${access}.blob.vercel-storage.com`)
      .intercept({ path: path => { seen.add(`${access} ${path}`); return true; } })
      .reply(200, '{}', { headers: { 'content-type': 'application/json' } });
    await get('publicado/lojas.json', { access, token: 'vercel_blob_rw_loja123_x', useCache: false });
  }
  assert.deepEqual([...seen], ['private /publicado/lojas.json?cache=0', 'public /publicado/lojas.json']);
});

test('copy usa o token e o acesso do store, sem sufixo aleatório e sem sobrescrever', async () => {
  const { sdk, calls } = fakeSdk();
  const { publico } = createBlobStores(config, sdk);
  const result = await publico.copy('folhetos/pendentes/a.pdf', 'folhetos/1-b.pdf', { contentType: 'application/pdf' });
  assert.deepEqual(result, { url: 'https://x/folhetos/1-b.pdf', pathname: 'folhetos/1-b.pdf' });
  assert.deepEqual(calls[0], ['copy', 'folhetos/pendentes/a.pdf', 'folhetos/1-b.pdf',
    { access: 'public', token: PUBLICO, contentType: 'application/pdf', addRandomSuffix: false, allowOverwrite: false }]);
});

test('token de envio direto: só no store público, para um caminho, com tipo, tamanho e validade fixados', async () => {
  const { sdk } = fakeSdk();
  const stores = createBlobStores(config, sdk);
  assert.equal(stores.privado.clientToken, undefined, 'o store dos CV nunca recebe envios diretos do browser');
  const validUntil = Date.now() + 60_000;
  const token = await stores.publico.clientToken('folhetos/pendentes/0123456789abcdef0123456789abcdef.pdf',
    { allowedContentTypes: ['application/pdf'], maximumSizeInBytes: 30 * 1024 * 1024, validUntil });
  // Token real do SDK (assinado com o token do store público), não um falso.
  assert.match(token, /^vercel_blob_client_publicoteste_/);
  assert.ok(!token.includes(PUBLICO), 'o token de leitura e escrita nunca sai para o browser');
  const payload = getPayloadFromClientToken(token);
  assert.equal(payload.pathname, 'folhetos/pendentes/0123456789abcdef0123456789abcdef.pdf');
  assert.deepEqual(payload.allowedContentTypes, ['application/pdf']);
  assert.equal(payload.maximumSizeInBytes, 30 * 1024 * 1024);
  assert.equal(payload.validUntil, validUntil);
  assert.equal(payload.addRandomSuffix, false);
  assert.equal(payload.allowOverwrite, false);
});

test('del permite abortar uma eliminação lenta sem trocar o token do store', async () => {
  const { sdk } = fakeSdk();
  sdk.del = async (_target, options) => {
    assert.equal(options.token, PRIVADO);
    options.abortSignal?.throwIfAborted();
  };
  const { privado } = createBlobStores(config, sdk);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(privado.del('cv/x.pdf', { abortSignal: controller.signal }), { name: 'AbortError' });
});
