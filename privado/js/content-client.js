import * as localContent from './content-store.js?v=20261014-r2';
import * as localFlyer from './flyer-store.js?v=20261014-r2';

const metadata = flyer => ({ titulo: flyer.titulo, inicio: flyer.inicio, fim: flyer.fim, nomeFicheiro: flyer.nomeFicheiro, paginas: flyer.paginas });

async function request(path, { method = 'GET', body, signal } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, 45000);
  try {
    const response = await fetch(path, {
      method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    let json;
    try { json = await response.json(); } catch { throw new Error('O servidor não devolveu uma resposta válida. Tente novamente.'); }
    if (!response.ok) { const error = new Error(json.error || 'Não foi possível guardar os conteúdos.'); error.status = response.status; throw error; }
    return json;
  } catch (error) {
    if (signal?.aborted || error.status) throw error;
    if (controller.signal.aborted) throw new Error('O pedido demorou demasiado. Verifique a ligação e tente novamente.');
    if (error instanceof TypeError) throw new Error('Não foi possível contactar o servidor. Verifique a ligação e tente novamente.');
    throw error;
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
}

async function pdfBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 32768) binary += String.fromCharCode(...bytes.subarray(index, index + 32768));
  return btoa(binary);
}

/** The demo stays local; shared mode routes each mutation through authentication. */
export function createContentClient(mode, baseStores, { signal } = {}) {
  const shared = mode === 'server';
  let snapshot = { stores: {}, updatedAt: null };
  const api = (path, options = {}) => request(path, { ...options, signal });
  const readContent = () => shared ? { version: 1, ...snapshot } : localContent.readContent();
  const summary = () => { const value = readContent(); return { editedStores: Object.keys(value.stores).length, updatedAt: value.updatedAt }; };
  async function loadStores() {
    if (!shared) return localContent.applyStoreOverrides(baseStores);
    // A data da última gravação vai no URL: para a CDN é um endereço novo, por isso logo depois de guardar
    // nunca devolve a cópia anterior (a limpeza da cache demora uma fração de segundo a chegar).
    const value = await api('/api/content');
    if (value.mode !== 'server' || !Array.isArray(value.stores)) throw new Error('Não foi possível ler as lojas do servidor.');
    const response = await fetch(`/data/lojas.json?v=${encodeURIComponent(value.updatedAt ?? 'base')}`, { credentials: 'same-origin', cache: 'no-store', signal });
    if (!response.ok) throw new Error('Não foi possível ler as lojas do servidor.');
    snapshot = { stores: Object.fromEntries(value.stores.map(store => [store.id, store])), updatedAt: value.updatedAt };
    return response.json();
  }
  async function readFlyer() {
    if (!shared) return localFlyer.readFlyer();
    const { flyer } = await api('/api/flyer');
    if (!flyer) return null;
    const response = await fetch(`/${flyer.caminho.replace(/^\//, '')}`, { credentials: 'same-origin', cache: 'no-store', signal });
    if (!response.ok) throw new Error('Não foi possível ler o PDF guardado no servidor.');
    return { ...flyer, blob: await response.blob() };
  }
  async function saveFlyer(value) {
    if (!shared) { await localFlyer.saveFlyer(value); return value; }
    const { flyer } = await api('/api/flyer', { method: 'PUT', body: { flyer: metadata(value), pdfBase64: await pdfBase64(value.blob) } });
    return { ...flyer, blob: value.blob };
  }
  async function prepareLocalImport() {
    const diagnostics = localContent.getContentDiagnostics();
    if (['invalid', 'unavailable', 'partial'].includes(diagnostics.state)) throw new Error(diagnostics.message);
    const flyer = await localFlyer.readFlyer();
    return { stores: Object.values(localContent.readContent().stores), flyer: flyer || null };
  }
  async function importLocal(value) {
    if (!shared) throw new Error('A importação exige armazenamento partilhado no servidor.');
    await api('/api/content/import', { method: 'POST', body: {
      stores: value.stores, flyer: value.flyer ? metadata(value.flyer) : null,
      ...(value.flyer ? { pdfBase64: await pdfBase64(value.flyer.blob) } : {})
    } });
  }
  return {
    shared, readContent, summary, loadStores, readFlyer, saveFlyer, prepareLocalImport, importLocal,
    saveStore: store => shared ? api('/api/content', { method: 'PUT', body: { store } }) : Promise.resolve(localContent.saveStore(store)),
    removeStore: id => shared ? api('/api/content', { method: 'DELETE', body: { id } }) : Promise.resolve(localContent.removeStoreOverride(id)),
    resetFlyer: () => shared ? api('/api/flyer', { method: 'DELETE', body: {} }) : localFlyer.resetFlyer(),
    resetAll: async () => {
      if (shared) await api('/api/content/import', { method: 'POST', body: { stores: [], flyer: null } });
      else { localContent.resetContent(); await localFlyer.resetFlyer(); }
    }
  };
}
