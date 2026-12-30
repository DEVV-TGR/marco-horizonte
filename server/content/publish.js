// Snapshot do conteúdo publicado (decisão D4): as páginas públicas nunca acordam a base de dados.
// Cada gravação do painel regrava o JSON que o site lê; a CDN guarda as respostas 60 s e a publicação
// apaga essa cache pela etiqueta, para o painel e o site verem logo a alteração.
//
//   painel → PUT /api/content → Postgres (commit) → publishSnapshot → Blob privado (publicado/conteudo.json)
//                                                                  → apaga a cache da CDN (etiqueta)
//   site → GET /data/lojas.json → CDN (60 s) → função → Blob privado, lido sem cache (sem base de dados)
//
// Porque no store PRIVADO, se o conteúdo é público: o @vercel/blob só respeita `useCache: false` em
// stores privados (acrescenta ?cache=0). Num store público, um ficheiro regravado no mesmo caminho continua
// a ser servido antigo pela cache do Blob até 60 s depois (visto na preview do PR #6). Só a função lê
// estes ficheiros; o site recebe-os por /data/*. O PDF do folheto (Tarefa 6) continua no store público.
import { json } from '../http.js';
import { leafletActive } from '../../public/js/utils.js';
import { BASE } from './base.js';
import { getContent, inFlyerOrder, mergeStores } from './repository.js';

// Um só ficheiro com tudo o que o site lê: { lojas, folheto, pdf: { url } }. Um put no mesmo caminho troca o
// ficheiro inteiro, por isso o site vê sempre uma publicação completa (nunca lojas de uma e folheto de outra,
// nem os metadados novos do folheto com o PDF antigo). O PDF em si é gravado pela Tarefa 6, no store público.
export const SNAPSHOT = 'publicado/conteudo.json';

export const PUBLIC_CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
const STATIC_CACHE = 'public, s-maxage=300';
const JSON_TYPE = 'application/json; charset=utf-8';
// Chave fixa do pg_advisory_xact_lock que põe as publicações em fila (ver publishSnapshot).
const PUBLISH_LOCK = 4_850_501;
const BLOB_HOST = /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i;

/** Etiqueta da cache da CDN para o conteúdo publicado, separada por ambiente. */
export const cacheTag = config => `mh-conteudo-${config.environment}`;

const snapshotOptions = { contentType: JSON_TYPE, allowOverwrite: true, cacheControlMaxAge: 60 };

/**
 * Regrava o snapshot (no Blob privado, ver o topo) a partir da base de dados. Corre DEPOIS do commit da gravação.
 * As publicações correm uma de cada vez (advisory lock): cada uma lê o estado depois do seu commit e escreve-o
 * antes de a seguinte ler, por isso a última a escrever tem sempre o estado mais recente.
 * Uma única escrita no Blob: se falhar, o snapshot anterior fica inteiro. Lança nesse caso; a purga da CDN é só registada se falhar (a cache expira em 60 s).
 * @returns {Promise<{ purged: boolean }>} se a cache da CDN foi apagada (quem apaga ficheiros antigos precisa de saber)
 */
export async function publishSnapshot(deps) {
  await deps.db.transaction(async tx => {
    await tx.query('SELECT pg_advisory_xact_lock($1::bigint)', [PUBLISH_LOCK]);
    const { stores } = await getContent(tx);
    const { rows } = await tx.query('SELECT id, metadata, blob_url FROM flyer ORDER BY id');
    const flyer = rows.find(row => row.id === 1);
    const snapshot = {
      lojas: mergeStores(stores),
      folheto: { ...BASE.flyer, ...(flyer ? inFlyerOrder(flyer.metadata) : {}) },
      pdf: { url: flyer?.blob_url ?? null },
      publications: rows.map(row => ({ id: row.id, metadata: row.metadata, url: row.blob_url }))
    };
    await deps.blob.privado.put(SNAPSHOT, JSON.stringify(snapshot), snapshotOptions);
  });
  try {
    await deps.cdn.purgeTag(cacheTag(deps.config));
    return { purged: true };
  } catch {
    console.error('[mh] purga da cache da CDN falhou');
    return { purged: false };
  }
}

function publicResponse(status, body, cacheControl, extra = {}) {
  return new Response(body, { status, headers: { 'Content-Type': JSON_TYPE, 'Cache-Control': cacheControl, ...extra } });
}

async function tag(deps) {
  try {
    await deps.cdn.addTag(cacheTag(deps.config));
  } catch {
    // Sem etiqueta a resposta continua certa; só deixa de ser apagada na publicação (expira em 60 s).
  }
}

const unavailable = () => json(503, { error: 'Conteúdo temporariamente indisponível. Tente novamente dentro de momentos.' });

/** O snapshot publicado ({ lojas, folheto, pdf }), ou null se ainda não houve publicação. Lança se o Blob falhar. */
export async function readSnapshot(deps) {
  const file = await deps.blob.privado.get(SNAPSHOT);
  return file ? new Response(file.stream).json() : null;
}

async function snapshotPart(deps, part, fallback) {
  let snapshot;
  try {
    snapshot = await readSnapshot(deps);
  } catch {
    console.error('[mh] leitura do snapshot falhou');
    return unavailable();
  }
  await tag(deps);
  return publicResponse(200, JSON.stringify(snapshot?.[part] ?? fallback), PUBLIC_CACHE);
}

function publications(snapshot) {
  if (Array.isArray(snapshot?.publications)) return snapshot.publications;
  return snapshot?.pdf?.url ? [{ id: 1, metadata: snapshot.folheto, url: snapshot.pdf.url }] : [];
}

/**
 * O site tem um folheto (espaços 1 e 2) em vigor em Lisboa? As promoções especiais (3 e 4) não contam.
 * Lê o snapshot e não a base: se a publicação falhar depois do commit, o site continua com o anterior.
 * Lança se o Blob falhar.
 */
export async function publishedFlyerActive(deps) {
  const now = new Date(deps.now());
  return publications(await readSnapshot(deps))
    .some(({ id, metadata }) => id <= 2 && !metadata.exemplo && leafletActive(metadata, now));
}

const pdfVersion = entry => entry.url?.split('/').at(-1);

async function publicationSchedule(deps) {
  try {
    const snapshot = await readSnapshot(deps);
    await tag(deps);
    const entries = publications(snapshot).map(entry => ({
      ...entry.metadata,
      id: entry.id,
      caminho: `data/folheto-publicado.pdf?id=${entry.id}&v=${encodeURIComponent(pdfVersion(entry))}`
    }));
    return publicResponse(200, JSON.stringify(entries), PUBLIC_CACHE);
  } catch {
    return unavailable();
  }
}

async function publishedPdf(deps, request) {
  const params = new URL(request.url).searchParams;
  const id = params.get('id') ?? '1';
  const version = params.get('v');
  let pointer;
  try {
    const snapshot = await readSnapshot(deps);
    pointer = publications(snapshot).find(entry => String(entry.id) === id
      && (!version || pdfVersion(entry) === version)
      && leafletActive(entry.metadata, new Date(deps.now())));
  } catch {
    console.error('[mh] leitura do snapshot falhou');
    return unavailable();
  }
  let url = null;
  try {
    const candidate = new URL(pointer?.url);
    if (candidate.protocol === 'https:' && BLOB_HOST.test(candidate.hostname)) url = candidate.href;
  } catch {
    url = null;
  }
  if (!url) return json(404, { error: 'Pedido indisponível.' });
  await tag(deps);
  return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store' } });
}

/**
 * O legal.json público leva só o que as páginas mostram. O estado interno da revisão (contratos, decisões e
 * campos pendentes) fica no servidor, que o lê diretamente de BASE.legal.
 */
function legal(deps) {
  const { operator } = deps.config;
  const overrides = { legalName: operator.name, registeredAddress: operator.address, privacyEmail: operator.privacyEmail };
  const merged = { ...BASE.legal.operator };
  for (const [field, value] of Object.entries(overrides)) if (value) merged[field] = value;
  return { version: BASE.legal.version, informationVersion: BASE.legal.informationVersion, operator: merged };
}

/** Leituras públicas de /data/*. Nenhuma toca na base de dados. */
export async function readPublic(name, deps, request) {
  switch (name) {
    case 'lojas': return snapshotPart(deps, 'lojas', BASE.stores);
    case 'folheto': return new URL(request.url).searchParams.has('calendario')
      ? publicationSchedule(deps) : snapshotPart(deps, 'folheto', BASE.flyer);
    case 'folheto-publicado.pdf': return publishedPdf(deps, request);
    case 'config': return publicResponse(200, JSON.stringify({ ...BASE.config, contentMode: 'server' }), STATIC_CACHE);
    case 'legal': return publicResponse(200, JSON.stringify(legal(deps)), STATIC_CACHE);
    default: return json(404, { error: 'Pedido indisponível.' });
  }
}
