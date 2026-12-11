// Apenas leitura, sem sessão nem bypass automático. Aceita um bypass já autorizado e fornecido externamente.
import { pathToFileURL } from 'node:url';

// Só estas mensagens controladas podem ser mostradas; fetch/Headers podem incluir segredos.
class SmokeError extends Error {}

const security = {
  'x-content-type-options': value => value === 'nosniff',
  'x-frame-options': value => value?.toUpperCase() === 'DENY',
  'content-security-policy': value => /(?:^|;)\s*frame-ancestors\s+'none'\s*(?:;|$)/i.test(value ?? ''),
  'referrer-policy': value => value === 'strict-origin-when-cross-origin'
};
const privatePaths = ['/api/auth/session', '/api/content', '/api/flyer', '/js/panel.js', '/js/content-client.js', '/js/panel-pdf-preview.js', '/js/panel-communications.js', '/css/panel.css', '/css/panel-communications.css'];

/** O tipo MIME sem parâmetros (`text/html; charset=utf-8` → `text/html`), em minúsculas. */
const mime = response => (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
/** `no-store` como diretiva própria do Cache-Control, não como pedaço de outro valor. */
const noStore = response => (response.headers.get('cache-control') ?? '').split(',').some(directive => directive.trim().toLowerCase() === 'no-store');

function origin(input) {
  let url;
  try { url = new URL(input); } catch { throw new SmokeError('Indique uma origem HTTPS válida.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new SmokeError('Use só a origem HTTPS, sem credenciais, caminho, query ou fragmento (HTTP apenas em localhost).');
  }
  return url.origin;
}

async function json(response) {
  if (mime(response) !== 'application/json') throw new SmokeError('Content-Type não é JSON.');
  try { return await response.json(); } catch { throw new SmokeError('JSON inválido.'); }
}

/** Cada resultado é autónomo; uma falha não impede verificar os restantes caminhos. */
export async function runSmoke(input, { bypassSecret } = {}) {
  const base = origin(input);
  const checks = [
    ['/', async response => {
      if (response.status !== 200) throw new SmokeError(`Esperado 200; recebido ${response.status}.`);
      for (const [name, valid] of Object.entries(security)) if (!valid(response.headers.get(name))) throw new SmokeError(`Cabeçalho ausente ou inesperado: ${name}.`);
      if (mime(response) !== 'text/html') throw new SmokeError('A página não é HTML.');
    }],
    ['/api/saude', async response => {
      if (response.status !== 200 || (await json(response)).ok !== true) throw new SmokeError('Saúde não confirmou ok=true com HTTP 200.');
    }],
    ...['lojas', 'folheto', 'config', 'legal'].map(name => [`/data/${name}.json`, async response => {
      if (response.status !== 200) throw new SmokeError(`Esperado 200; recebido ${response.status}.`);
      const data = await json(response);
      if (name === 'lojas') {
        if (!Array.isArray(data) || data.length !== 9 || data.some(store => !store?.id || !store.slug || !store.nome) || new Set(data.map(store => store.id)).size !== 9) throw new SmokeError('Esperadas nove lojas identificadas e distintas.');
      } else if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length || data.error) throw new SmokeError('Esperado um objeto público não vazio.');
    }]),
    ['/painel/', async response => {
      const destination = new URL(response.headers.get('location') ?? '/', base);
      if (response.status !== 303 || destination.origin !== base || destination.pathname !== '/login/' || destination.searchParams.get('next') !== '/painel/') throw new SmokeError('Esperado 303 para login na mesma origem com next=/painel/.');
      if (!noStore(response)) throw new SmokeError('Redirecionamento sem no-store.');
    }],
    ['/api/xpto', async response => {
      if (response.status !== 404 || (await json(response)).error !== 'Pedido indisponível.') throw new SmokeError('Rota desconhecida não devolveu o erro 404 esperado.');
    }],
    ...privatePaths.map(path => [path, async response => {
      if (response.status !== 401) throw new SmokeError(`Recurso privado: esperado 401; recebido ${response.status}.`);
      if (!noStore(response)) throw new SmokeError('Recurso privado sem no-store.');
      const body = await json(response);
      const expected = path === '/api/auth/session' ? { authenticated: false } : { error: 'É necessário iniciar sessão.' };
      if (JSON.stringify(body) !== JSON.stringify(expected)) throw new SmokeError('O 401 não contém a resposta de autenticação esperada da aplicação.');
    }])
  ];
  const results = [];
  for (const [path, check] of checks) {
    let response;
    try {
      response = await fetch(new URL(path, base), { method: 'GET', redirect: 'manual', headers: bypassSecret ? { 'x-vercel-protection-bypass': bypassSecret } : {}, signal: AbortSignal.timeout(15_000) });
      const location = response.headers.get('location');
      if (location && new URL(location, base).hostname === 'vercel.com') throw new SmokeError('Bloqueado pela proteção da Vercel; aplicação não verificada.');
      await check(response);
      results.push({ path, ok: true, status: response.status });
    } catch (error) {
      const detail = error instanceof SmokeError ? error.message : 'Falha de ligação (DNS, TLS, rede ou cabeçalhos).';
      results.push({ path, ok: false, status: response?.status ?? null, detail });
    } finally { await response?.body?.cancel().catch(() => {}); }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new SmokeError('Uso: node scripts/smoke.mjs https://<preview>');
    const results = await runSmoke(process.argv[2], { bypassSecret: process.env.VERCEL_AUTOMATION_BYPASS_SECRET });
    for (const result of results) console.log(`${result.ok ? 'OK' : 'FALHA'} ${result.path} (${result.status ?? 'sem resposta'})${result.detail ? ` — ${result.detail}` : ''}`);
    const passed = results.filter(result => result.ok).length;
    console.log(`${passed}/${results.length} verificações aprovadas. Apenas leitura; sem sessão.`);
    process.exitCode = passed === results.length ? 0 : 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
