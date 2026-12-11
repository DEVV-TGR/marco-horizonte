// Lojas e folheto na base de dados (tabelas store_overrides, content_state e flyer da migração 0001).
// Mesmo contrato do ContentRepository do Python: { mode:'server', version:1, stores, updatedAt }.
import { BASE } from './base.js';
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

/** Alterações guardadas (por id, ordem binária como o ORDER BY id do SQLite) e a data da última alteração. */
export async function getContent(db) {
  const { rows } = await db.query('SELECT value FROM store_overrides ORDER BY id COLLATE "C"');
  const state = await db.query('SELECT (extract(epoch from updated_at) * 1000)::float8 AS updated FROM content_state WHERE id = 1');
  return { mode: 'server', version: 1, stores: rows.map(row => inBaseOrder(row.value)), updatedAt: iso(state.rows[0]?.updated) };
}

/** Metadados do folheto publicado, ou null. A gravação do folheto é da Tarefa 6. */
export async function getFlyer(db) {
  const { rows } = await db.query('SELECT metadata FROM flyer WHERE id = 1');
  return rows.length === 0 ? null : rows[0].metadata;
}

async function touch(tx, now) {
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
