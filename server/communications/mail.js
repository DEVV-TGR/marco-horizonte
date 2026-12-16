import { loadAttachments } from './attachments.js';
// Fila de e-mails: compor e gravar (Tarefa 8) e enviar por SMTP (Tarefa 9).
// O MIME é composto na hora de pôr em fila, como no Python (enqueue), e fica em `mail.mime` até ser enviado.
//
// Estados de cada linha:  local (caixa de teste, nunca sai) · queued → sending → sent | failed | uncertain
//                         failed: de certeza não foi aceite (pode ser repetido à mão no painel)
//                         uncertain: pode ter sido aceite (ligação perdida a meio da transmissão, ou
//                         sending há mais de 15 min); nunca repetido, nem automaticamente nem pelo painel
//                         campanha para quem cancelou entretanto → cancelled
// Cada mensagem sai UMA só vez: é reclamada (queued → sending) numa transação antes de ir para o SMTP.
// Se a função morrer a meio, fica em sending e o cron (Tarefa 11) passa-a a uncertain.
import { randomBytes } from 'node:crypto';
import MailComposer from 'nodemailer/lib/mail-composer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import { emailAddress } from './fields.js';
import { identity, renderHtml } from './template.js';

// A identidade vive em template.js (evita um ciclo de imports); continua exportada daqui.
export { identity };

// Valores do Python quando a variável não existe (modo local / testes).
const FALLBACK_FROM = 'Marco Horizonte <teste@localhost>';

/** Domínio do remetente, para o Message-ID (`Nome <x@dominio>` ou `x@dominio`). */
function senderDomain(from) {
  const address = from.match(/<([^>]*)>\s*$/)?.[1] ?? from;
  return address.trim().split('@').pop();
}

/**
 * Compõe o MIME (UTF-8): From, To, Subject, Date, Message-ID `<id@domínio-do-remetente>`, Reply-To opcional
 * e o rodapé do operador no texto. Sem `html`, é uma só parte text/plain; com `html` (conteúdo para
 * `renderHtml`, sem o assunto, que vem de `subject`), é multipart/alternative: o texto (igual) e o HTML.
 * @returns {Promise<Buffer>}
 */
export function compose(config, { id, recipient, subject, body, html = null, replyTo, date, attachments }) {
  const from = config.mail.from ?? FALLBACK_FROM;
  const message = new MailComposer({
    from,
    to: recipient,
    subject,
    text: `${body}\n\n—\n${identity(config)}`,
    ...(html ? { html: renderHtml(config, { subject, ...html }) } : {}),
    date,
    attachments,
    messageId: `<${id}@${senderDomain(from)}>`,
    ...(replyTo ? { replyTo } : {})
  });
  return message.compile().build();
}

/**
 * Põe um e-mail na fila, dentro da transação `tx`. Estado `local` (caixa de saída de teste, nunca enviado)
 * ou `queued` (enviado pela Tarefa 9). Reply-To = e-mail do visitante nas mensagens de contacto; nos outros,
 * MH_REPLY_TO, se estiver definido (o remetente pode ser uma caixa que não recebe).
 * @returns {Promise<string>} o id da linha
 */
export async function enqueue(tx, deps, { recipient, subject, body, html = null, campaignId = null, subscriberId = null, submissionId = null, attachments = [] }) {
  const to = emailAddress(recipient);
  let replyTo = null;
  if (submissionId) {
    const { rows } = await tx.query("SELECT email FROM submissions WHERE id = $1 AND kind = 'message'", [submissionId]);
    replyTo = rows[0]?.email ?? null;
  }
  replyTo ??= deps.config.mail.replyTo ?? null;
  const id = randomBytes(16).toString('hex');
  const now = deps.now();
  const options = { id, recipient: to, subject, body, html, replyTo, date: new Date(now) };
  const mime = await compose(deps.config, options);
  const delivery = attachments.length ? JSON.stringify({ options, files: attachments }) : null;
  const state = deps.config.mail.mode === 'local' ? 'local' : 'queued';
  await tx.query(
    `INSERT INTO mail (id, recipient, subject, mime, state, created_at, campaign_id, subscriber_id, submission_id, attachment_delivery)
     VALUES ($1, $2, $3, $4, $5, to_timestamp($6::float8 / 1000.0), $7, $8, $9, $10::jsonb)`,
    [id, to, subject, mime, state, now, campaignId, subscriberId, submissionId, delivery]
  );
  return id;
}

export async function deliveryMime(deps, row) {
  const delivery = row.attachment_delivery;
  if (!delivery) return row.mime;
  const attachments = await loadAttachments(deps.blob.privado, delivery.files);
  return compose(deps.config, { ...delivery.options, date: new Date(delivery.options.date), attachments });
}

// Texto do Python para qualquer falha de envio: nunca os detalhes do servidor (podem ter endereços ou o utilizador).
const FAILED = 'O servidor SMTP não confirmou a entrega. Verifique a configuração antes de repetir.';
const UNCERTAIN = 'Envio interrompido; confirmar entrega antes de repetir.';
const UNCERTAIN_AFTER_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const SMTP_TIMEOUT_MS = 12_000;
// Chave fixa do pg_advisory_xact_lock que põe as reclamações em fila: contar os enviados e reclamar o seguinte
// é atómico, por isso duas instâncias nunca passam juntas o limite por hora.
const DISPATCH_LOCK = 4_850_502;

/** Envio possível? Modo smtp, servidor e remetente. A abertura dos formulários ao público continua a exigir ready (D9). */
export function smtpConfigured(config) {
  return config.mail.mode === 'smtp' && Boolean(config.mail.host) && Boolean(config.mail.from);
}

/** Endereço do remetente para o envelope SMTP (`Nome <x@dominio>` → `x@dominio`). */
export function envelopeFrom(from) {
  return (from.match(/<([^>]*)>\s*$/)?.[1] ?? from).trim();
}

/**
 * Falha de envio. `uncertain` = a mensagem pode ter sido aceite pelo servidor: não se pode repetir sem confirmar.
 * Nunca leva o erro do servidor (pode conter endereços, o utilizador ou o host).
 */
export class SendError extends Error {
  constructor(uncertain) {
    super(uncertain ? 'entrega por confirmar' : 'envio não aceite');
    this.name = 'SendError';
    this.uncertain = uncertain;
  }
}

// Erros do nodemailer na fase de envio que são validações locais, antes de qualquer byte da mensagem sair.
const LOCAL_SEND_ERRORS = new Set(['EENVELOPE', 'EMESSAGE', 'EREQUIRETLS', 'ESTREAM']);

/**
 * A mensagem pode ter sido aceite? Só quando a falha acontece depois de começar a transmissão (MAIL FROM em
 * diante) SEM uma resposta do servidor: ligação perdida ou timeout a meio, ou depois do ponto final antes do «250».
 * - Antes de transmitir (ligar, TLS, saudação, autenticação) → não foi aceite.
 * - Resposta com código SMTP (4xx/5xx) em qualquer fase → o servidor recusou, não foi aceite.
 * Uma queda antes do DATA também fica incerta: não se distingue de uma queda depois, e repetir duplicaria.
 */
export function deliveryUncertain(phase, error) {
  if (phase !== 'transmit') return false;
  if (typeof error?.responseCode === 'number' && error.responseCode >= 400) return false;
  return !LOCAL_SEND_ERRORS.has(error?.code);
}

/**
 * Transporte SMTP com a interface send({ from, to, raw }), ou null sem SMTP configurado. Uma ligação por mensagem.
 * TLS sempre: SSL direto (465) ou STARTTLS obrigatório (587); certificados verificados; 12 s de timeout.
 * Usa a ligação SMTP do nodemailer diretamente (e não o sendMail) para saber em que fase falhou: send() rejeita
 * com SendError, com `uncertain` = deliveryUncertain(fase, erro). `factory` só muda nos testes.
 */
export function createTransport(config, factory = options => new SMTPConnection(options)) {
  if (!smtpConfigured(config)) return null;
  const { host, port, security, user, password } = config.mail;
  const options = {
    host,
    port,
    secure: security === 'ssl',
    requireTLS: security === 'starttls',
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS,
    logger: false
  };
  const auth = user ? { user, pass: password ?? '' } : null;
  return {
    send({ from, to, raw }) {
      return new Promise((resolve, reject) => {
        const smtp = factory(options);
        let phase = 'connect';
        let done = false;
        const finish = error => {
          if (done) return;
          done = true;
          if (error) {
            smtp.close();
            reject(new SendError(deliveryUncertain(phase, error)));
          } else {
            smtp.quit();
            resolve();
          }
        };
        // `on` e não `once`: um erro do socket depois de terminar não pode ficar sem quem o trate.
        smtp.on('error', finish);
        const transmit = () => {
          phase = 'transmit';
          smtp.send({ from, to: [to] }, raw, error => finish(error));
        };
        smtp.connect(error => {
          if (error) return finish(error);
          if (!auth) return transmit();
          phase = 'login';
          smtp.login(auth, loginError => (loginError ? finish(loginError) : transmit()));
        });
      });
    }
  };
}

const at = ms => ms / 1000;

/**
 * Reclama a próxima mensagem em fila (queued → sending) numa transação. Devolve a linha, { skipped, campaign_id }
 * (campanha para um subscritor que já não está ativo: cancelled) ou null (nada em fila, ou limite por hora atingido).
 */
async function claim(deps, ids) {
  return deps.db.transaction(async tx => {
    await tx.query('SELECT pg_advisory_xact_lock($1::bigint)', [DISPATCH_LOCK]);
    const now = deps.now();
    // Limite por hora: os enviados, os que estão a sair e os de entrega por confirmar na última hora (estes
    // podem ter sido aceites pelo servidor). Os falhados não contam: o servidor recusou-os.
    const { rows: [{ n }] } = await tx.query(
      "SELECT count(*)::int AS n FROM mail WHERE state IN ('sent', 'sending', 'uncertain') AND sending_since > to_timestamp($1::float8)",
      [at(now - HOUR_MS)]
    );
    if (n >= deps.config.mail.hourlyLimit) return null;
    const { rows } = await tx.query(
      `UPDATE mail SET state = 'sending', sending_since = to_timestamp($1::float8)
       WHERE id = (SELECT id FROM mail WHERE state = 'queued' AND ($2::text[] IS NULL OR id = ANY($2::text[]))
                   ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING id, recipient, mime, campaign_id, subscriber_id, attachment_delivery`,
      [at(now), ids]
    );
    const row = rows[0];
    if (!row) return null;
    if (row.campaign_id && row.subscriber_id) {
      // O subscritor pode ter cancelado depois de a campanha entrar em fila.
      const { rows: subscriber } = await tx.query('SELECT status FROM subscribers WHERE id = $1', [row.subscriber_id]);
      if (subscriber[0]?.status !== 'active') {
        await tx.query("UPDATE mail SET state = 'cancelled', mime = NULL, attachment_delivery = NULL WHERE id = $1", [row.id]);
        return { skipped: true, campaign_id: row.campaign_id };
      }
    }
    return row;
  });
}

/**
 * Fecha as campanhas em fila (todas, ou só as de `ids`) quando já nada delas está em fila ou a sair: sent, ou failed
 * se algum envio ficou failed ou uncertain. Só contam os envios aos subscritores: os testes (subscriber_id NULL) não
 * mudam o estado da campanha. Uma campanha em que todos cancelaram fica sent (não há estado próprio para isso).
 * Chamado em TODAS as transições terminais de um envio de campanha (revisão do PR #11): depois de cada envio
 * (sent / failed / uncertain), quando o destinatário já cancelou (cancelled, aqui ou ao cancelar a subscrição),
 * no markUncertain e, como rede de segurança, no cron. Só mexe em campanhas queued: um retry reabre a campanha.
 * @param {{ query: Function, transaction: Function }} db  a base ou uma transação
 * @param {string[] | null} ids
 */
export async function settleCampaigns(db, ids = null) {
  if (ids && ids.length === 0) return;
  await db.transaction(async tx => {
    // Duas transações podem ter cancelado destinatários distintos. O lock da campanha é obtido ANTES
    // da instrução que conta os envios: depois de esperar, essa instrução já vê o commit anterior.
    // Um só UPDATE com subconsultas usaria o snapshot anterior à espera. Ordem fixa evita deadlocks
    // quando um cancelamento afeta várias campanhas. Não se bloqueiam as linhas de mail alheias.
    const { rows: locked } = await tx.query(
      "SELECT id FROM campaigns WHERE state = 'queued' AND ($1::text[] IS NULL OR id = ANY($1::text[])) ORDER BY id FOR UPDATE",
      [ids]
    );
    if (locked.length === 0) return;
    await tx.query(
      `UPDATE campaigns c SET state = CASE WHEN c.had_purged_failure OR EXISTS (SELECT 1 FROM mail m WHERE m.campaign_id = c.id AND m.subscriber_id IS NOT NULL AND m.state IN ('failed', 'uncertain'))
                                         THEN 'failed' ELSE 'sent' END
     WHERE c.state = 'queued' AND c.id = ANY($1::text[])
       AND NOT EXISTS (SELECT 1 FROM mail m WHERE m.campaign_id = c.id AND m.subscriber_id IS NOT NULL AND m.state IN ('queued', 'sending'))`,
      [locked.map(row => row.id)]
    );
  });
}

/**
 * Envia a fila (ou só `ids`), uma mensagem de cada vez, até `max` mensagens ou até passar `deadlineMs`.
 * Sem SMTP configurado (modo local incluído) não faz nada. Nunca repete uma mensagem que falhou.
 * @returns {Promise<{ sent: number, failed: number }>} `failed` conta tudo o que não saiu confirmado (failed e uncertain)
 */
export async function dispatch(deps, { ids = null, deadlineMs = 20_000, max = 50 } = {}) {
  const result = { sent: 0, failed: 0 };
  if (!smtpConfigured(deps.config) || !deps.transport) return result;
  const started = deps.now();
  const from = envelopeFrom(deps.config.mail.from);
  let handled = 0;
  while (handled < max && deps.now() - started < deadlineMs) {
    const row = await claim(deps, ids);
    if (row === null) break;
    handled += 1;
    if (row.skipped) {
      // O último destinatário pode ter cancelado: a campanha não pode ficar em fila para sempre.
      await settleCampaigns(deps.db, [row.campaign_id]);
      continue;
    }
    let outcome = 'failed';
    if (row.mime) {
      try {
        const raw = await deliveryMime(deps, row).catch(() => {
          throw new SendError(false);
        });
        await deps.transport.send({ from, to: row.recipient, raw });
        outcome = 'sent';
      } catch (error) {
        // Só um SendError com uncertain = false prova que não foi aceite; qualquer outra exceção fica incerta.
        if (!(error instanceof SendError) || error.uncertain) outcome = 'uncertain';
        // Texto fixo: o erro do servidor pode conter endereços, o utilizador ou o host.
        console.error('[mh] envio SMTP falhou');
      }
    }
    // Se esta gravação falhar depois de um envio, a linha fica em sending e passa a uncertain: nunca sai duas vezes.
    if (outcome === 'sent') {
      await deps.db.query("UPDATE mail SET state = 'sent', mime = NULL, attachment_delivery = NULL, error = NULL WHERE id = $1 AND state = 'sending'", [row.id]);
      result.sent += 1;
    } else {
      await deps.db.query('UPDATE mail SET state = $2, error = $3 WHERE id = $1 AND state = \'sending\'',
        [row.id, outcome, outcome === 'uncertain' ? UNCERTAIN : FAILED]);
      result.failed += 1;
    }
    if (row.campaign_id) await settleCampaigns(deps.db, [row.campaign_id]);
  }
  return result;
}

/**
 * Envia logo a seguir ao pedido, em segundo plano (waitUntil): o visitante não espera pelo SMTP. Nunca rejeita.
 * `deadlineMs` mais longo para as campanhas (até 240 s; a função tem 300 s).
 */
export function dispatchSoon(deps, ids, { deadlineMs } = {}) {
  if (!ids?.length || !smtpConfigured(deps.config)) return;
  deps.waitUntil(dispatch(deps, { ids, max: ids.length, ...(deadlineMs ? { deadlineMs } : {}) }).catch(() => {
    // O que não saiu fica em fila (ou em sending → uncertain) para o cron da Tarefa 11.
    console.error('[mh] envio em segundo plano falhou');
  }));
}

/**
 * Mensagens em sending há mais de 15 min (função interrompida a meio) → uncertain, com o texto do Python.
 * Nunca são repetidas automaticamente: a equipa confirma a entrega antes de repetir. Chamado pelo cron (Tarefa 11).
 * @returns {Promise<number>} quantas mudaram
 */
export async function markUncertain(db, now) {
  const { rows } = await db.query(
    "UPDATE mail SET state = 'uncertain', error = $2 WHERE state = 'sending' AND sending_since < to_timestamp($1::float8) RETURNING id, campaign_id",
    [at(now - UNCERTAIN_AFTER_MS), UNCERTAIN]
  );
  // O último envio de uma campanha pode ter sido este: fecha-a (como failed).
  await settleCampaigns(db, [...new Set(rows.map(row => row.campaign_id).filter(Boolean))]);
  return rows.length;
}

/** Descodifica o corpo de uma parte (quoted-printable, base64 ou 8bit/7bit) para texto UTF-8 com mudanças de linha \n. */
function decodeBody(head, body) {
  const encoding = (head.match(/^content-transfer-encoding:\s*(\S+)/im)?.[1] ?? '').toLowerCase();
  let bytes;
  if (encoding === 'quoted-printable') {
    bytes = Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16))), 'latin1');
  } else if (encoding === 'base64') {
    bytes = Buffer.from(body, 'base64');
  } else {
    bytes = Buffer.from(body, 'latin1');
  }
  return bytes.toString('utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
}

/** Primeira parte text/plain de uma entidade MIME (cabeçalhos + corpo), procurando nos multiparts a qualquer nível. */
function findText(entity) {
  const split = entity.indexOf('\r\n\r\n');
  if (split < 0) return null;
  const head = entity.slice(0, split).replace(/\r\n[ \t]+/g, ' ');
  const body = entity.slice(split + 4);
  const type = (head.match(/^content-type:\s*([^;\s]+)/im)?.[1] ?? 'text/plain').toLowerCase();
  if (type.startsWith('multipart/')) {
    const boundary = head.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!boundary) return null;
    const delimiter = `--${boundary[1] ?? boundary[2]}`;
    // A primeira fatia é o preâmbulo; a última (depois do `--boundary--`) é o epílogo.
    for (const part of body.split(delimiter).slice(1)) {
      if (part.startsWith('--')) break;
      const found = findText(part.replace(/^\r\n/, '').replace(/\r\n$/, ''));
      if (found !== null) return found;
    }
    return null;
  }
  return type === 'text/plain' ? decodeBody(head, body) : null;
}

/**
 * Texto (text/plain) de um MIME composto por `compose`: para a pré-visualização da caixa de saída no painel.
 * Lê uma só parte (e-mails antigos) ou a primeira parte text/plain de um multipart/alternative (a qualquer nível).
 * Descodifica quoted-printable e base64 (UTF-8); devolve o texto com mudanças de linha \n, ou '' sem parte de texto.
 */
export function readText(mime) {
  return findText(Buffer.from(mime).toString('latin1')) ?? '';
}
