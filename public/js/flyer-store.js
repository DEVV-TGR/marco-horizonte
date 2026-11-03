const databaseName = 'marco-horizonte';
const storageError = cause => {
  const message = cause?.name === 'QuotaExceededError' ? 'O navegador ficou sem espaço. O folheto anterior foi conservado.'
    : 'Não foi possível aceder ao armazenamento deste navegador. Verifique se permite guardar dados deste site.';
  const error = new Error(message, { cause });
  error.name = cause?.name || 'StorageError';
  return error;
};

function validFlyer(value) {
  const date = text => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) && Number.isFinite(Date.parse(`${text}T12:00:00Z`)) && new Date(`${text}T12:00:00Z`).toISOString().slice(0, 10) === text;
  return value && typeof value === 'object' && !Array.isArray(value) && value.blob instanceof Blob && value.blob.size > 0 && value.blob.size <= 30 * 1024 * 1024
    && typeof value.titulo === 'string' && !!value.titulo.trim() && date(value.inicio) && date(value.fim) && value.inicio <= value.fim
    && (value.paginas === undefined || (Number.isInteger(value.paginas) && value.paginas > 0 && value.paginas <= 40));
}

function validate(value) {
  if (!validFlyer(value)) throw new Error('O folheto local tem dados inválidos. O ficheiro foi conservado; exporte uma cópia antes de o substituir.');
  return value;
}

async function openDatabase(create) {
  if (!globalThis.indexedDB) throw storageError();
  // A public read must not create an empty database for a first-time visitor.
  if (!create && typeof indexedDB.databases === 'function') {
    try { if (!(await indexedDB.databases()).some(database => database.name === databaseName)) return null; } catch { /* Older engines can still perform a non-creating open below. */ }
  }
  return new Promise((resolve, reject) => {
    let request, blocked = false, missing = false;
    try { request = indexedDB.open(databaseName, 1); } catch (error) { reject(storageError(error)); return; }
    request.onupgradeneeded = () => {
      if (!create) { missing = true; request.transaction.abort(); return; }
      if (!request.result.objectStoreNames.contains('content')) request.result.createObjectStore('content');
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) { database.close(); return; }
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => missing ? resolve(null) : reject(storageError(request.error));
    request.onblocked = () => { blocked = true; reject(new Error('Feche os outros separadores deste site e volte a tentar.')); };
  });
}

async function transaction(mode, action, create = mode === 'readwrite') {
  const database = await openDatabase(create);
  if (!database) return undefined;
  try {
    return await new Promise((resolve, reject) => {
      let tx, request;
      try { tx = database.transaction('content', mode); } catch (error) { reject(storageError(error)); return; }
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(storageError(tx.error));
      tx.onabort = () => reject(storageError(tx.error));
      try { request = action(tx.objectStore('content')); } catch (error) { tx.abort(); reject(storageError(error)); }
    });
  } finally { database.close(); }
}

export const readStoredFlyer = () => transaction('readonly', store => store.get('flyer'));
export const readFlyer = async () => { const value = await readStoredFlyer(); return value == null ? value : validate(value); };
export const saveFlyer = async value => { validate(value); return transaction('readwrite', store => store.put(value, 'flyer')); };
export const resetFlyer = () => transaction('readwrite', store => store.delete('flyer'), false);
