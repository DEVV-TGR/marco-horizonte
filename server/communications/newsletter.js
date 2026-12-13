// Newsletter com dupla confirmação (double opt-in): inscrição, confirmação e cancelamento.
// Referência histórica ao backend removido: Porta de Communications.subscribe/token_action/unsubscribe_token (backend/communications.py), com os mesmos textos.
//
//   POST /api/newsletter/subscribe { email, consent: true } → subscribers (pending, token só em hash)
//                                                           + e-mail com /newsletter/?action=confirm#token=…
//   POST /api/newsletter/action { action: 'confirm', token }     → active + e-mail de boas-vindas com cancelamento
//   POST /api/newsletter/action { action: 'unsubscribe', token } → unsubscribed + campanhas em fila canceladas
//
// Os tokens vão no FRAGMENTO (#token=…), que o browser nunca envia ao servidor: não chegam aos logs.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readJson } from '../http.js';
import { CommunicationError, emailAddress, field, length } from './fields.js';
import { PRIVACY_VERSION, guard, publicRequest } from './forms.js';
import { dispatchSoon, enqueue, settleCampaigns } from './mail.js';

export const CONSENT = 'Quero receber por e-mail as novidades e o folheto Marco Horizonte. Posso cancelar a qualquer momento.';
const BODY_LIMIT = 64 * 1024;
const CONFIRM_MS = 24 * 3600 * 1000;
// Um pedido repetido dentro de 15 min não gera novo e-mail (nem um subscritor ativo).
const REPEAT_MS = 15 * 60 * 1000;
const INVALID_LINK = 'Esta ligação é inválida ou expirou.';

const tokenHash = value => createHash('sha256').update(value).digest('hex');
// Como o secrets.token_urlsafe(32) do Python: 32 bytes aleatórios em base64url (43 caracteres).
const newToken = () => randomBytes(32).toString('base64url');
const at = ms => ms / 1000;

/** Token de cancelamento estável por subscritor: HMAC-SHA256 (hex) do id com MH_NEWSLETTER_KEY. */
export function unsubscribeToken(config, subscriberId) {
  return createHmac('sha256', config.newsletterKey).update(subscriberId).digest('hex');
}

const link = (config, action, token) => `${config.siteUrl}/newsletter/?action=${action}#token=${token}`;

/**
 * Inscreve (ou reinscreve) e põe em fila o e-mail de confirmação. Uma só instrução decide, com o registo bloqueado,
 * se há novo pedido: nunca para um subscritor ativo nem para um pedido com menos de 15 min (dois pedidos ao mesmo
 * tempo para o mesmo e-mail geram um só e-mail). A resposta é sempre a mesma, para não revelar quem está inscrito.
 */
export async function subscribe(deps, data) {
  const email = emailAddress(field(data, 'email', 254));
  if (data.consent !== true) throw new CommunicationError('É necessário consentimento para receber a newsletter.');
  const now = deps.now();
  const token = newToken();
  const ids = await deps.db.transaction(async tx => {
    const { rows } = await tx.query(
      `INSERT INTO subscribers (id, email, status, token_hash, expires_at, unsubscribe_token_hash, created_at, confirmed_at, withdrawn_at, version, consent)
       VALUES ($1, $2, 'pending', $3, to_timestamp($4::float8), $5, to_timestamp($6::float8), NULL, NULL, $7, $8)
       ON CONFLICT (email) DO UPDATE SET status = 'pending', token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at,
         unsubscribe_token_hash = EXCLUDED.unsubscribe_token_hash, created_at = EXCLUDED.created_at, confirmed_at = NULL,
         withdrawn_at = NULL, version = EXCLUDED.version, consent = EXCLUDED.consent
       WHERE subscribers.status <> 'active' AND subscribers.created_at <= to_timestamp($9::float8)
       RETURNING id`,
      [randomBytes(16).toString('hex'), email, tokenHash(token), at(now + CONFIRM_MS), tokenHash(newToken()), at(now), PRIVACY_VERSION, CONSENT, at(now - REPEAT_MS)]
    );
    if (rows.length === 0) return [];
    const url = link(deps.config, 'confirm', token);
    const ignore = 'Se não fez este pedido, ignore esta mensagem. Não receberá campanhas sem confirmar.';
    return [await enqueue(tx, deps, {
      recipient: email,
      subject: 'Confirme a sua newsletter Marco Horizonte',
      body: `Pediu para receber as novidades e o folheto.\n\nConfirme a inscrição nas próximas 24 horas:\n${url}\n\n${ignore}`,
      html: {
        title: 'Confirme a sua inscrição',
        body: 'Pediu para receber as novidades e o folheto.\n\nConfirme a inscrição nas próximas 24 horas:',
        button: { label: 'Confirmar inscrição', url },
        after: ignore,
        fallback: url,
        hero: 'banner'
      },
      subscriberId: rows[0].id
    })];
  });
  dispatchSoon(deps, ids);
}

async function confirm(deps, token) {
  const now = deps.now();
  const ids = await deps.db.transaction(async tx => {
    // FOR UPDATE: duas confirmações ao mesmo tempo → a segunda já vê o subscritor ativo e falha.
    const { rows } = await tx.query(
      "SELECT id, email FROM subscribers WHERE token_hash = $1 AND status = 'pending' AND expires_at > to_timestamp($2::float8) FOR UPDATE",
      [tokenHash(token), at(now)]
    );
    if (rows.length === 0) throw new CommunicationError('A confirmação expirou ou já foi utilizada. Pode voltar a inscrever-se.');
    const { id, email } = rows[0];
    const unsubscribe = unsubscribeToken(deps.config, id);
    await tx.query(
      "UPDATE subscribers SET status = 'active', confirmed_at = to_timestamp($2::float8), token_hash = NULL, unsubscribe_token_hash = $3 WHERE id = $1",
      [id, at(now), tokenHash(unsubscribe)]
    );
    const cancelUrl = link(deps.config, 'unsubscribe', unsubscribe);
    return [await enqueue(tx, deps, {
      recipient: email,
      subject: 'Bem-vindo ao nosso horizonte',
      body: `A sua inscrição está confirmada.\n\nPode cancelar a qualquer momento:\n${cancelUrl}`,
      html: {
        title: 'Bem-vindo ao nosso horizonte',
        body: 'A sua inscrição está confirmada.',
        footer: { note: 'Pode cancelar a qualquer momento.', link: { label: 'Cancelar subscrição', url: cancelUrl } },
        hero: 'banner'
      },
      subscriberId: id
    })];
  });
  dispatchSoon(deps, ids);
  return 'Inscrição confirmada. Bem-vindo ao nosso horizonte!';
}

async function unsubscribe(deps, token) {
  const now = deps.now();
  await deps.db.transaction(async tx => {
    const { rows } = await tx.query('SELECT id FROM subscribers WHERE unsubscribe_token_hash = $1 FOR UPDATE', [tokenHash(token)]);
    if (rows.length === 0) throw new CommunicationError(INVALID_LINK);
    const { id } = rows[0];
    // Só um subscritor ativo muda: cancelar de novo mantém a data do primeiro cancelamento.
    await tx.query("UPDATE subscribers SET status = 'unsubscribed', withdrawn_at = to_timestamp($2::float8) WHERE id = $1 AND status = 'active'", [id, at(now)]);
    const { rows: cancelled } = await tx.query(
      "UPDATE mail SET state = 'cancelled', mime = NULL WHERE subscriber_id = $1 AND campaign_id IS NOT NULL AND state IN ('queued', 'local') RETURNING campaign_id",
      [id]
    );
    // Se era o último destinatário em fila, a campanha fecha já (não fica em fila para sempre).
    await settleCampaigns(tx, [...new Set(cancelled.map(row => row.campaign_id))]);
  });
  return 'Subscrição cancelada. Deixará de receber a newsletter.';
}

/** Confirmar ou cancelar a partir da ligação do e-mail. Devolve a mensagem para o visitante. */
export function tokenAction(deps, action, token) {
  if (!['confirm', 'unsubscribe'].includes(action) || typeof token !== 'string' || length(token) < 20 || length(token) > 100) {
    throw new CommunicationError(INVALID_LINK);
  }
  return action === 'confirm' ? confirm(deps, token) : unsubscribe(deps, token);
}

function subscribeRoute(request, deps) {
  return publicRequest(async () => {
    const data = await readJson(request, BODY_LIMIT, deps.config);
    await guard(request, deps, data);
    await subscribe(deps, data);
    const local = deps.config.mail.mode === 'local';
    return {
      message: local
        ? 'Inscrição de teste registada. A confirmação está na caixa de saída local do painel; não foi enviado e-mail.'
        : 'Se necessário, será enviada uma ligação de confirmação. Verifique o seu e-mail.',
      testMode: local
    };
  });
}

function actionRoute(request, deps) {
  return publicRequest(async () => {
    const data = await readJson(request, BODY_LIMIT, deps.config);
    // Cancelar é sempre possível, mesmo com os formulários fechados (como no Python).
    await guard(request, deps, data, { requiresReady: data.action !== 'unsubscribe' });
    return { message: await tokenAction(deps, data.action, data.token) };
  });
}

export const newsletterRoutes = [
  ['POST', '/api/newsletter/subscribe', subscribeRoute],
  ['POST', '/api/newsletter/action', actionRoute]
];
