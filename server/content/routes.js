// Rotas do conteúdo: API do painel (/api/content, GET /api/flyer; o resto do folheto e a importação em flyer.js)
// e leituras públicas (/data/*).
import { requireSession } from '../auth.js';
import { json, readJson } from '../http.js';
import { publishSnapshot, readPublic } from './publish.js';
import { flyerRoutes, flyerSlot } from './flyer.js';
import { getContent, getFlyer, prepareReset, prepareSave } from './repository.js';
import { ContentError } from './validate.js';

// O mesmo limite do Python para as lojas. O folheto e a importação estão em flyer.js.
const STORE_BODY_LIMIT = 256 * 1024;
const SAVE_ERROR = 'Não foi possível guardar o conteúdo. Os dados anteriores foram conservados.';
const PUBLISH_ERROR = 'Não foi possível publicar as alterações no site. Ficaram guardadas e serão publicadas na próxima gravação.';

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

async function readContent(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  return json(200, await getContent(deps.db));
}

async function readFlyer(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  const id = flyerSlot(request);
  return id ? json(200, { flyer: await getFlyer(deps.db, id) }) : json(400, { error: 'Publicação inválida.' });
}

const content = db => getContent(db);

export const contentRoutes = [
  ['GET', '/api/content', readContent],
  ['PUT', '/api/content', (request, deps) => mutate(request, deps, STORE_BODY_LIMIT, prepareSave, content)],
  ['DELETE', '/api/content', (request, deps) => mutate(request, deps, STORE_BODY_LIMIT, prepareReset, content)],
  ['GET', '/api/flyer', readFlyer],
  ...flyerRoutes,
  ['GET', '/data/lojas.json', (request, deps) => readPublic('lojas', deps)],
  ['GET', '/data/folheto.json', (request, deps) => readPublic('folheto', deps, request)],
  ['GET', '/data/config.json', (request, deps) => readPublic('config', deps)],
  ['GET', '/data/legal.json', (request, deps) => readPublic('legal', deps)],
  ['GET', '/data/folheto-publicado.pdf', (request, deps) => readPublic('folheto-publicado.pdf', deps, request)]
];
