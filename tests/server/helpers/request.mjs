// Auxiliares de teste: pedidos Request e configurações de exemplo (valores de teste óbvios).
export const DATABASE_URL = 'postgres://teste@localhost/teste';
export const KEY = '0'.repeat(64);
// Valores falsos com o prefixo dos tokens reais; nunca chegam a ser usados contra a Vercel.
export const BLOB_TOKENS = { MH_BLOB_PRIVADO_READ_WRITE_TOKEN: 'vercel_blob_rw_privadoteste_x', MH_BLOB_PUBLICO_READ_WRITE_TOKEN: 'vercel_blob_rw_publicoteste_x' };

export const prodEnv = {
  MH_ENV: 'production',
  MH_SITE_URL: 'https://marcohorizonte.pt',
  DATABASE_URL,
  MH_HASH_KEY: KEY,
  MH_NEWSLETTER_KEY: '1'.repeat(64),
  CRON_SECRET: 'c'.repeat(32),
  ...BLOB_TOKENS
};
export const previewEnv = { MH_ENV: 'preview', DATABASE_URL, MH_HASH_KEY: KEY, MH_NEWSLETTER_KEY: '1'.repeat(64), VERCEL_BRANCH_URL: 'mh-git-x.vercel.app', ...BLOB_TOKENS };
export const devEnv = { MH_ENV: 'development', DATABASE_URL, MH_HASH_KEY: KEY, MH_NEWSLETTER_KEY: '1'.repeat(64), ...BLOB_TOKENS };

export function req(method, path, { headers = {}, body } = {}) {
  return new Request(`https://marcohorizonte.pt${path}`, { method, headers, body });
}

export function jsonReq(body, { origin = 'https://marcohorizonte.pt', headers = {}, raw } = {}) {
  const h = { 'content-type': 'application/json', ...headers };
  if (origin) h.origin = origin;
  return req('POST', '/api/x', { headers: h, body: raw ?? JSON.stringify(body) });
}

export function multipartReq({ origin, parts = { nome: 'x' } } = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(parts)) form.append(key, value);
  const headers = origin ? { origin } : {};
  return new Request('https://marcohorizonte.pt/api/careers', { method: 'POST', headers, body: form });
}
