// Blob stores do projeto: `privado` (CV, só leitura pelo servidor) e `publico` (snapshot e folheto).
// Cada store fixa o seu token e o seu tipo de acesso: quem chama nunca os escolhe, por isso um ficheiro
// do store privado nunca pode ser gravado como público, nem com o token do outro store.
import * as vercelBlob from '@vercel/blob';

/**
 * @typedef {{ url: string, pathname: string }} PutResult
 * @typedef {{ stream: ReadableStream<Uint8Array>, contentType: string, size: number, url: string }} GetResult
 * @typedef {{
 *   put(pathname: string, body: string | Buffer | ReadableStream, options?: { contentType?: string, allowOverwrite?: boolean, cacheControlMaxAge?: number }): Promise<PutResult>,
 *   get(pathname: string): Promise<GetResult | null>,
 *   del(pathnameOrUrl: string | string[]): Promise<void>,
 *   list(prefix?: string): Promise<Array<{ pathname: string, url: string, size: number, uploadedAt: Date }>>
 * }} BlobStore
 * @typedef {{ privado: BlobStore, publico: BlobStore }} BlobStores
 */

function createStore(access, token, sdk) {
  return {
    async put(pathname, body, { contentType, allowOverwrite = false, cacheControlMaxAge } = {}) {
      const options = { access, token, addRandomSuffix: false, allowOverwrite, contentType };
      if (cacheControlMaxAge !== undefined) options.cacheControlMaxAge = cacheControlMaxAge;
      const result = await sdk.put(pathname, body, options);
      return { url: result.url, pathname: result.pathname };
    },
    async get(pathname) {
      // useCache: false lê sempre a versão mais recente, sem a cache do Blob; a cache fica na CDN da Vercel.
      const result = await sdk.get(pathname, { access, token, useCache: false });
      if (!result || result.statusCode !== 200) return null;
      return { stream: result.stream, contentType: result.blob.contentType, size: result.blob.size, url: result.blob.url };
    },
    async del(pathnameOrUrl) {
      await sdk.del(pathnameOrUrl, { token });
    },
    async list(prefix = '') {
      const all = [];
      let cursor;
      do {
        const page = await sdk.list({ token, prefix, cursor, limit: 1000 });
        all.push(...page.blobs.map(({ pathname, url, size, uploadedAt }) => ({ pathname, url, size, uploadedAt })));
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return all;
    }
  };
}

/** @returns {BlobStores} `sdk` só muda nos testes. */
export function createBlobStores(config, sdk = vercelBlob) {
  return {
    privado: createStore('private', config.blob.privadoToken, sdk),
    publico: createStore('public', config.blob.publicoToken, sdk)
  };
}
