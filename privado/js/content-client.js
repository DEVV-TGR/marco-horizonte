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

// Cópia fixa do @vercel/blob/client (scripts/vendor-blob-client.mjs); só é carregada ao enviar um PDF.
const BLOB_CLIENT = '/assets/vendor/vercel-blob/client.mjs?v=2.9.0';
const MULTIPART_FROM = 8 * 1024 * 1024;
const loadPut = async () => (await import(BLOB_CLIENT)).put;

const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');

/** Dos espaços de folheto (null = vazio), o que o painel resume: em vigor, senão o próximo agendado, senão o último a terminar. */
export function currentFlyer(entries, today) {
  const flyers = entries.filter(Boolean);
  return flyers.find(value => value.inicio <= today && today <= value.fim)
    || flyers.filter(value => value.inicio > today).sort((a, b) => a.inicio.localeCompare(b.inicio))[0]
    || flyers.sort((a, b) => b.fim.localeCompare(a.fim))[0];
}

/** The demo stays local; shared mode routes each mutation through authentication. */
export function createContentClient(mode, baseStores, { signal, putBlob } = {}) {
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
  /** Só os metadados de um espaço no servidor (null = vazio), sem descarregar o PDF. */
  const readFlyerInfo = async id => (await api(`/api/flyer?id=${id}`)).flyer;
  async function readFlyer(id = 1) {
    if (!shared) return localFlyer.readFlyer();
    const { flyer } = await api(id === 1 ? '/api/flyer' : `/api/flyer?id=${id}`);
    if (!flyer) return null;
    const response = await fetch(`/api/flyer/pdf?id=${id}`, { credentials: 'same-origin', cache: 'no-store', signal });
    if (!response.ok) throw new Error('Não foi possível ler o PDF guardado no servidor.');
    return { ...flyer, blob: await response.blob() };
  }
  // Envio direto do browser para o Blob (o PDF não passa pela função): o servidor emite um token só para
  // este caminho em folhetos/pendentes/, e depois valida e publica o PDF no PUT /api/flyer ou na importação.
  async function sendPdf(blob) {
    const pathname = `folhetos/pendentes/${randomHex()}.pdf`;
    const { clientToken } = await api('/api/flyer/upload-token', { method: 'POST', body: {
      type: 'blob.generate-client-token', payload: { pathname, clientPayload: null, multipart: blob.size > MULTIPART_FROM }
    } });
    try {
      const put = putBlob ?? await loadPut();
      await put(pathname, blob, { access: 'public', token: clientToken, contentType: 'application/pdf', multipart: blob.size > MULTIPART_FROM, abortSignal: signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error('Não foi possível enviar o PDF. Verifique a ligação e tente novamente.');
    }
    return pathname;
  }
  async function saveFlyer(value, id = 1) {
    if (!shared) { await localFlyer.saveFlyer(value); return value; }
    const pathname = await sendPdf(value.blob);
    const { flyer } = await api(id === 1 ? '/api/flyer' : `/api/flyer?id=${id}`, { method: 'PUT', body: { flyer: metadata(value), pathname } });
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
      ...(value.flyer ? { pathname: await sendPdf(value.flyer.blob) } : {})
    } });
  }
  return {
    shared, readContent, summary, loadStores, readFlyer, readFlyerInfo, saveFlyer, prepareLocalImport, importLocal,
    saveStore: store => shared ? api('/api/content', { method: 'PUT', body: { store } }) : Promise.resolve(localContent.saveStore(store)),
    removeStore: id => shared ? api('/api/content', { method: 'DELETE', body: { id } }) : Promise.resolve(localContent.removeStoreOverride(id)),
    resetFlyer: (id = 1) => shared ? api(id === 1 ? '/api/flyer' : `/api/flyer?id=${id}`, { method: 'DELETE', body: {} }) : localFlyer.resetFlyer(),
    resetAll: async () => {
      if (shared) await api('/api/content/import', { method: 'POST', body: { stores: [], flyer: null, reset: true } });
      else { localContent.resetContent(); await localFlyer.resetFlyer(); }
    }
  };
}
