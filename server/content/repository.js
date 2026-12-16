// Lojas e folheto na base de dados (tabelas store_overrides, content_state e flyer da migração 0001).
// Mesmo contrato do ContentRepository do Python: { mode:'server', version:1, stores, updatedAt }.
import { BASE } from './base.js';
import { leafletActive } from '../../public/js/utils.js';
import { ContentError, validateStore, validateStores } from './validate.js';

/**
 * O jsonb não guarda a ordem das chaves. Devolve-se cada loja com a ordem da base (e a do horário da base),
 * seguida dos campos extra, para que o JSON publicado tenha a mesma forma que o ficheiro da base.
 */
function inBaseOrder(store) {
  const base = BASE.storesById.get(store.id);
  if (!base) return store;
  const ordered = (value, reference) => Object.fromEntries([
    ...Object.keys(reference).filter(key => Object.hasOwn(value, key)),
    ...Object.keys(value).filter(key => !Object.hasOwn(reference, key))
  ].map(key => [key, value[key]]));
  const result = ordered(store, base);
  if (result.horario && typeof result.horario === 'object') result.horario = ordered(result.horario, base.horario);
  return result;
}

const iso = epochMs => (epochMs === null || epochMs === undefined ? null : new Date(Math.round(Number(epochMs))).toISOString());

/** Há um folheto (espaços 1 e 2) em vigor em Lisboa? As promoções especiais (3 e 4) não contam. `now` em ms. */
export async function flyerActive(db, now) {
  const { rows } = await db.query('SELECT metadata FROM flyer WHERE id IN (1, 2)');
  return rows.some(row => leafletActive(row.metadata, new Date(now)));
}

/** Alterações guardadas (por id, ordem binária como o ORDER BY id do SQLite) e a data da última alteração. */
export async function getContent(db) {
  const { rows } = await db.query('SELECT value FROM store_overrides ORDER BY id COLLATE "C"');
  const state = await db.query('SELECT (extract(epoch from updated_at) * 1000)::float8 AS updated FROM content_state WHERE id = 1');
  return { mode: 'server', version: 1, stores: rows.map(row => inBaseOrder(row.value)), updatedAt: iso(state.rows[0]?.updated) };
}

// Ordem dos campos do folheto no Python (validate_flyer); o jsonb não a guarda.
const FLYER_KEYS = ['titulo', 'inicio', 'fim', 'nomeFicheiro', 'paginas', 'tamanho', 'caminho', 'exemplo', 'updatedAt'];

/** Metadados do folheto pela ordem do Python, seguidos de campos extra (não há, mas não se perdem). */
export function inFlyerOrder(metadata) {
  const keys = [...FLYER_KEYS.filter(key => Object.hasOwn(metadata, key)), ...Object.keys(metadata).filter(key => !FLYER_KEYS.includes(key))];
  return Object.fromEntries(keys.map(key => [key, metadata[key]]));
}

/** Metadados do folheto publicado, ou null. */
export async function getFlyer(db, id = 1) {
  const { rows } = await db.query('SELECT metadata FROM flyer WHERE id = $1', [id]);
  return rows.length === 0 ? null : inFlyerOrder(rows[0].metadata);
}

export async function touch(tx, now) {
  await tx.query('UPDATE content_state SET updated_at = to_timestamp($1::float8 / 1000.0) WHERE id = 1', [now]);
}

async function upsert(tx, stores, now) {
  for (const store of stores) {
    await tx.query(
      `INSERT INTO store_overrides (id, value, updated_at) VALUES ($1, $2::jsonb, to_timestamp($3::float8 / 1000.0))
       ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
      [store.id, JSON.stringify(store), now]
    );
  }
}

/**
 * Valida o pedido e devolve a função que o grava numa transação. A validação acontece antes de qualquer escrita:
 * um ContentError nunca chega à base de dados.
 */
export function prepareSave(payload) {
  const single = Object.hasOwn(payload, 'store');
  const stores = single ? [validateStore(payload.store, BASE.storesById, BASE.serviceIds)] : validateStores(payload.stores, BASE.storesById, BASE.serviceIds);
  return async (tx, now) => {
    // Com `stores` (lista), a lista substitui todas as alterações; com `store`, só essa loja muda.
    if (!single) await tx.query('DELETE FROM store_overrides');
    await upsert(tx, stores, now);
    await touch(tx, now);
  };
}

export function prepareReset(payload) {
  const all = payload.all === true;
  if (!all && (typeof payload.id !== 'string' || !BASE.storesById.has(payload.id))) throw new ContentError('Indique a loja a repor.');
  return async (tx, now) => {
    if (all) await tx.query('DELETE FROM store_overrides');
    else await tx.query('DELETE FROM store_overrides WHERE id = $1', [payload.id]);
    await touch(tx, now);
  };
}

/** Substitui todas as alterações pelas lojas importadas (já validadas), dentro da transação `tx`. */
export async function importStores(tx, stores, now) {
  await tx.query('DELETE FROM store_overrides');
  await upsert(tx, stores, now);
  await touch(tx, now);
}

export async function saveStores(db, payload, now) {
  const write = prepareSave(payload);
  await db.transaction(tx => write(tx, now));
  return getContent(db);
}

export async function resetStores(db, payload, now) {
  const write = prepareReset(payload);
  await db.transaction(tx => write(tx, now));
  return getContent(db);
}

/** Lojas públicas: a base com as alterações por cima, na ordem da base. */
export function mergeStores(overrides) {
  const byId = new Map(overrides.map(store => [store.id, store]));
  return BASE.stores.map(store => byId.get(store.id) ?? store);
}

/** Serializa alterações aos dois lugares do tipo de `id`, mesmo quando ainda estão vazios. */
const lockSlots = (tx, id) => tx.query('SELECT pg_advisory_xact_lock($1::bigint)', [4_851_000 + (id <= 2 ? 1 : 2)]);

/**
 * Grava o folheto (metadados + PDF já copiado para folhetos/) e devolve o caminho do PDF anterior, ou null.
 * O PDF anterior só é apagado por quem chama, depois de publicar (o site pode ainda apontar para ele).
 */
export async function writeFlyer(tx, { metadata, url, pathname }, now, id = 1) {
  await lockSlots(tx, id);
  const other = id % 2 ? id + 1 : id - 1;
  const { rows } = await tx.query('SELECT id, metadata, blob_pathname FROM flyer WHERE id IN ($1, $2)', [id, other]);
  const sibling = rows.find(row => row.id === other)?.metadata;
  if (sibling && sibling.inicio <= metadata.fim && metadata.inicio <= sibling.fim) {
    throw new ContentError('As datas coincidem com outra publicação deste tipo. Escolha um período diferente.');
  }
  await tx.query(
    `INSERT INTO flyer (id, metadata, blob_url, blob_pathname, updated_at) VALUES ($5, $1::jsonb, $2, $3, to_timestamp($4::float8 / 1000.0))
     ON CONFLICT (id) DO UPDATE SET metadata = EXCLUDED.metadata, blob_url = EXCLUDED.blob_url, blob_pathname = EXCLUDED.blob_pathname, updated_at = EXCLUDED.updated_at`,
    [JSON.stringify(metadata), url, pathname, now, id]
  );
  await touch(tx, now);
  return rows.find(row => row.id === id)?.blob_pathname ?? null;
}

export async function removeFlyer(tx, now, id = 1) {
  await lockSlots(tx, id);
  const { rows } = await tx.query('DELETE FROM flyer WHERE id = $1 RETURNING blob_pathname', [id]);
  await touch(tx, now);
  return rows[0]?.blob_pathname ?? null;
}

/**
 * Bloqueia os dois tipos, sempre pela mesma ordem. A importação chama-a ANTES de mexer nas lojas: gravar um folheto
 * bloqueia os espaços e só depois content_state, e a ordem inversa podia acabar num deadlock.
 */
export async function lockAllSlots(tx) {
  await lockSlots(tx, 1);
  await lockSlots(tx, 3);
}

/** Remove os folhetos e as promoções especiais (os quatro espaços) e devolve os caminhos dos PDFs removidos. */
export async function removeAllFlyers(tx, now) {
  await lockAllSlots(tx);
  const { rows } = await tx.query('DELETE FROM flyer RETURNING blob_pathname');
  await touch(tx, now);
  return rows.map(row => row.blob_pathname);
}
