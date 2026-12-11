// Fila de e-mails — versão mínima da Tarefa 7 (stub previsto no plano).
// Aqui só se grava a linha em `mail`, na mesma transação do pedido. A Tarefa 9 compõe o MIME
// (MailComposer: From, To, Date, Message-ID, Reply-To, rodapé do operador) e liga o envio por SMTP.
import { randomBytes } from 'node:crypto';

/**
 * Põe um e-mail na fila, dentro da transação `tx`. Estado `local` (caixa de saída de teste, nunca enviado)
 * ou `queued` (a enviar pela Tarefa 9). O MIME fica NULL até a Tarefa 9 o compor.
 * @returns {Promise<string>} o id da linha
 */
export async function enqueue(tx, deps, { recipient, subject, body, campaignId = null, subscriberId = null, submissionId = null }) {
  void body; // usado pela Tarefa 9 para compor o MIME
  const id = randomBytes(16).toString('hex');
  const state = deps.config.mail.mode === 'local' ? 'local' : 'queued';
  await tx.query(
    `INSERT INTO mail (id, recipient, subject, mime, state, created_at, campaign_id, subscriber_id, submission_id)
     VALUES ($1, $2, $3, NULL, $4, to_timestamp($5::float8 / 1000.0), $6, $7, $8)`,
    [id, recipient, subject, state, deps.now(), campaignId, subscriberId, submissionId]
  );
  return id;
}

/** Envia logo a seguir ao pedido (waitUntil). Sem efeito até a Tarefa 9 ligar o envio. */
export function dispatchSoon(deps, ids) {
  void deps;
  void ids;
}
