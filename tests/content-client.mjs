import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const storage = new Map();
let localWrites = 0;
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem(key, value) { localWrites++; storage.set(key, value); }, removeItem: key => storage.delete(key) };
const localContent = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync('public/js/content-store.js')).toString('base64')}`);
const stores = JSON.parse(fs.readFileSync('conteudo/base/lojas.json'));
const localPDF = { titulo: 'PDF local', inicio: '2026-10-01', fim: '2026-10-31', paginas: 2, nomeFicheiro: 'local.pdf', blob: new Blob(['%PDF-1.7\nretained']) };
let localFlyerWrites = 0;
const localFlyer = { readFlyer: async () => localPDF, saveFlyer: async () => { localFlyerWrites++; }, resetFlyer: async () => { localFlyerWrites++; } };
const calls = [];
let authenticated = true, sharedStores = [], sharedPDF = null, sharedVersion = 0;
const blobUploads = new Map();
const tokens = [];
// put() falso do @vercel/blob/client: só aceita o token emitido para aquele caminho.
const putBlob = async (pathname, blob, options) => {
  assert.equal(options.token, `token:${pathname}`);
  assert.equal(options.access, 'public');
  assert.equal(options.contentType, 'application/pdf');
  blobUploads.set(pathname, await blob.text());
  return { pathname };
};
const response = (value, status = 200) => ({ ok: status < 400, status, json: async () => value });
const context = vm.createContext({
  localContent, localFlyer, Blob, Uint8Array, AbortController, crypto, setTimeout, clearTimeout,
  async fetch(path, options = {}) {
    if (options.signal?.aborted) throw new DOMException('cancelled', 'AbortError');
    calls.push({ path, options });
    if (path.startsWith('/api/') && !authenticated) return response({ error: 'Sessão terminada.' }, 401);
    const body = options.body ? JSON.parse(options.body) : null;
    if (path === '/api/flyer/upload-token') {
      assert.equal(body.type, 'blob.generate-client-token');
      tokens.push(body.payload.pathname);
      return response({ type: body.type, clientToken: `token:${body.payload.pathname}` });
    }
    if (path === '/api/content/import') { sharedStores = body.stores; sharedPDF = body.flyer; sharedVersion++; return response({ ok: true }); }
    if (path === '/api/content') {
      if (options.method === 'PUT') { sharedStores = [...sharedStores.filter(store => store.id !== body.store.id), body.store]; sharedVersion++; }
      if (options.method === 'DELETE') { sharedStores = sharedStores.filter(store => store.id !== body.id); sharedVersion++; }
      return response({ mode: 'server', version: 1, stores: sharedStores, updatedAt: sharedVersion ? `2026-12-09T10:00:0${sharedVersion}.000Z` : null });
    }
    if (path.startsWith('/data/lojas.json?v=')) return response(stores.map(store => ({ ...store, ...sharedStores.find(override => override.id === store.id) })));
    if (path === '/api/flyer') {
      if (options.method === 'PUT') sharedPDF = { ...body.flyer, caminho: 'data/folheto-publicado.pdf' };
      if (options.method === 'DELETE') sharedPDF = null;
      return response({ flyer: sharedPDF });
    }
    if (path === '/api/flyer?id=2') return response({ flyer: { titulo: 'Segundo', inicio: '2026-12-25', fim: '2026-12-31', nomeFicheiro: 'segundo.pdf', tamanho: 31457280 } });
    if (path === '/api/flyer/pdf?id=1') return { ok: true, blob: async () => localPDF.blob };
    throw new Error(`Unexpected request: ${path}`);
  }
});
vm.runInContext(fs.readFileSync('privado/js/content-client.js', 'utf8').replace(/^import .*\n/gm, '').replace(/export /g, ''), context);
// O painel resume os dois espaços de folheto: em vigor, senão o próximo agendado, senão o último a terminar.
const period = (titulo, inicio, fim) => ({ titulo, inicio, fim });
for (const [entries, expected] of [
  [[null, null], undefined],
  [[period('a', '2026-12-10', '2026-12-24'), period('b', '2026-12-25', '2026-12-31')], 'a'],
  [[period('a', '2026-12-01', '2026-12-15'), period('b', '2026-12-16', '2026-12-31')], 'b'],
  [[period('a', '2026-12-01', '2026-12-15'), period('b', '2026-12-20', '2026-12-31')], 'b'],
  [[period('a', '2027-01-05', '2027-01-10'), period('b', '2026-12-20', '2026-12-31')], 'b'],
  [[period('a', '2026-11-01', '2026-11-10'), period('b', '2026-12-01', '2026-12-15')], 'b'],
  [[period('a', '2026-12-01', '2026-12-15'), null], 'a']
]) assert.equal(context.currentFlyer(entries, '2026-12-16')?.titulo, expected);
const local = context.createContentClient('local', stores);
await local.loadStores();
await local.saveStore({ ...stores[0], nome: 'Loja local' });
assert.equal(calls.length, 0, 'The demo never calls server content APIs.');
assert.equal((await local.loadStores())[0].nome, 'Loja local');
const originalLocalBytes = storage.get(localContent.CONTENT_KEY), writesBeforeServer = localWrites;

const shared = context.createContentClient('server', stores, { putBlob });
await shared.loadStores();
assert.equal(shared.summary().editedStores, 0);
assert.equal(calls.at(-1).path, '/data/lojas.json?v=base', 'Sem gravações, o painel lê o snapshot com v=base.');
await shared.saveStore({ ...stores[1], nome: 'Loja partilhada' });
assert.equal((await shared.loadStores())[1].nome, 'Loja partilhada');
assert.equal(calls.at(-1).path, `/data/lojas.json?v=${encodeURIComponent('2026-12-09T10:00:01.000Z')}`, 'Depois de guardar, o painel lê um URL novo para a CDN (data da última gravação).');
assert.equal(shared.summary().editedStores, 1);
assert.equal(localWrites, writesBeforeServer);
const beforePrepare = calls.length;
const migration = await shared.prepareLocalImport();
assert.equal(calls.length, beforePrepare, 'Preparing an import has no server mutations.');
assert.equal(migration.stores[0].nome, 'Loja local');
assert.equal(migration.flyer.titulo, 'PDF local');
await shared.importLocal(migration);
const imported = calls.at(-1);
assert.equal(imported.path, '/api/content/import');
assert.equal(imported.options.method, 'POST');
const payload = JSON.parse(imported.options.body);
assert.equal(payload.pdfBase64, undefined, 'O PDF já não vai em base64 no corpo do pedido.');
assert.equal('reset' in payload, false, 'A importação do navegador nunca pede a reposição de todas as publicações.');
assert.match(payload.pathname, /^folhetos\/pendentes\/[0-9a-f]{32}\.pdf$/);
assert.equal(tokens.at(-1), payload.pathname, 'O token é pedido para o mesmo caminho que vai na importação.');
assert.equal(blobUploads.get(payload.pathname), await localPDF.blob.text(), 'O PDF vai diretamente para o Blob.');
assert.equal(storage.get(localContent.CONTENT_KEY), originalLocalBytes);
assert.equal(localFlyerWrites, 0, 'Import never deletes or overwrites the source browser PDF.');

await shared.saveFlyer(localPDF);
const saved = JSON.parse(calls.at(-1).options.body);
assert.deepEqual(Object.keys(saved), ['flyer', 'pathname']);
assert.notEqual(saved.pathname, payload.pathname, 'Cada envio usa um caminho novo.');
assert.equal(blobUploads.get(saved.pathname), await localPDF.blob.text());
assert.equal((await shared.readFlyer()).blob.size, localPDF.blob.size);
// O painel abre com os metadados do segundo folheto: nunca espera pelo PDF, que pode ter 30 MB.
const beforeInfo = calls.length;
const info = await shared.readFlyerInfo(2);
assert.equal(info.titulo, 'Segundo');
assert.equal(info.blob, undefined);
assert.deepEqual(calls.slice(beforeInfo).map(call => call.path), ['/api/flyer?id=2']);
const startup = fs.readFileSync('privado/js/panel.js', 'utf8').split('adminSession=await requireSession();')[1];
const beforeShell = startup.slice(0, startup.indexOf('shell();'));
assert.match(beforeShell, /readFlyerInfo\(2\)/);
assert.doesNotMatch(beforeShell, /readFlyer\(2\)/);
await shared.removeStore(stores[0].id);
await shared.resetAll();
assert.deepEqual(JSON.parse(calls.at(-1).options.body), { stores: [], flyer: null, reset: true });
authenticated = false;
await assert.rejects(shared.saveStore(stores[0]), error => error.status === 401);
const uploadsBeforeExpiry = blobUploads.size;
await assert.rejects(shared.saveFlyer(localPDF), error => error.status === 401);
assert.equal(blobUploads.size, uploadsBeforeExpiry, 'Sem sessão não há token nem envio para o Blob.');
assert.equal(localWrites, writesBeforeServer, 'Expired server sessions cannot fall back to browser saves.');
assert.equal(localFlyerWrites, 0);
assert.equal(storage.get(localContent.CONTENT_KEY), originalLocalBytes);
for (const call of calls.filter(value => value.path.startsWith('/api/'))) {
  assert.equal(call.options.credentials, 'same-origin'); assert.equal(call.options.cache, 'no-store');
  if (call.options.body) assert.equal(call.options.headers['Content-Type'], 'application/json');
}
storage.set(localContent.CONTENT_KEY, '{unreadable');
await assert.rejects(shared.prepareLocalImport(), /formato/);
console.log('Conteúdo partilhado: demo local, APIs autenticadas, importação explícita preserva origem, PDF enviado diretamente para o Blob, reset atómico e sem fallback após expiração: PASS');
