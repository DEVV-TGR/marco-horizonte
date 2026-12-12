// Blob em memória com a mesma interface de createBlobStores (server/blob.js): { privado, publico }.
// Cada store guarda o corpo, o tipo e as opções de cada put, e permite simular falhas.
// `now` (ms) dá a data de cada ficheiro (`uploadedAt`, como no list() do @vercel/blob), para as limpezas do cron.

function createStore(access, now) {
  const files = new Map();
  const store = {
    access,
    files,
    calls: [],
    /** Nome da operação que lança na próxima chamada ('put', 'get', 'del', 'list'), ou null. */
    failNext: null,
    maybeFail(operation) {
      store.calls.push(operation);
      if (store.failNext === operation) {
        store.failNext = null;
        throw new Error(`falha simulada no ${operation}`);
      }
    },
    async put(pathname, body, options = {}) {
      store.maybeFail('put');
      if (files.has(pathname) && !options.allowOverwrite) throw new Error('já existe');
      const bytes = typeof body === 'string' ? Buffer.from(body) : Buffer.from(body);
      const url = `https://teste.${access}.blob.vercel-storage.com/${pathname}`;
      files.set(pathname, { body: bytes, contentType: options.contentType, options, url, uploadedAt: new Date(now()) });
      return { url, pathname };
    },
    async get(pathname) {
      store.maybeFail('get');
      const file = files.get(pathname);
      if (!file) return null;
      return { stream: new Response(file.body).body, contentType: file.contentType, size: file.body.length, url: file.url };
    },
    async del(pathnames) {
      store.maybeFail('del');
      for (const name of [pathnames].flat()) files.delete(name.replace(/^https:\/\/[^/]+\//, ''));
    },
    async copy(from, toPathname, options = {}) {
      store.maybeFail('copy');
      const source = files.get(from.replace(/^https:\/\/[^/]+\//, ''));
      if (!source) throw new Error('origem inexistente');
      if (files.has(toPathname)) throw new Error('já existe');
      const url = `https://teste.${access}.blob.vercel-storage.com/${toPathname}`;
      files.set(toPathname, { body: source.body, contentType: options.contentType ?? source.contentType, options, url, uploadedAt: new Date(now()) });
      return { url, pathname: toPathname };
    },
    has(pathname) {
      return files.has(pathname);
    },
    async list(prefix = '') {
      store.maybeFail('list');
      return [...files.entries()].filter(([name]) => name.startsWith(prefix)).map(([pathname, file]) => ({ pathname, url: file.url, size: file.body.length, uploadedAt: file.uploadedAt }));
    },
    /** Auxiliar dos testes: o JSON guardado num caminho, ou undefined. */
    json(pathname) {
      const file = files.get(pathname);
      return file ? JSON.parse(file.body.toString('utf8')) : undefined;
    }
  };
  return store;
}

export function createFakeBlob({ now = () => Date.now() } = {}) {
  const publico = createStore('public', now);
  // Só o store público emite tokens de envio direto do browser (folheto).
  publico.tokens = [];
  publico.clientToken = async (pathname, options) => {
    publico.maybeFail('clientToken');
    publico.tokens.push({ pathname, ...options });
    return `vercel_blob_client_teste_${Buffer.from(pathname).toString('base64url')}`;
  };
  return { privado: createStore('private', now), publico };
}

/** CDN falsa: regista as etiquetas acrescentadas às respostas e as purgas pedidas. */
export function createFakeCdn() {
  const cdn = {
    tags: [],
    purged: [],
    failNext: false,
    async addTag(tag) { cdn.tags.push(tag); },
    async purgeTag(tag) {
      if (cdn.failNext) {
        cdn.failNext = false;
        throw new Error('falha simulada na purga');
      }
      cdn.purged.push(tag);
    }
  };
  return cdn;
}
