// Rotas do conteúdo: API do painel (/api/content, /api/flyer) e leituras públicas (/data/*).
import { requireSession } from '../auth.js';
import { json, readJson } from '../http.js';
import { BASE } from './base.js';
import { publishSnapshot, readPublic } from './publish.js';
import { getContent, getFlyer, importStores, prepareReset, prepareSave } from './repository.js';
import { ContentError, validateStores } from './validate.js';

// Os mesmos limites do Python para as lojas. A importação leva só lojas e metadados (o PDF deixa de ir em base64
// na Tarefa 6), por isso 1 MiB chega para as 9 lojas com o máximo de 32 KB cada.
const STORE_BODY_LIMIT = 256 * 1024;
const IMPORT_BODY_LIMIT = 1024 * 1024;
const SAVE_ERROR = 'Não foi possível guardar o conteúdo. Os dados anteriores foram conservados.';
const PUBLISH_ERROR = 'Não foi possível publicar as alterações no site. Ficaram guardadas e serão publicadas na próxima gravação.';
const IMPORT_FLYER = 'A importação do folheto ainda não está disponível neste servidor. Importe só as lojas.';

/**
 * Sessão → corpo JSON → validação → transação → snapshot. Ordem igual à do Python (401 antes de ler o corpo).
 * Uma falha na base de dados não publica nada; uma falha no Blob deixa a gravação feita e responde 503.
 */
async function mutate(request, deps, limit, prepare, respond) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  const payload = await readJson(request, limit, deps.config);
  let write;
  try {
    write = prepare(payload);
  } catch (error) {
    if (error instanceof ContentError) return json(400, { error: error.message });
    throw error;
  }
  try {
    await deps.db.transaction(tx => write(tx, deps.now()));
  } catch {
    console.error('[mh] gravação do conteúdo falhou');
    return json(503, { error: SAVE_ERROR });
  }
  try {
    await publishSnapshot(deps);
  } catch {
    console.error('[mh] publicação do snapshot falhou');
    return json(503, { error: PUBLISH_ERROR });
  }
  return json(200, await respond(deps.db));
}

function prepareImport(payload) {
  const stores = validateStores(payload.stores, BASE.storesById, BASE.serviceIds);
  // A Tarefa 6 acrescenta o folheto (metadados + caminho no Blob); até lá, só se importam as lojas.
  if (payload.flyer !== undefined && payload.flyer !== null) throw new ContentError(IMPORT_FLYER);
  return (tx, now) => importStores(tx, stores, now);
}

async function readContent(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  return json(200, await getContent(deps.db));
}

async function readFlyer(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  return json(200, { flyer: await getFlyer(deps.db) });
}

const content = db => getContent(db);

export const contentRoutes = [
  ['GET', '/api/content', readContent],
  ['PUT', '/api/content', (request, deps) => mutate(request, deps, STORE_BODY_LIMIT, prepareSave, content)],
  ['DELETE', '/api/content', (request, deps) => mutate(request, deps, STORE_BODY_LIMIT, prepareReset, content)],
  ['POST', '/api/content/import', (request, deps) => mutate(request, deps, IMPORT_BODY_LIMIT, prepareImport,
    async db => ({ content: await getContent(db), flyer: await getFlyer(db) }))],
  ['GET', '/api/flyer', readFlyer],
  ['GET', '/data/lojas.json', (request, deps) => readPublic('lojas', deps)],
  ['GET', '/data/folheto.json', (request, deps) => readPublic('folheto', deps)],
  ['GET', '/data/config.json', (request, deps) => readPublic('config', deps)],
  ['GET', '/data/legal.json', (request, deps) => readPublic('legal', deps)],
  ['GET', '/data/folheto-publicado.pdf', (request, deps) => readPublic('folheto-publicado.pdf', deps)]
];
