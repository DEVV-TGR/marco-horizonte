// Folheto (Tarefa 6, decisão D7): o browser envia o PDF diretamente para o Blob público, em folhetos/pendentes/,
// com um token de cliente que só esta função emite (e só com sessão). Depois o painel chama PUT /api/flyer com
// { flyer, pathname }: o servidor lê o pendente, valida-o como o Python, copia-o para folhetos/<…>.pdf e apaga
// o pendente. Só então grava a base de dados e publica o snapshot.
//
// Regra de ouro: o site nunca fica a apontar para um PDF apagado.
//   - PDF inválido → o pendente é apagado e o folheto publicado anterior fica intacto;
//   - erro anterior ao COMMIT → a cópia nova é apagada e o folheto anterior fica intacto;
//   - COMMIT incerto → conserva a cópia nova para o cron reconciliar; não troca o snapshot;
//   - o PDF anterior só é apagado DEPOIS de o snapshot novo estar publicado E a cache da CDN apagada;
//     se a publicação ou a purga falharem, fica (órfão) para a limpeza do cron (Tarefa 11).
import { randomBytes } from 'node:crypto';
import { CommitUncertainError } from '../db.js';
import { requireSession } from '../auth.js';
import { json, readJson } from '../http.js';
import { BASE } from './base.js';
import { publishSnapshot } from './publish.js';
import { getContent, getFlyer, importStores, lockAllSlots, removeAllFlyers, removeFlyer, writeFlyer } from './repository.js';
import { ContentError, inspectPdf, MAX_PDF_BYTES, validateFlyerMetadata, validateStores } from './validate.js';

export const PENDING_PATH = /^folhetos\/pendentes\/[0-9a-f]{32}\.pdf$/;
const TOKEN_SECONDS = 15 * 60;
const TOKEN_BODY_LIMIT = 4096;
// Só metadados e o caminho do pendente: o PDF já não vai no corpo (era base64 até 41 MB no Python).
const FLYER_BODY_LIMIT = 16 * 1024;
const IMPORT_BODY_LIMIT = 1024 * 1024;
const PENDING_MISSING = 'O PDF enviado já não está disponível. Envie-o novamente.';
const SAVE_ERROR = 'Não foi possível guardar o conteúdo. Os dados anteriores foram conservados.';
const PUBLISH_ERROR = 'Não foi possível publicar as alterações no site. Ficaram guardadas e serão publicadas na próxima gravação.';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const quietly = (promise, message) => promise.catch(() => console.error(`[mh] ${message}`));

/** POST /api/flyer/upload-token: protocolo `upload()` do @vercel/blob/client ({ type, payload: { pathname } }). */
async function uploadToken(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  const event = await readJson(request, TOKEN_BODY_LIMIT, deps.config);
  const pathname = isObject(event.payload) ? event.payload.pathname : undefined;
  if (event.type !== 'blob.generate-client-token' || typeof pathname !== 'string' || !PENDING_PATH.test(pathname)) {
    return json(400, { error: 'Pedido inválido.' });
  }
  const clientToken = await deps.blob.publico.clientToken(pathname, {
    allowedContentTypes: ['application/pdf'],
    maximumSizeInBytes: MAX_PDF_BYTES,
    validUntil: deps.now() + TOKEN_SECONDS * 1000
  });
  return json(200, { type: 'blob.generate-client-token', clientToken });
}

async function readPending(deps, pathname) {
  const file = await deps.blob.publico.get(pathname);
  if (!file) throw new ContentError(PENDING_MISSING);
  if (file.size > MAX_PDF_BYTES) {
    await file.stream.cancel().catch(() => {});
    throw new ContentError('O folheto admite PDF até 30 MB.');
  }
  return Buffer.from(await new Response(file.stream).arrayBuffer());
}

/**
 * Valida os metadados e o PDF pendente e copia-o para folhetos/<instante>-<hex>.pdf.
 * O pendente é SEMPRE apagado no fim (válido, inválido ou com erro). Lança ContentError se for recusado.
 * @returns {Promise<{ metadata: object, url: string, pathname: string }>}
 */
async function stagePdf(deps, value, pathname, id = 1) {
  // Um caminho fora de folhetos/pendentes/ nunca é lido nem apagado.
  if (typeof pathname !== 'string' || !PENDING_PATH.test(pathname)) throw new ContentError(PENDING_MISSING);
  try {
    const fields = validateFlyerMetadata(value);
    const bytes = await readPending(deps, pathname);
    inspectPdf(bytes);
    const now = deps.now();
    const copied = await deps.blob.publico.copy(pathname, `folhetos/${now}-${randomBytes(8).toString('hex')}.pdf`, { contentType: 'application/pdf' });
    const metadata = { ...fields, tamanho: bytes.length, caminho: id === 1 ? 'data/folheto-publicado.pdf' : `data/folheto-publicado.pdf?id=${id}`, exemplo: false, updatedAt: new Date(now).toISOString() };
    return { metadata, url: copied.url, pathname: copied.pathname };
  } finally {
    await quietly(deps.blob.publico.del(pathname), 'não foi possível apagar o PDF pendente');
  }
}

/**
 * Grava na base (`write` devolve o caminho do PDF anterior, ou uma lista) e publica. Com erro anterior ao COMMIT,
 * apaga a cópia nova. Se não consegue confirmar COMMIT, preserva-a até o cron verificar as referências.
 * O PDF anterior só é apagado com o snapshot publicado e a cache da CDN apagada.
 */
async function commitAndPublish(deps, staged, write, respond) {
  let previous;
  try {
    previous = await deps.db.transaction(tx => write(tx, deps.now()));
  } catch (error) {
    if (error instanceof CommitUncertainError) {
      // O snapshot anterior fica intacto; a cópia nova pode já estar referenciada na base.
      // O cron só remove órfãos depois de consultar as referências e respeitar a margem temporal.
      console.error('[mh] resultado do COMMIT do folheto por confirmar');
      return json(503, { error: error.message });
    }
    if (staged) await quietly(deps.blob.publico.del(staged.pathname), 'não foi possível apagar a cópia do PDF');
    if (error instanceof ContentError) return json(400, { error: error.message });
    console.error('[mh] gravação do folheto falhou');
    return json(503, { error: SAVE_ERROR });
  }
  let published;
  try {
    published = await publishSnapshot(deps);
  } catch {
    console.error('[mh] publicação do snapshot falhou');
    return json(503, { error: PUBLISH_ERROR });
  }
  const replaced = [previous].flat().filter(pathname => pathname && pathname !== staged?.pathname);
  if (replaced.length) {
    if (published.purged) {
      for (const pathname of replaced) await quietly(deps.blob.publico.del(pathname), 'não foi possível apagar o PDF anterior do folheto');
    } else console.error('[mh] PDF anterior do folheto mantido: a cache pode ainda apontar para ele');
  }
  return json(200, await respond(deps.db));
}

/** Recusa (400) ou falha do Blob a ler/copiar o pendente (503); nos dois casos nada foi gravado. */
function stageFailure(error) {
  if (error instanceof ContentError) return json(400, { error: error.message });
  console.error('[mh] leitura ou cópia do PDF pendente falhou');
  return json(503, { error: SAVE_ERROR });
}

export function flyerSlot(request) {
  const value = new URL(request.url).searchParams.get('id') ?? '1';
  return /^[1-4]$/.test(value) ? Number(value) : null;
}

async function putFlyer(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  const payload = await readJson(request, FLYER_BODY_LIMIT, deps.config);
  const id = flyerSlot(request);
  if (!id) return json(400, { error: 'Publicação inválida.' });
  let staged;
  try {
    staged = await stagePdf(deps, payload.flyer, payload.pathname, id);
  } catch (error) {
    return stageFailure(error);
  }
  return commitAndPublish(deps, staged, (tx, now) => writeFlyer(tx, staged, now, id), async () => ({ flyer: staged.metadata }));
}

async function deleteFlyer(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  await readJson(request, FLYER_BODY_LIMIT, deps.config);
  const id = flyerSlot(request);
  if (!id) return json(400, { error: 'Publicação inválida.' });
  return commitAndPublish(deps, null, (tx, now) => removeFlyer(tx, now, id), async () => ({ flyer: null }));
}

/**
 * POST /api/content/import: substitui as lojas e o folheto pelos do browser, numa só transação.
 * `flyer: null` remove o folheto do primeiro espaço; com folheto, vem o `pathname` do PDF enviado diretamente.
 * Os outros três espaços só saem com `reset: true` («Repor dados» nas Definições), que não aceita um folheto novo.
 */
async function importContent(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  const payload = await readJson(request, IMPORT_BODY_LIMIT, deps.config);
  let stores;
  let staged = null;
  const reset = payload.reset === true;
  try {
    if (payload.reset !== undefined && (!reset || payload.flyer)) throw new ContentError('Pedido inválido.');
    stores = validateStores(payload.stores, BASE.storesById, BASE.serviceIds);
  } catch (error) {
    if (!(error instanceof ContentError)) throw error;
    // Pedido ou lojas recusados: o PDF que o painel já enviou não vai ser usado.
    if (typeof payload.pathname === 'string' && PENDING_PATH.test(payload.pathname)) {
      await quietly(deps.blob.publico.del(payload.pathname), 'não foi possível apagar o PDF pendente');
    }
    return json(400, { error: error.message });
  }
  try {
    if (payload.flyer !== undefined && payload.flyer !== null) staged = await stagePdf(deps, payload.flyer, payload.pathname);
  } catch (error) {
    return stageFailure(error);
  }
  const write = async (tx, now) => {
    await lockAllSlots(tx);
    await importStores(tx, stores, now);
    if (reset) return removeAllFlyers(tx, now);
    return staged ? writeFlyer(tx, staged, now) : removeFlyer(tx, now);
  };
  return commitAndPublish(deps, staged, write, async db => ({ content: await getContent(db), flyer: await getFlyer(db) }));
}

export const flyerRoutes = [
  ['GET', '/api/flyer/pdf', async (request, deps) => {
    const session = await requireSession(request, deps);
    if (session instanceof Response) return session;
    const id = flyerSlot(request);
    if (!id) return json(400, { error: 'Publicação inválida.' });
    const { rows } = await deps.db.query('SELECT blob_url FROM flyer WHERE id = $1', [id]);
    return rows[0] ? new Response(null, { status: 302, headers: { Location: rows[0].blob_url, 'Cache-Control': 'no-store' } })
      : json(404, { error: 'Pedido indisponível.' });
  }],
  ['POST', '/api/flyer/upload-token', uploadToken],
  ['PUT', '/api/flyer', putFlyer],
  ['DELETE', '/api/flyer', deleteFlyer],
  ['POST', '/api/content/import', importContent]
];
