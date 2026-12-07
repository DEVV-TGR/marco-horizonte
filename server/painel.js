// Painel protegido: HTML, JS e CSS vivem em `privado/` e só saem daqui com sessão válida.
import { readFile } from 'node:fs/promises';
import { sessionFromRequest } from './auth.js';
import { expiredCookie, json } from './http.js';

// Relativo a este ficheiro (e não ao diretório de trabalho): na Vercel o `includeFiles` do vercel.json
// copia `privado/**` para a mesma posição relativa à função, por isso `../privado/` resolve em ambos os sítios.
const PRIVADO = new URL('../privado/', import.meta.url);

const HTML = 'text/html; charset=utf-8';
const JS = 'text/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';

/** Mapa fixo recurso → tipo. Nenhum caminho de ficheiro é construído a partir do pedido. */
const RESOURCES = new Map([
  ['painel/index.html', HTML],
  ['js/panel.js', JS],
  ['js/content-client.js', JS],
  ['js/panel-pdf-preview.js', JS],
  ['js/panel-communications.js', JS],
  ['css/panel.css', CSS],
  ['css/panel-communications.css', CSS]
]);

const LOGIN_REDIRECT = '/login/?next=%2Fpainel%2F';
const NEEDS_LOGIN = 'É necessário iniciar sessão.';

/** Mesma normalização do Python (`request_path` + `resource_name`): descodifica, recusa o estranho e devolve a chave do mapa ou null. */
export function painelResource(pathname) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!path.startsWith('/') || path.includes('\\') || /[\u0000-\u001f\u007f]/.test(path)) return null;
  const parts = path.split('/');
  if (parts.slice(1, -1).some(part => part === '')) return null;
  let relative = path.slice(1);
  if (path.endsWith('/') || relative === 'painel') relative = `${relative.replace(/\/$/, '')}/index.html`;
  return RESOURCES.has(relative) ? relative : null;
}

/** Padrão de rota (função): encaixa só nos 7 recursos do painel. */
export const isPainelPath = pathname => (painelResource(pathname) ? {} : null);

export async function servePainel(request, deps) {
  const resource = painelResource(new URL(request.url).pathname);
  if (!resource) return json(404, { error: 'Pedido indisponível.' });
  const session = await sessionFromRequest(request, deps);
  if (!session) {
    const cookie = expiredCookie(deps.config);
    if (resource.startsWith('painel/')) {
      return new Response(null, { status: 303, headers: { Location: LOGIN_REDIRECT, 'Cache-Control': 'no-store', 'Set-Cookie': cookie } });
    }
    return json(401, { error: NEEDS_LOGIN }, { cookie });
  }
  const body = await readFile(new URL(resource, PRIVADO));
  return new Response(body, { status: 200, headers: { 'Content-Type': RESOURCES.get(resource), 'Content-Length': String(body.byteLength), 'Cache-Control': 'no-store' } });
}

export const painelRoutes = [['GET', isPainelPath, servePainel]];
