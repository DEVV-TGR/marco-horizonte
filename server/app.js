// Router: encaminha por método e caminho. As tarefas seguintes acrescentam linhas a `routes`.
import { authRoutes } from './auth.js';
import { dashboardRoutes } from './communications/dashboard.js';
import { formRoutes } from './communications/forms.js';
import { newsletterRoutes } from './communications/newsletter.js';
import { contentRoutes } from './content/routes.js';
import { HttpError, json } from './http.js';
import { maintenanceRoutes } from './maintenance.js';
import { painelRoutes } from './painel.js';

/**
 * @typedef {(request: Request, deps: object, params: Record<string, string>) => Promise<Response> | Response} Handler
 * Padrões: texto exato, com segmentos `:nome`, RegExp (grupos nomeados viram params) ou função (pathname → params | null).
 * HEAD usa as rotas GET e devolve só o estado e os cabeçalhos.
 * @type {Array<[string, string | RegExp | ((pathname: string) => Record<string, string> | null), Handler]>}
 */
export const routes = [
  ['GET', '/api/saude', () => json(200, { ok: true })],
  ...authRoutes,
  ...painelRoutes,
  ...contentRoutes,
  ...formRoutes,
  ...newsletterRoutes,
  ...dashboardRoutes,
  ...maintenanceRoutes
];

function match(pattern, pathname) {
  if (typeof pattern === 'function') return pattern(pathname);
  if (pattern instanceof RegExp) {
    const found = pathname.match(pattern);
    return found ? { ...found.groups } : null;
  }
  const wanted = pattern.split('/');
  const actual = pathname.split('/');
  if (wanted.length !== actual.length) return null;
  const params = {};
  for (let i = 0; i < wanted.length; i += 1) {
    if (wanted[i].startsWith(':')) {
      if (actual[i] === '') return null;
      params[wanted[i].slice(1)] = decodeURIComponent(actual[i]);
    } else if (wanted[i] !== actual[i]) return null;
  }
  return params;
}

function fail(route, status, message) {
  // Só o nome da rota e o código: nunca dados do pedido.
  console.error(`[mh] ${route} ${status}`);
  return json(status, { error: message });
}

/** Ponto de entrada. Um HEAD nunca leva corpo, seja qual for a resposta (incluindo 503, 404 e erros). */
export async function handle(request, deps, table = routes) {
  const response = await dispatch(request, deps, table);
  if (request.method !== 'HEAD') return response;
  // O corpo (por exemplo, um stream do Blob) é cancelado para não ficar uma ligação aberta.
  response.body?.cancel().catch(() => {});
  return new Response(null, { status: response.status, headers: response.headers });
}

async function dispatch(request, deps, table) {
  if (deps.configError) return json(503, { error: 'Serviço em configuração. Tente mais tarde.' });
  let pathname;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return json(404, { error: 'Pedido indisponível.' });
  }
  const wanted = request.method === 'HEAD' ? 'GET' : request.method;
  for (const [method, pattern, handler] of table) {
    if (method !== wanted) continue;
    let params;
    try {
      params = match(pattern, pathname);
    } catch {
      params = null;
    }
    if (!params) continue;
    const route = `${method} ${typeof pattern === 'function' ? 'painel' : pattern}`;
    try {
      const response = await handler(request, deps, params);
      if (response.status >= 500) console.error(`[mh] ${route} ${response.status}`);
      return response;
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, { error: error.message });
      return fail(route, 500, 'Não foi possível concluir o pedido. Tente novamente.');
    }
  }
  return json(404, { error: 'Pedido indisponível.' });
}
