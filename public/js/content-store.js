export const CONTENT_KEY = 'marco-horizonte-content-v1';

const empty = () => ({ version: 1, stores: {}, updatedAt: null });
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

function validStore(value, id) {
  if (!isRecord(value) || typeof id !== 'string' || !id.trim() || value.id !== id) return false;
  if (!['nome', 'morada', 'descricao', 'telefone', 'email'].every(key => typeof value[key] === 'string') || !value.nome.trim()) return false;
  if (!Number.isFinite(value.coordenadas?.lat) || !Number.isFinite(value.coordenadas?.lng) || Math.abs(value.coordenadas.lat) > 90 || Math.abs(value.coordenadas.lng) > 180) return false;
  if (!Array.isArray(value.servicos) || !value.servicos.every(service => typeof service === 'string')) return false;
  if (!Array.isArray(value.fotos) || !value.fotos.every(photo => isRecord(photo) && typeof photo.src === 'string' && typeof photo.alt === 'string')) return false;
  const week = value.horario?.semana;
  return isRecord(week) && Array.from({ length: 7 }, (_, day) => week[day]).every(slots => slots === null || (Array.isArray(slots) && slots.every(slot => Array.isArray(slot) && slot.length === 2 && slot.every(validTime))));
}

function snapshot() {
  let raw;
  try { raw = localStorage.getItem(CONTENT_KEY); }
  catch (error) { return { state: 'unavailable', error, raw: null }; }
  if (raw === null) return { state: 'empty', value: empty(), raw };
  try {
    const value = JSON.parse(raw);
    if (value?.version !== 1 || !isRecord(value.stores)) throw new Error('Unsupported content format');
    const invalidStores = Object.entries(value.stores).filter(([id, store]) => !validStore(store, id)).map(([id]) => id);
    return { state: invalidStores.length ? 'partial' : 'ready', value, raw, invalidStores };
  } catch (error) { return { state: 'invalid', error, raw }; }
}

export function readContent() {
  const { value } = snapshot();
  if (!value) return empty();
  return {
    version: 1,
    stores: Object.fromEntries(Object.entries(value.stores).filter(([id, store]) => validStore(store, id))),
    updatedAt: Number.isFinite(Date.parse(value.updatedAt)) ? value.updatedAt : null
  };
}

export function getContentDiagnostics() {
  const { state, invalidStores = [], raw } = snapshot();
  const message = state === 'unavailable' ? 'O armazenamento das lojas está bloqueado neste navegador.'
    : state === 'invalid' ? 'Os dados locais têm um formato que não pode ser lido. Guarde uma cópia antes de os repor.'
      : state === 'partial' ? `${invalidStores.length} ${invalidStores.length === 1 ? 'loja local não pôde ser lida' : 'lojas locais não puderam ser lidas'}. Os dados originais foram conservados.` : '';
  return { state, invalidStores, raw, message };
}

function writableContent() {
  const result = snapshot();
  if (result.state === 'unavailable') throw new Error('Não foi possível aceder ao armazenamento das lojas. Verifique as permissões do navegador.');
  if (result.state === 'invalid') throw new Error('Os dados locais não podem ser substituídos sem recuperação. Exporte uma cópia em Dados e definições antes de os repor.');
  // Keep unrecognized entries and metadata. Editing one store must not erase another.
  return result.value;
}

function notify() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('mh:content-updated'));
}

function persist(content) {
  content.updatedAt = new Date().toISOString();
  localStorage.setItem(CONTENT_KEY, JSON.stringify(content));
  notify();
  return readContent();
}

export function saveStore(store) {
  if (!validStore(store, store?.id)) throw new Error('Verifique o nome, a morada, as coordenadas e os horários da loja.');
  const content = writableContent();
  Object.defineProperty(content.stores, store.id, { value: JSON.parse(JSON.stringify(store)), enumerable: true, configurable: true, writable: true });
  return persist(content);
}

export function removeStoreOverride(id) {
  const content = writableContent();
  delete content.stores[String(id)];
  return persist(content);
}

export function resetContent() {
  localStorage.removeItem(CONTENT_KEY);
  notify();
}

export function applyStoreOverrides(baseStores) {
  const { stores } = readContent();
  return baseStores.map(base => {
    const changed = Object.hasOwn(stores, String(base.id)) ? stores[String(base.id)] : null;
    return changed?.id === base.id ? { ...base, ...changed, id: base.id, slug: base.slug } : base;
  });
}

export function getContentSummary() {
  const value = readContent();
  return { editedStores: Object.keys(value.stores).length, updatedAt: value.updatedAt };
}
