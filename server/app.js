// Router: encaminha por método e caminho. As tarefas seguintes acrescentam linhas a `routes`.
import { authRoutes } from './auth.js';
import { HttpError, json } from './http.js';

/**
 * @typedef {(request: Request, deps: object, params: Record<string, string>) => Promise<Response> | Response} Handler
 * Padrões: texto exato, com segmentos `:nome`, ou RegExp (grupos nomeados viram params).
 * @type {Array<[string, string | RegExp, Handler]>}
 */
export const routes = [
  ['GET', '/api/saude', () => json(200, { ok: true })],
  ...authRoutes
];

function match(pattern, pathname) {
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

export async function handle(request, deps, table = routes) {
  if (deps.configError) return json(503, { error: 'Serviço em configuração. Tente mais tarde.' });
  let pathname;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return json(404, { error: 'Pedido indisponível.' });
  }
  for (const [method, pattern, handler] of table) {
    if (method !== request.method) continue;
    let params;
    try {
      params = match(pattern, pathname);
    } catch {
      params = null;
    }
    if (!params) continue;
    const route = `${method} ${pattern}`;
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
