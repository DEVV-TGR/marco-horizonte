// Blob stores do projeto: `privado` (CV e snapshot, só lidos pela função) e `publico` (PDF do folheto).
// Cada store fixa o seu token e o seu tipo de acesso: quem chama nunca os escolhe, por isso um ficheiro
// do store privado nunca pode ser gravado como público, nem com o token do outro store.
import * as vercelBlob from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';

/**
 * @typedef {{ url: string, pathname: string }} PutResult
 * @typedef {{ stream: ReadableStream<Uint8Array>, contentType: string, size: number, url: string }} GetResult
 * @typedef {{
 *   put(pathname: string, body: string | Buffer | ReadableStream, options?: { contentType?: string, allowOverwrite?: boolean, cacheControlMaxAge?: number }): Promise<PutResult>,
 *   get(pathname: string): Promise<GetResult | null>,
 *   del(pathnameOrUrl: string | string[], options?: { abortSignal?: AbortSignal }): Promise<void>,
 *   copy(from: string, toPathname: string, options?: { contentType?: string }): Promise<PutResult>,
 *   list(prefix?: string): Promise<Array<{ pathname: string, url: string, size: number, uploadedAt: Date }>>
 * }} BlobStore
 * @typedef {{ privado: BlobStore, publico: BlobStore & {
 *   clientToken(pathname: string, options: { allowedContentTypes: string[], maximumSizeInBytes: number, validUntil: number }): Promise<string>
 * } }} BlobStores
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
    async del(pathnameOrUrl, { abortSignal } = {}) {
      await sdk.del(pathnameOrUrl, { token, ...(abortSignal ? { abortSignal } : {}) });
    },
    // Cópia feita pelo próprio Blob (o PDF não passa pela função). Nunca sobrescreve.
    async copy(from, toPathname, { contentType } = {}) {
      const result = await sdk.copy(from, toPathname, { access, token, contentType, addRandomSuffix: false, allowOverwrite: false });
      return { url: result.url, pathname: result.pathname };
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

/** @returns {BlobStores} `sdk` e `generateToken` só mudam nos testes. */
export function createBlobStores(config, sdk = vercelBlob, generateToken = generateClientTokenFromReadWriteToken) {
  const publico = createStore('public', config.blob.publicoToken, sdk);
  // Envio direto do browser (decisão D7): token de cliente para UM caminho, com tipo e tamanho fixados pelo servidor.
  // Só o store público o tem: o privado (CV) nunca recebe ficheiros diretamente do browser.
  // Sem onUploadCompleted: a proteção das previews bloquearia o aviso da Vercel; o servidor valida no PUT /api/flyer.
  publico.clientToken = (pathname, { allowedContentTypes, maximumSizeInBytes, validUntil }) => generateToken({
    token: config.blob.publicoToken, pathname, allowedContentTypes, maximumSizeInBytes, validUntil, addRandomSuffix: false, allowOverwrite: false
  });
  return { privado: createStore('private', config.blob.privadoToken, sdk), publico };
}
