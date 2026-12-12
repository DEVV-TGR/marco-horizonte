// Dados base, no Git, em conteudo/base/ (movidos de public/data/ na Tarefa 5).
// Lidos uma vez por instância; a função inclui-os pelo `includeFiles` do vercel.json.
import { readFileSync } from 'node:fs';

const read = name => JSON.parse(readFileSync(new URL(`../../conteudo/base/${name}.json`, import.meta.url), 'utf8'));

const stores = read('lojas');
const config = read('config');

export const BASE = Object.freeze({
  stores,
  flyer: read('folheto'),
  config,
  legal: read('legal'),
  storesById: new Map(stores.map(store => [store.id, store])),
  serviceIds: new Set((config.servicosCatalogo ?? []).map(item => item.id))
});
