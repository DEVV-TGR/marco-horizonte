// Tarefa 6: folheto com envio direto do browser para o Blob público e validação no servidor (decisão D7).
// Porta a parte do folheto de tests/test_shared_content.py e acrescenta os casos do plano.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { createSession, passwordRecord } from '../../server/auth.js';
import { loadConfig } from '../../server/config.js';
import { BASE } from '../../server/content/base.js';
import { SNAPSHOT } from '../../server/content/publish.js';
import { getFlyer } from '../../server/content/repository.js';
import { ContentError, inspectPdf, validateFlyerMetadata } from '../../server/content/validate.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob, createFakeCdn } from './helpers/fake-blob.mjs';
import { prodEnv, req } from './helpers/request.mjs';

const RECORD = await passwordRecord('uma-palavra-passe-de-teste');
const EMAIL = 'ana@mh.pt';
const NOW = Date.parse('2026-12-09T10:00:00Z');
const ORIGIN = 'https://marcohorizonte.pt';
const MB = 1024 * 1024;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\n2 0 obj <</Type /Page>> endobj\n%%EOF\n');
const FLYER = { titulo: 'Folheto de teste', inicio: '2026-12-08', fim: '2026-12-09', nomeFicheiro: 'folheto.pdf', paginas: 1 };
const ACTIVE = 'Use um PDF sem scripts, anexos ou ações automáticas.';
const PENDING_MISSING = 'O PDF enviado já não está disponível. Envie-o novamente.';
let counter = 0;
const pendingPath = () => `folhetos/pendentes/${(++counter).toString(16).padStart(32, '0')}.pdf`;
const pdfWith = text => Buffer.from(`%PDF-1.4\n${text}\n%%EOF\n`);

async function setup() {
  const db = await createTestDb();
  await db.query('INSERT INTO accounts (email, password_hash) VALUES ($1, $2)', [EMAIL, RECORD]);
  const token = await createSession(db, EMAIL, NOW);
  const blob = createFakeBlob();
  const cdn = createFakeCdn();
  const deps = { config: loadConfig(prodEnv), db, blob, cdn, now: () => NOW, waitUntil() {} };
  const call = (method, path, { body, auth = true, origin = ORIGIN } = {}) => {
    const headers = {};
    if (auth) headers.cookie = `mh_panel_session=${token}`;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      if (origin) headers.origin = origin;
    }
    return handle(req(method, path, { headers, body: body === undefined ? undefined : JSON.stringify(body) }), deps);
  };
  /** Simula o envio direto do browser: o PDF fica em folhetos/pendentes/ no Blob público. */
  const upload = async (bytes = PDF) => {
    const pathname = pendingPath();
    await blob.publico.put(pathname, bytes, { contentType: 'application/pdf' });
    return pathname;
  };
  const publish = async (flyer = FLYER, bytes = PDF) => call('PUT', '/api/flyer', { body: { flyer, pathname: await upload(bytes) } });
  const published = () => [...blob.publico.files.keys()].filter(name => name.startsWith('folhetos/') && !name.startsWith('folhetos/pendentes/'));
  const pending = () => [...blob.publico.files.keys()].filter(name => name.startsWith('folhetos/pendentes/'));
  return { db, blob, cdn, deps, call, upload, publish, published, pending };
}

// ---------------------------------------------------------------------------------------------
// Token de envio direto (POST /api/flyer/upload-token)
// ---------------------------------------------------------------------------------------------

const tokenEvent = pathname => ({ type: 'blob.generate-client-token', payload: { pathname, clientPayload: null, multipart: false } });

test('upload-token sem sessão → 401; com origem de outro domínio → 403; nenhum token emitido', async () => {
  const { call, blob } = await setup();
  const anonymous = await call('POST', '/api/flyer/upload-token', { body: tokenEvent(pendingPath()), auth: false });
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await call('POST', '/api/flyer/upload-token', { body: tokenEvent(pendingPath()), origin: 'https://outro.example' })).status, 403);
  assert.deepEqual(blob.publico.tokens, []);
});

test('upload-token só emite para folhetos/pendentes/<32 hex>.pdf, só PDF, até 30 MB, sem sobrescrever', async () => {
  const { call, blob } = await setup();
  const pathname = pendingPath();
  const response = await call('POST', '/api/flyer/upload-token', { body: tokenEvent(pathname) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.type, 'blob.generate-client-token');
  assert.match(body.clientToken, /^vercel_blob_client_/);
  assert.deepEqual(blob.publico.tokens, [{ pathname, allowedContentTypes: ['application/pdf'], maximumSizeInBytes: 30 * MB, validUntil: NOW + 15 * 60 * 1000 }]);
  for (const bad of ['../cv/x.pdf', 'folhetos/x.pdf', 'cv/0123456789abcdef0123456789abcdef.pdf', 'folhetos/pendentes/0123456789ABCDEF0123456789ABCDEF.pdf',
    'folhetos/pendentes/0123456789abcdef0123456789abcde.pdf', 'folhetos/pendentes/0123456789abcdef0123456789abcdef.PDF',
    'folhetos/pendentes/0123456789abcdef0123456789abcdef.pdf/../x', 'publicado/lojas.json', 7, null]) {
    const rejected = await call('POST', '/api/flyer/upload-token', { body: tokenEvent(bad) });
    assert.equal(rejected.status, 400, String(bad));
    assert.deepEqual(await rejected.json(), { error: 'Pedido inválido.' });
  }
  for (const event of [{ type: 'blob.upload-completed', payload: { pathname } }, { payload: { pathname } }, { type: 'blob.generate-client-token' }]) {
    assert.equal((await call('POST', '/api/flyer/upload-token', { body: event })).status, 400, JSON.stringify(event));
  }
  assert.equal(blob.publico.tokens.length, 1);
});

// ---------------------------------------------------------------------------------------------
// PUT /api/flyer
// ---------------------------------------------------------------------------------------------

test('publicar um folheto: valida, copia para folhetos/, apaga o pendente, grava e publica o snapshot', async () => {
  const { call, publish, blob, db, published, pending, cdn } = await setup();
  const response = await publish();
  assert.equal(response.status, 200);
  const expected = { ...FLYER, tamanho: PDF.length, caminho: 'data/folheto-publicado.pdf', exemplo: false, updatedAt: '2026-12-09T10:00:00.000Z' };
  assert.deepEqual(await response.json(), { flyer: expected });
  assert.deepEqual(Object.keys(expected), Object.keys(await getFlyer(db)), 'mesma ordem de campos que o Python');
  assert.deepEqual(pending(), [], 'o pendente é apagado');
  const [pdf] = published();
  assert.match(pdf, /^folhetos\/\d+-[0-9a-f]{16}\.pdf$/);
  assert.deepEqual(blob.publico.files.get(pdf).body, PDF);
  assert.equal(blob.publico.files.get(pdf).contentType, 'application/pdf');
  assert.deepEqual(await getFlyer(db), expected);
  assert.deepEqual(blob.privado.json(SNAPSHOT)?.folheto, { ...BASE.flyer, ...expected });
  assert.deepEqual(blob.privado.json(SNAPSHOT)?.pdf, { url: blob.publico.files.get(pdf).url });
  assert.deepEqual(cdn.purged, ['mh-conteudo-production']);
  const redirect = await call('GET', '/data/folheto-publicado.pdf', { auth: false });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), blob.publico.files.get(pdf).url);
  assert.deepEqual(await (await call('GET', '/api/flyer')).json(), { flyer: expected });
  assert.equal((await (await call('GET', '/api/content')).json()).updatedAt, '2026-12-09T10:00:00.000Z');
});

test('PDF com /JavaScript é recusado e o pendente é apagado; o folheto publicado anterior fica igual', async () => {
  const { call, publish, upload, db, published, pending, blob } = await setup();
  assert.equal((await publish()).status, 200);
  const anterior = await getFlyer(db);
  const [anteriorPdf] = published();
  const snapshot = blob.privado.json(SNAPSHOT)?.folheto;
  const pendente = await upload(PDF.toString('latin1').replace('/Catalog', '/Catalog /OpenAction /JavaScript'));
  const r = await call('PUT', '/api/flyer', { body: { flyer: { ...FLYER, titulo: 'Novo' }, pathname: pendente } });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, ACTIVE);
  assert.equal(blob.publico.has(pendente), false);
  assert.deepEqual(pending(), []);
  assert.deepEqual(await getFlyer(db), anterior);
  assert.deepEqual(published(), [anteriorPdf]);
  assert.deepEqual(blob.privado.json(SNAPSHOT)?.folheto, snapshot);
});

test('cada ação ativa do PDF é recusada; /Pages e /JSON não são confundidos', async () => {
  for (const word of ['/JavaScript', '/JS', '/Launch', '/EmbeddedFiles', '/RichMedia', '/OpenAction', '/AA']) {
    assert.throws(() => inspectPdf(pdfWith(`1 0 obj <<${word} 1>> endobj`)), new ContentError(ACTIVE), word);
  }
  inspectPdf(pdfWith('<</Type /Pages /Kids []>> /JSON /AAB /Launcher'));
});

test('pathname fora de folhetos/pendentes/ → 400 e nada fora dos pendentes é apagado', async () => {
  const { call, blob, db } = await setup();
  await blob.publico.put('cv/x.pdf', PDF, {});
  await blob.publico.put('folhetos/x.pdf', PDF, {});
  for (const pathname of ['../cv/x.pdf', 'folhetos/x.pdf', 'cv/x.pdf', undefined, 3]) {
    const r = await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname } });
    assert.equal(r.status, 400, String(pathname));
    assert.deepEqual(await r.json(), { error: PENDING_MISSING });
  }
  assert.ok(blob.publico.has('cv/x.pdf') && blob.publico.has('folhetos/x.pdf'));
  assert.equal(await getFlyer(db), null);
});

test('pendente inexistente → 400 com a mensagem para voltar a enviar', async () => {
  const { call, db } = await setup();
  const r = await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname: pendingPath() } });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: PENDING_MISSING });
  assert.equal(await getFlyer(db), null);
});

test('41 páginas → "O folheto admite até 40 páginas." (nos metadados e no PDF)', async () => {
  const { call, upload, pending } = await setup();
  const byMetadata = await call('PUT', '/api/flyer', { body: { flyer: { ...FLYER, paginas: 41 }, pathname: await upload() } });
  assert.deepEqual(await byMetadata.json(), { error: 'O folheto admite até 40 páginas.' });
  const pages = Array.from({ length: 41 }, (_, i) => `${i + 3} 0 obj <</Type /Page>> endobj`).join('\n');
  const byPdf = await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname: await upload(pdfWith(pages)) } });
  assert.equal(byPdf.status, 400);
  assert.deepEqual(await byPdf.json(), { error: 'O folheto admite até 40 páginas.' });
  assert.deepEqual(pending(), [], 'os pendentes recusados são apagados');
});

test('PDF inválido, sem %%EOF no fim ou acima de 30 MB é recusado', async () => {
  const { call, upload } = await setup();
  const invalid = 'O ficheiro PDF não é válido.';
  for (const bytes of [Buffer.from('not a PDF'), Buffer.from('%PDF-1.4\n%%EOF\n' + 'x'.repeat(3000)), Buffer.alloc(0)]) {
    const r = await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname: await upload(bytes) } });
    assert.deepEqual(await r.json(), { error: invalid });
  }
  const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(30 * MB), Buffer.from('\n%%EOF\n')]);
  const r = await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname: await upload(big) } });
  assert.deepEqual(await r.json(), { error: 'O folheto admite PDF até 30 MB.' });
});

test('metadados do folheto: as mesmas mensagens do Python', () => {
  const cases = [
    [null, 'Verifique os dados do folheto.'],
    [[], 'Verifique os dados do folheto.'],
    [{ ...FLYER, titulo: ' ' }, 'Verifique o título do folheto.'],
    [{ ...FLYER, titulo: 'x'.repeat(151) }, 'Verifique o título do folheto.'],
    [{ ...FLYER, nomeFicheiro: '' }, 'Verifique o nome do ficheiro.'],
    [{ ...FLYER, nomeFicheiro: 'folheto.txt' }, 'O folheto deve ser um ficheiro PDF.'],
    [{ ...FLYER, nomeFicheiro: 'pasta/' }, 'O folheto deve ser um ficheiro PDF.'],
    [{ ...FLYER, inicio: undefined }, 'Verifique a validade do folheto.'],
    [{ ...FLYER, fim: '2026-02-30' }, 'Verifique a validade do folheto.'],
    [{ ...FLYER, fim: '2026-10-01' }, 'O fim da validade deve ser posterior ao início.'],
    [{ ...FLYER, paginas: 0 }, 'O folheto admite até 40 páginas.'],
    [{ ...FLYER, paginas: '2' }, 'O folheto admite até 40 páginas.'],
    [{ ...FLYER, paginas: true }, 'O folheto admite até 40 páginas.']
  ];
  for (const [value, message] of cases) assert.throws(() => validateFlyerMetadata(value), new ContentError(message), message);
  assert.deepEqual(validateFlyerMetadata({ ...FLYER, nomeFicheiro: 'C:\\pasta\\Folheto.PDF', extra: 1 }), { ...FLYER, nomeFicheiro: 'Folheto.PDF' });
  const { nomeFicheiro, ...withoutName } = FLYER;
  assert.equal(validateFlyerMetadata(withoutName).nomeFicheiro, 'folheto.pdf');
  assert.equal(validateFlyerMetadata({ ...FLYER, fim: FLYER.inicio }).fim, FLYER.inicio);
});

test('substituir o folheto apaga o PDF anterior do Blob', async () => {
  const { publish, published, blob, db } = await setup();
  await publish();
  const [primeiro] = published();
  await publish({ ...FLYER, titulo: 'Segundo' });
  const atual = published();
  assert.equal(atual.length, 1);
  assert.notEqual(atual[0], primeiro);
  assert.equal(blob.publico.has(primeiro), false);
  assert.equal((await getFlyer(db)).titulo, 'Segundo');
  assert.deepEqual(blob.privado.json(SNAPSHOT)?.pdf, { url: blob.publico.files.get(atual[0]).url });
});

test('DELETE /api/flyer repõe o exemplo e apaga o PDF', async () => {
  const { call, publish, published, blob, db } = await setup();
  await publish();
  const response = await call('DELETE', '/api/flyer', { body: {} });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { flyer: null });
  assert.equal(await getFlyer(db), null);
  assert.deepEqual(published(), []);
  assert.deepEqual(blob.privado.json(SNAPSHOT)?.folheto, BASE.flyer);
  assert.deepEqual(blob.privado.json(SNAPSHOT)?.pdf, { url: null });
  assert.equal((await call('GET', '/data/folheto-publicado.pdf', { auth: false })).status, 404);
  // Repor sem folheto publicado também funciona.
  assert.equal((await call('DELETE', '/api/flyer', { body: {} })).status, 200);
});

test('/data/folheto-publicado.pdf sem folheto → 404', async () => {
  const { call } = await setup();
  const r = await call('GET', '/data/folheto-publicado.pdf', { auth: false });
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('PUT e DELETE /api/flyer sem sessão → 401, sem tocar no pendente', async () => {
  const { call, upload, blob } = await setup();
  const pathname = await upload();
  assert.equal((await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname }, auth: false })).status, 401);
  assert.equal((await call('DELETE', '/api/flyer', { body: {}, auth: false })).status, 401);
  assert.ok(blob.publico.has(pathname));
});

test('o corpo do PUT /api/flyer está limitado a 16 KB (o PDF já não vai em base64)', async () => {
  const { call, upload } = await setup();
  const r = await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname: await upload(), pdfBase64: 'A'.repeat(20 * 1024) } });
  assert.equal(r.status, 413);
});

// ---------------------------------------------------------------------------------------------
// Falhas a meio: o folheto publicado nunca fica a apontar para um PDF apagado
// ---------------------------------------------------------------------------------------------

test('falha a publicar o snapshot: 503, o folheto fica gravado e o PDF anterior NÃO é apagado', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { call, publish, published, blob, db } = await setup();
  await publish();
  const [primeiro] = published();
  blob.privado.failNext = 'put';
  const r = await publish({ ...FLYER, titulo: 'Segundo' });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, 'Não foi possível publicar as alterações no site. Ficaram guardadas e serão publicadas na próxima gravação.');
  assert.equal((await getFlyer(db)).titulo, 'Segundo');
  assert.ok(blob.publico.has(primeiro), 'o site ainda aponta para o anterior');
  assert.equal(published().length, 2);
  // A gravação seguinte publica; o PDF órfão fica para a limpeza do cron (Tarefa 11).
  assert.equal((await call('PUT', '/api/content', { body: { store: structuredClone(BASE.stores[0]) } })).status, 200);
  assert.equal(blob.privado.json(SNAPSHOT)?.folheto.titulo, 'Segundo');
});

test('falha na purga da CDN: o PDF anterior é mantido (a cache ainda pode apontar para ele)', async (t) => {
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  const { publish, published, cdn } = await setup();
  await publish();
  const [primeiro] = published();
  cdn.failNext = true;
  assert.equal((await publish({ ...FLYER, titulo: 'Segundo' })).status, 200);
  assert.ok(published().includes(primeiro));
  assert.deepEqual(logged, ['[mh] purga da cache da CDN falhou', '[mh] PDF anterior do folheto mantido: a cache pode ainda apontar para ele']);
});

test('erro da base de dados: 503, a cópia nova e o pendente são apagados e o folheto anterior fica', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { deps, publish, published, pending, db } = await setup();
  await publish();
  const anterior = await getFlyer(db);
  const [primeiro] = published();
  const realTransaction = deps.db.transaction;
  deps.db.transaction = async () => { throw new Error('ligação perdida'); };
  const r = await publish({ ...FLYER, titulo: 'Segundo' });
  deps.db.transaction = realTransaction;
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'Não foi possível guardar o conteúdo. Os dados anteriores foram conservados.' });
  assert.deepEqual(published(), [primeiro]);
  assert.deepEqual(pending(), []);
  assert.deepEqual(await getFlyer(db), anterior);
});

// ---------------------------------------------------------------------------------------------
// Importação do conteúdo do browser (POST /api/content/import) com folheto
// ---------------------------------------------------------------------------------------------

test('importação com folheto grava as lojas e o folheto juntos', async () => {
  const { call, upload, db, published, blob } = await setup();
  const store = { ...structuredClone(BASE.stores[0]), nome: 'Importada' };
  const r = await call('POST', '/api/content/import', { body: { stores: [store], flyer: FLYER, pathname: await upload() } });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.deepEqual(body.content.stores.map(item => item.nome), ['Importada']);
  assert.equal(body.flyer.titulo, FLYER.titulo);
  assert.equal((await getFlyer(db)).titulo, FLYER.titulo);
  assert.equal(published().length, 1);
  assert.equal(blob.privado.json(SNAPSHOT)?.lojas[0].nome, 'Importada');
  assert.equal(blob.privado.json(SNAPSHOT)?.folheto.titulo, FLYER.titulo);
});

test('importação com PDF inválido não altera nada e apaga o pendente', async () => {
  const { call, upload, db, publish, published, pending } = await setup();
  await publish();
  const anterior = await getFlyer(db);
  await call('PUT', '/api/content', { body: { store: { ...structuredClone(BASE.stores[0]), nome: 'Antes' } } });
  const r = await call('POST', '/api/content/import', { body: { stores: [], flyer: FLYER, pathname: await upload(Buffer.from('not a PDF')) } });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'O ficheiro PDF não é válido.' });
  assert.deepEqual((await (await call('GET', '/api/content')).json()).stores.map(item => item.nome), ['Antes']);
  assert.deepEqual(await getFlyer(db), anterior);
  assert.equal(published().length, 1);
  assert.deepEqual(pending(), []);
});

/** Ocupa os quatro espaços, sem sobreposição dentro de cada tipo. */
async function fillSlots({ call, upload }) {
  for (const [id, inicio, fim] of [[1, '2026-12-08', '2026-12-09'], [2, '2026-12-10', '2026-12-11'], [3, '2026-12-08', '2026-12-09'], [4, '2026-12-10', '2026-12-11']]) {
    const r = await call('PUT', `/api/flyer?id=${id}`, { body: { flyer: { ...FLYER, inicio, fim }, pathname: await upload() } });
    assert.equal(r.status, 200);
  }
}

test('«Repor dados» retira os quatro espaços, o calendário público e todos os PDFs', async () => {
  const context = await setup();
  const { call, published, db } = context;
  await fillSlots(context);
  assert.equal(published().length, 4);
  const r = await call('POST', '/api/content/import', { body: { stores: [], flyer: null, reset: true } });
  assert.equal(r.status, 200);
  assert.deepEqual((await db.query('SELECT id FROM flyer')).rows, []);
  assert.deepEqual(await (await call('GET', '/data/folheto.json?calendario', { auth: false })).json(), []);
  assert.deepEqual(published(), []);
});

test('«Repor dados» não aceita um folheto novo no mesmo pedido nem valores que não sejam true', async () => {
  const context = await setup();
  const { call, published, pending, upload, db } = context;
  await fillSlots(context);
  for (const body of [
    { stores: [], flyer: FLYER, pathname: await upload(), reset: true },
    { stores: [], flyer: null, reset: 'true' }
  ]) {
    assert.equal((await call('POST', '/api/content/import', { body })).status, 400);
  }
  assert.equal((await db.query('SELECT id FROM flyer')).rows.length, 4);
  assert.equal(published().length, 4);
  assert.deepEqual(pending(), []);
});

test('a importação do navegador só mexe no primeiro espaço, com ou sem folheto', async () => {
  const context = await setup();
  const { call, upload, db } = context;
  await fillSlots(context);
  const ids = async () => (await db.query('SELECT id FROM flyer ORDER BY id')).rows.map(row => row.id);
  assert.equal((await call('POST', '/api/content/import', { body: { stores: [], flyer: null } })).status, 200);
  assert.deepEqual(await ids(), [2, 3, 4]);
  assert.equal((await call('POST', '/api/content/import', { body: { stores: [], flyer: FLYER, pathname: await upload() } })).status, 200);
  assert.deepEqual(await ids(), [1, 2, 3, 4]);
});

test('importação com flyer null remove o folheto publicado e o seu PDF', async () => {
  const { call, publish, published, db } = await setup();
  await publish();
  const r = await call('POST', '/api/content/import', { body: { stores: [], flyer: null } });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { content: { mode: 'server', version: 1, stores: [], updatedAt: '2026-12-09T10:00:00.000Z' }, flyer: null });
  assert.equal(await getFlyer(db), null);
  assert.deepEqual(published(), []);
});

test('importação com lojas inválidas não altera nada e apaga o PDF pendente', async () => {
  const { call, upload, db, pending } = await setup();
  const r = await call('POST', '/api/content/import', { body: { stores: [{ id: 'nao-existe' }], flyer: FLYER, pathname: await upload() } });
  assert.equal(r.status, 400);
  assert.deepEqual(pending(), []);
  assert.equal(await getFlyer(db), null);
});

test('Blob em baixo ao ler ou copiar o pendente: 503 e nada gravado', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { call, upload, blob, db, published } = await setup();
  for (const failure of ['get', 'copy']) {
    const pathname = await upload();
    blob.publico.failNext = failure;
    const r = await call('PUT', '/api/flyer', { body: { flyer: FLYER, pathname } });
    assert.equal(r.status, 503, failure);
    assert.deepEqual(await r.json(), { error: 'Não foi possível guardar o conteúdo. Os dados anteriores foram conservados.' });
    assert.equal(blob.publico.has(pathname), false, `${failure}: o pendente é apagado`);
  }
  assert.equal(await getFlyer(db), null);
  assert.deepEqual(published(), []);
});

test('folheto agendado e promoções escolhem datas em Lisboa e mantêm os PDFs independentes', async () => {
  const { call, publish, upload, deps, published } = await setup();
  assert.equal((await publish()).status, 200);
  const save = async (id, inicio, fim) => call('PUT', `/api/flyer?id=${id}`, {
    body: { flyer: { ...FLYER, inicio, fim }, pathname: await upload() }
  });
  assert.equal((await save(2, '2026-12-09', '2026-12-10')).status, 400);
  assert.equal((await save(2, '2026-12-10', '2026-12-11')).status, 200);
  assert.equal((await save(3, '2026-12-09', '2026-12-10')).status, 200);
  assert.equal(published().length, 3);

  const get = path => handle(req('GET', path), { ...deps, db: undefined });
  const calendar = await (await get('/data/folheto.json?calendario')).json();
  assert.deepEqual(calendar.map(entry => entry.id), [1, 2, 3]);
  const paths = calendar.map(entry => `/${entry.caminho}`);
  const statuses = async () => Promise.all(paths.map(async path => (await get(path)).status));
  deps.now = () => Date.parse('2026-12-09T23:59:59Z');
  assert.deepEqual(await statuses(), [302, 404, 302]);
  deps.now = () => Date.parse('2026-12-10T00:00:00Z');
  assert.deepEqual(await statuses(), [404, 302, 302]);
  deps.now = () => Date.parse('2026-12-12T00:00:00Z');
  assert.deepEqual(await statuses(), [404, 404, 404]);
  deps.now = () => NOW;
  assert.equal((await call('GET', '/api/flyer/pdf?id=2')).status, 302);
  assert.equal((await call('GET', '/api/flyer/pdf?id=3', { auth: false })).status, 401);
});

test('no verão a validade pública muda à meia-noite de Lisboa e uma versão anterior nunca abre', async () => {
  const { call, publish, deps } = await setup();
  const summer = { ...FLYER, inicio: '2026-07-01', fim: '2026-07-01' };
  assert.equal((await publish(summer)).status, 200);
  const publicGet = path => handle(req('GET', path), { ...deps, db: undefined });
  const path = async () => '/' + (await (await publicGet('/data/folheto.json?calendario')).json())[0].caminho;
  const first = await path();
  for (const [instant, status] of [
    ['2026-06-30T22:59:59.999Z', 404],
    ['2026-06-30T23:00:00.000Z', 302],
    ['2026-07-01T22:59:59.999Z', 302],
    ['2026-07-01T23:00:00.000Z', 404]
  ]) {
    deps.now = () => Date.parse(instant);
    const response = await publicGet(first);
    assert.equal(response.status, status, instant);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  deps.now = () => NOW;
  assert.equal((await call('GET', '/api/flyer/pdf')).status, 302, 'o painel abre publicações agendadas');
  assert.equal((await publish({ ...summer, titulo: 'Nova versão' })).status, 200);
  deps.now = () => Date.parse('2026-07-01T12:00:00Z');
  assert.equal((await publicGet(first)).status, 404);
  assert.equal((await publicGet(await path())).status, 302);
  // Mantém a sessão válida para isolar a consulta autenticada da validade comercial.
  deps.now = () => NOW;
  assert.equal((await publish({ ...FLYER, inicio: '2026-12-01', fim: '2026-12-02' })).status, 200);
  assert.equal((await publicGet(await path())).status, 404);
  assert.equal((await call('GET', '/api/flyer/pdf')).status, 302, 'o painel abre publicações terminadas');
});

test('promoções recusam sobreposição inclusiva sem afetar o folheto nem os PDFs existentes', async () => {
  const { call, upload, publish, published, db } = await setup();
  assert.equal((await publish()).status, 200);
  const save = async (id, inicio, fim) => call('PUT', `/api/flyer?id=${id}`, {
    body: { flyer: { ...FLYER, inicio, fim }, pathname: await upload() }
  });
  assert.equal((await save(3, '2026-12-08', '2026-12-09')).status, 200);
  const before = published();
  assert.equal((await save(4, '2026-12-09', '2026-12-10')).status, 400);
  assert.deepEqual(published(), before);
  assert.equal(await getFlyer(db, 4), null);
  assert.equal((await save(4, '2026-12-10', '2026-12-11')).status, 200);
});
