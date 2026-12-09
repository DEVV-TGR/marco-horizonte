// Fila de e-mails: compor e gravar (Tarefa 8). O envio por SMTP (dispatch, limites, estados) é da Tarefa 9.
// O MIME é composto na hora de pôr em fila, como no Python (enqueue), e fica em `mail.mime` até ser enviado.
import { randomBytes } from 'node:crypto';
import MailComposer from 'nodemailer/lib/mail-composer';
import { emailAddress } from './fields.js';

// Valores do Python quando a variável não existe (modo local / testes).
const FALLBACK_FROM = 'Marco Horizonte <teste@localhost>';

/** Rodapé com a identidade do operador, em todos os e-mails (texto do Python). */
export function identity(config) {
  const { name, address, privacyEmail } = config.operator;
  return `${name || 'Marco Horizonte · ambiente de teste'}\n${address || 'Morada do operador por configurar'}\nPrivacidade: ${privacyEmail || 'contactar a equipa da loja'}`;
}

/** Domínio do remetente, para o Message-ID (`Nome <x@dominio>` ou `x@dominio`). */
function senderDomain(from) {
  const address = from.match(/<([^>]*)>\s*$/)?.[1] ?? from;
  return address.trim().split('@').pop();
}

/**
 * Compõe o MIME (text/plain, UTF-8): From, To, Subject, Date, Message-ID `<id@domínio-do-remetente>`,
 * Reply-To opcional e o rodapé do operador.
 * @returns {Promise<Buffer>}
 */
export function compose(config, { id, recipient, subject, body, replyTo, date }) {
  const from = config.mail.from ?? FALLBACK_FROM;
  const message = new MailComposer({
    from,
    to: recipient,
    subject,
    text: `${body}\n\n—\n${identity(config)}`,
    date,
    messageId: `<${id}@${senderDomain(from)}>`,
    ...(replyTo ? { replyTo } : {})
  });
  return message.compile().build();
}

/**
 * Põe um e-mail na fila, dentro da transação `tx`. Estado `local` (caixa de saída de teste, nunca enviado)
 * ou `queued` (enviado pela Tarefa 9). Reply-To = e-mail do visitante só nas mensagens de contacto.
 * @returns {Promise<string>} o id da linha
 */
export async function enqueue(tx, deps, { recipient, subject, body, campaignId = null, subscriberId = null, submissionId = null }) {
  const to = emailAddress(recipient);
  let replyTo = null;
  if (submissionId) {
    const { rows } = await tx.query("SELECT email FROM submissions WHERE id = $1 AND kind = 'message'", [submissionId]);
    replyTo = rows[0]?.email ?? null;
  }
  const id = randomBytes(16).toString('hex');
  const mime = await compose(deps.config, { id, recipient: to, subject, body, replyTo, date: new Date(deps.now()) });
  const state = deps.config.mail.mode === 'local' ? 'local' : 'queued';
  await tx.query(
    `INSERT INTO mail (id, recipient, subject, mime, state, created_at, campaign_id, subscriber_id, submission_id)
     VALUES ($1, $2, $3, $4, $5, to_timestamp($6::float8 / 1000.0), $7, $8, $9)`,
    [id, to, subject, mime, state, deps.now(), campaignId, subscriberId, submissionId]
  );
  return id;
}

/** Envia logo a seguir ao pedido (waitUntil). Sem efeito até a Tarefa 9 ligar o envio. */
export function dispatchSoon(deps, ids) {
  void deps;
  void ids;
}
