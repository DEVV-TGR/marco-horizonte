// Utilitários HTTP partilhados: respostas JSON, leitura limitada do corpo, verificação de origem e cookies.
import { createHmac } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

const FORBIDDEN = 'Pedido não permitido.';
const INVALID = 'Pedido inválido.';
const TOO_LARGE = 'O pedido excede o limite permitido.';
export const COOKIE_NAME = 'mh_panel_session';
export const SESSION_SECONDS = 28800;

export function json(status, payload, { cookie, retryAfter } = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  if (cookie) headers.append('Set-Cookie', cookie);
  if (retryAfter !== undefined) headers.set('Retry-After', String(retryAfter));
  return new Response(JSON.stringify(payload), { status, headers });
}

/**
 * Origem aceite: sem Sec-Fetch-Site cross-site e, se houver Origin, igual a uma origem permitida.
 * Sem Origin só passa quando requireOrigin é falso (clientes JSON sem browser).
 */
export function sameOrigin(request, config, { requireOrigin = false } = {}) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (!origin) return !requireOrigin;
  return config.allowedOrigins.includes(origin);
}

async function readBody(request, limitBytes) {
  const lengths = (request.headers.get('content-length') ?? '').split(',').map(part => part.trim());
  if (lengths.length === 1 && lengths[0] !== '') {
    if (!/^\d+$/.test(lengths[0])) throw new HttpError(400, INVALID);
    if (Number(lengths[0]) > limitBytes) throw new HttpError(413, TOO_LARGE);
  }
  if (!request.body) throw new HttpError(400, INVALID);
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > limitBytes) throw new HttpError(413, TOO_LARGE);
    chunks.push(chunk);
  }
  if (size === 0) throw new HttpError(400, INVALID);
  return Buffer.concat(chunks);
}

function mediaType(request) {
  return (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
}

function rejectNonFinite(raw) {
  // JSON.parse já recusa NaN e Infinity; números que estouram para Infinity (1e999) também.
  const value = JSON.parse(raw);
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (typeof item === 'number' && !Number.isFinite(item)) throw new Error('não finito');
    if (item && typeof item === 'object') stack.push(...Object.values(item));
  }
  return value;
}

function requireConfig(config) {
  // Falha alto: um `config` esquecido não pode desligar a verificação de origem.
  if (!config || !Array.isArray(config.allowedOrigins)) throw new TypeError('config é obrigatório');
}

/** Corpo JSON (objeto) até limitBytes. Exige Content-Type JSON e origem permitida (Origin opcional). */
export async function readJson(request, limitBytes, config, originOptions) {
  requireConfig(config);
  if (mediaType(request) !== 'application/json' || !sameOrigin(request, config, originOptions)) throw new HttpError(403, FORBIDDEN);
  const body = await readBody(request, limitBytes);
  let payload;
  try {
    payload = rejectNonFinite(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    throw new HttpError(400, INVALID);
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new HttpError(400, INVALID);
  return payload;
}

/** Corpo multipart/form-data até limitBytes. Exige Origin presente e permitida. */
export async function readMultipart(request, limitBytes, config) {
  requireConfig(config);
  if (mediaType(request) !== 'multipart/form-data' || !sameOrigin(request, config, { requireOrigin: true })) throw new HttpError(403, FORBIDDEN);
  const body = await readBody(request, limitBytes);
  try {
    return await new Response(body, { headers: { 'content-type': request.headers.get('content-type') } }).formData();
  } catch {
    throw new HttpError(400, INVALID);
  }
}

/** Identificador pseudonimizado do cliente: HMAC-SHA256 (hex) do IP, nunca o IP em claro. */
export function clientKey(request, config) {
  const address = request.headers.get('x-real-ip') ?? 'desconhecido';
  return createHmac('sha256', config.hashKey).update(address).digest('hex');
}

export function sessionCookie(token, config) {
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; SameSite=Lax; Secure`;
}

export function expiredCookie(config) {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure`;
}
