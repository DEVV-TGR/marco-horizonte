// Autenticação: registos de palavra-passe (PBKDF2), sessões em Postgres e as rotas /api/auth/*.
import { createHash, pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { COOKIE_NAME, SESSION_SECONDS, clientKey, expiredCookie, json, readJson, sessionCookie } from './http.js';
import { clear, hit } from './rate-limit.js';

const pbkdf2Async = promisify(pbkdf2);

export const PASSWORD_ITERATIONS = 600_000;
const MAX_ITERATIONS = 2_000_000;
const LOGIN_BUCKET = 'login';
const LOGIN_MAX = 5;
const LOGIN_WINDOW_SECONDS = 60;
const BODY_LIMIT = 4096;
export const PASSWORD_MAX_LENGTH = 512;

/** Caracteres como o len() do Python (pontos de código), não unidades UTF-16: um emoji conta 1. */
export function characterCount(value) {
  return [...value].length;
}

const BAD_CREDENTIALS = 'O utilizador ou a palavra-passe não estão corretos.';
const NEEDS_LOGIN = 'É necessário iniciar sessão.';

// Hash falso para contas inexistentes ou inativas: o custo é o mesmo e o resultado é sempre falso.
const DUMMY = { iterations: PASSWORD_ITERATIONS, salt: Buffer.alloc(32, 7), hash: Buffer.alloc(32) };

/** Novo registo `pbkdf2_sha256$<iterações>$<salt_hex>$<hash_hex>`, sempre com 600 000 iterações. */
export async function passwordRecord(password) {
  const salt = randomBytes(32);
  const derived = await pbkdf2Async(Buffer.from(password, 'utf8'), salt, PASSWORD_ITERATIONS, 32, 'sha256');
  return `pbkdf2_sha256$${PASSWORD_ITERATIONS}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/** Devolve {iterations, salt, hash} ou null se o registo for inválido (mesmos limites do Python). */
export function parsePasswordRecord(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return null;
  const [, iterationsText, saltHex, hashHex] = parts;
  if (!/^\d+$/.test(iterationsText) || !/^([0-9a-fA-F]{2})*$/.test(saltHex) || !/^([0-9a-fA-F]{2})*$/.test(hashHex)) return null;
  const iterations = Number(iterationsText);
  const salt = Buffer.from(saltHex, 'hex');
  const hash = Buffer.from(hashHex, 'hex');
  if (!(iterations >= PASSWORD_ITERATIONS && iterations <= MAX_ITERATIONS)) return null;
  if (salt.length < 16 || salt.length > 64 || hash.length !== 32) return null;
  return { iterations, salt, hash };
}

/** Com registo nulo ou inválido calcula na mesma um hash falso e devolve false. */
export async function verifyPassword(record, password) {
  const parsed = (record === null ? null : parsePasswordRecord(record)) ?? DUMMY;
  const derived = await pbkdf2Async(Buffer.from(password, 'utf8'), parsed.salt, parsed.iterations, 32, 'sha256');
  return timingSafeEqual(derived, parsed.hash) && parsed !== DUMMY;
}

/** O destino depois do login é sempre o painel: nunca se aceita URL vindo do pedido. */
export function safePanelRedirect() {
  return '/painel/';
}

const hashToken = token => createHash('sha256').update(token).digest('hex');

/**
 * Cria a sessão (8 h) e devolve o token, ou null se a conta não estiver disponível; a base de dados guarda só o SHA-256.
 * `passwordHash` opcional: só cria a sessão se a conta ainda tiver exatamente esse hash.
 */
export async function createSession(db, email, now, passwordHash) {
  const token = randomBytes(32).toString('base64url');
  const { rows } = await db.query(
    `INSERT INTO sessions (token_hash, email, account_version, expires_at, created_at)
     SELECT $1, email, password_hash, to_timestamp(($3::float8 + $4::float8 * 1000) / 1000.0), to_timestamp($3::float8 / 1000.0)
     FROM accounts WHERE email = $2 AND active AND ($5::text IS NULL OR password_hash = $5::text)
     RETURNING token_hash`,
    [hashToken(token), email, now, SESSION_SECONDS, passwordHash ?? null]
  );
  return rows.length === 0 ? null : token;
}

/** `expires` em milissegundos epoch. Inválida se expirada, conta inexistente/inativa ou palavra-passe alterada. */
export async function getSession(db, token, now) {
  if (typeof token !== 'string' || token === '') return null;
  const { rows } = await db.query(
    `SELECT s.email, (extract(epoch from s.expires_at) * 1000)::float8 AS expires
     FROM sessions s JOIN accounts a ON a.email = s.email
     WHERE s.token_hash = $1 AND s.expires_at > to_timestamp($2::float8 / 1000.0) AND a.active AND a.password_hash = s.account_version`,
    [hashToken(token), now]
  );
  return rows.length === 0 ? null : { email: rows[0].email, expires: Math.round(rows[0].expires) };
}

export async function endSession(db, token) {
  if (typeof token !== 'string' || token === '') return;
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

export function sessionToken(request) {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === COOKIE_NAME) return part.slice(index + 1).trim() || null;
  }
  return null;
}

/** Sessão do pedido ou null. Reutilizável por quem precisa de responder de outra forma (ex.: 303 no painel). */
export async function sessionFromRequest(request, deps) {
  return getSession(deps.db, sessionToken(request), deps.now());
}

/** Sessão do pedido ou uma resposta 401 JSON que também expira o cookie. */
export async function requireSession(request, deps) {
  const session = await sessionFromRequest(request, deps);
  if (session) return session;
  return json(401, { error: NEEDS_LOGIN }, { cookie: expiredCookie(deps.config) });
}

async function login(request, { config, db, now }) {
  const payload = await readJson(request, BODY_LIMIT, config);
  const key = clientKey(request, config);
  // As tentativas contam-se por IP ANTES de verificar as credenciais.
  const retryAfter = await hit(db, LOGIN_BUCKET, key, { max: LOGIN_MAX, windowSeconds: LOGIN_WINDOW_SECONDS, now: now() });
  if (retryAfter) return json(429, { error: 'Demasiadas tentativas. Aguarde um minuto e tente novamente.' }, { retryAfter });
  const { email, password } = payload;
  const valid = typeof email === 'string' && typeof password === 'string' && email.isWellFormed() && password.isWellFormed()
    && characterCount(email) <= 254 && characterCount(password) <= PASSWORD_MAX_LENGTH;
  let account = null;
  const normalized = valid ? email.trim().toLowerCase() : '';
  if (valid) {
    const { rows } = await db.query('SELECT password_hash, active FROM accounts WHERE email = $1', [normalized]);
    if (rows.length > 0 && rows[0].active) account = rows[0];
  }
  // Conta inexistente ou inativa, e campos inválidos: custo igual, resposta igual.
  const ok = await verifyPassword(account?.password_hash ?? null, valid ? password : '');
  if (!valid || !ok) return json(401, { error: BAD_CREDENTIALS });
  // Numa só transação, depois do PBKDF2: criar a sessão nova, apagar a anterior deste navegador (rotação)
  // e recomeçar o contador deste IP. Se alguma falhar, nada muda e o erro propaga-se (500).
  const token = await db.transaction(async tx => {
    const created = await createSession(tx, normalized, now(), account.password_hash);
    if (created === null) return null;
    await endSession(tx, sessionToken(request));
    await clear(tx, LOGIN_BUCKET, key);
    return created;
  });
  // null: conta desativada ou palavra-passe alterada entre a verificação e a sessão.
  if (token === null) return json(401, { error: BAD_CREDENTIALS });
  return json(200, { authenticated: true, redirect: safePanelRedirect(payload.next) }, { cookie: sessionCookie(token, config) });
}

async function logout(request, { config, db }) {
  await readJson(request, BODY_LIMIT, config);
  await endSession(db, sessionToken(request));
  return json(200, { authenticated: false }, { cookie: expiredCookie(config) });
}

async function session(request, deps) {
  const found = await sessionFromRequest(request, deps);
  if (!found) return json(401, { authenticated: false }, { cookie: expiredCookie(deps.config) });
  return json(200, { authenticated: true, email: found.email, expiresAt: found.expires, contentMode: 'server' });
}

export const authRoutes = [
  ['POST', '/api/auth/login', login],
  ['POST', '/api/auth/logout', logout],
  ['GET', '/api/auth/session', session]
];
