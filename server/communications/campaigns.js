// Campanhas da newsletter (Tarefa 10): guardar o rascunho e enviar (teste ou real).
// Referência histórica ao backend removido: Porta Communications.campaign e send_campaign de backend/communications.py.
import { createHash, randomBytes } from 'node:crypto';
import { CommunicationError, emailAddress, field } from './fields.js';
import { LOCAL_DESTINATION, ready } from './forms.js';
import { dispatchSoon, enqueue, smtpConfigured } from './mail.js';
import { inspectAttachments, selectAttachments, writeAttachments } from './attachments.js';
import { unsubscribeToken } from './newsletter.js';
import { publishedFlyerActive } from '../content/publish.js';

const ID = /^[0-9a-f]{32}$/;
const NOT_SAVED = 'Guarde um rascunho antes de enviar. Esta campanha pode já ter sido enviada.';
const NO_FLYER = 'Não há nenhum folheto em vigor. Desmarque a ligação para o folheto, guarde o rascunho e tente novamente.';
const FLYER_UNKNOWN = 'Não foi possível confirmar o folheto publicado. Tente novamente dentro de momentos.';
const NOT_READY = 'Configure SMTP e os dados legais antes do envio.';
// O envio de uma campanha continua depois da resposta (waitUntil) até 240 s; a função tem 300 s (vercel.json).
// O que não sair nesse tempo, ou passar o limite por hora, fica em fila para o cron (Tarefa 11).
const CAMPAIGN_DEADLINE_MS = 240_000;
const at = ms => ms / 1000;
const tokenHash = value => createHash('sha256').update(value).digest('hex');

/** Guarda (ou altera) um rascunho. Só um rascunho pode ser alterado. @returns {Promise<string>} id */
export async function saveCampaign(deps, data, files = []) {
  const subject = field(data, 'subject', 160);
  if (subject.includes('\n')) throw new CommunicationError('O assunto deve ocupar uma única linha.');
  const body = field(data, 'body', 12000);
  const flyer = data.flyer === true;
  // Como o `data.get('id') or secrets.token_hex(16)` do Python: sem id (ou vazio) é uma campanha nova.
  const id = data.id ? data.id : randomBytes(16).toString('hex');
  if (typeof id !== 'string' || !ID.test(id)) throw new CommunicationError('Campanha inválida.');
  const added = await inspectAttachments(files);
  await deps.db.transaction(async tx => {
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`newsletter:${id}`]);
    const { rows } = await tx.query('SELECT state, attachments FROM campaigns WHERE id = $1 FOR UPDATE', [id]);
    if (rows[0] && rows[0].state !== 'draft') throw new CommunicationError('Uma campanha enviada já não pode ser alterada.');
    const attachments = selectAttachments(rows[0]?.attachments ?? [], data.keep, added);
    if (added.length) await writeAttachments(deps.blob.privado, added);
    // Como o INSERT OR REPLACE do Python: a data passa a ser a da última gravação.
    await tx.query(
      `INSERT INTO campaigns (id, subject, body, flyer, state, created_at, attachments) VALUES ($1, $2, $3, $4, 'draft', to_timestamp($5::float8), $6::jsonb)
       ON CONFLICT (id) DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body, flyer = EXCLUDED.flyer, created_at = EXCLUDED.created_at, attachments = EXCLUDED.attachments`,
      [id, subject, body, flyer, at(deps.now()), JSON.stringify(attachments)]
    );
  });
  return id;
}

/**
 * Destinatário do envio de teste (decisão D9: o teste é permitido com o legal ainda em rascunho).
 * Em produção exige SMTP configurado; MH_TEST_EMAIL é obrigatório fora do modo local.
 */
function testRecipient(config) {
  if (config.environment === 'production' && !smtpConfigured(config)) throw new CommunicationError(NOT_READY);
  if (config.mail.test) return emailAddress(config.mail.test);
  if (config.mail.mode === 'local') return LOCAL_DESTINATION;
  throw new CommunicationError('O endereço de destino do envio ainda não foi configurado.');
}

/**
 * Põe a campanha em fila numa transação: teste (só para MH_TEST_EMAIL, a campanha fica em rascunho) ou real
 * (para os subscritores ativos; exige `ready`, decisão D9; a campanha passa a local ou queued). Depois envia em
 * segundo plano. @returns {Promise<{ recipients: number }>}
 */
export async function sendCampaign(deps, data, { test = false } = {}) {
  const { config } = deps;
  const id = data.id;
  if (typeof id !== 'string' || !ID.test(id)) throw new CommunicationError(NOT_SAVED);
  // Só as campanhas com ligação leem o que está publicado, e antes da transação, para não a manter aberta à espera do Blob.
  // null = não se sabe (o Blob falhou, ou a ligação foi marcada entretanto).
  const { rows: [linked] } = await deps.db.query('SELECT id FROM campaigns WHERE id = $1 AND flyer', [id]);
  const flyerActive = linked ? await publishedFlyerActive(deps).catch(() => null) : null;
  const mailIds = await deps.db.transaction(async tx => {
    const { rows: [campaign] } = await tx.query('SELECT subject, body, flyer, state, attachments FROM campaigns WHERE id = $1 FOR UPDATE', [id]);
    if (!campaign || (!test && campaign.state !== 'draft')) throw new CommunicationError(NOT_SAVED);
    let audience;
    if (test) {
      audience = [{ id: null, email: testRecipient(config) }];
    } else {
      if (!ready(config)) throw new CommunicationError(NOT_READY);
      ({ rows: audience } = await tx.query("SELECT id, email FROM subscribers WHERE status = 'active' ORDER BY created_at, id"));
    }
    if (audience.length === 0) throw new CommunicationError('Ainda não existem subscritores confirmados.');
    // Sem folheto em vigor, a secção #folheto não existe no site e o botão do e-mail não abriria nada.
    if (campaign.flyer && !flyerActive) throw new CommunicationError(flyerActive === null ? FLYER_UNKNOWN : NO_FLYER);
    const suffix = campaign.flyer ? `\n\nConsulte o folheto atualizado: ${config.siteUrl}/#folheto` : '';
    const tokens = new Map(audience.filter(person => person.id).map(person => [person.id, unsubscribeToken(config, person.id)]));
    if (tokens.size > 0) {
      // O token é estável (HMAC do id) e já foi gravado na confirmação; só muda se faltar ou for de outra chave.
      await tx.query(
        `UPDATE subscribers s SET unsubscribe_token_hash = v.hash FROM unnest($1::text[], $2::text[]) AS v(id, hash)
         WHERE s.id = v.id AND s.unsubscribe_token_hash IS DISTINCT FROM v.hash`,
        [[...tokens.keys()], [...tokens.values()].map(tokenHash)]
      );
    }
    const ids = [];
    // Texto de pré-visualização da caixa de entrada: os primeiros 100 caracteres, com as mudanças de linha em espaços.
    // Corta por pontos de código, para nunca partir um emoji ao meio.
    const preheader = Array.from(campaign.body.replace(/\s+/g, ' ').trim()).slice(0, 100).join('');
    for (const person of audience) {
      // Só nos envios reais: no teste não há token.
      const unsubscribeUrl = test ? null : `${config.siteUrl}/newsletter/?action=unsubscribe#token=${tokens.get(person.id)}`;
      const footer = test
        ? '\n\nMensagem de teste.'
        : `\n\nRecebe esta mensagem porque confirmou a inscrição.\nCancelar subscrição: ${unsubscribeUrl}`;
      // O título é o assunto da campanha, sem o prefixo [TESTE].
      const html = {
        preheader,
        eyebrow: 'Esta semana nas nossas lojas',
        title: campaign.subject,
        body: campaign.body,
        ...(campaign.flyer ? { button: { label: 'Ver o folheto', url: `${config.siteUrl}/#folheto` } } : {}),
        hero: 'campaign',
        footer: test
          ? { note: 'Mensagem de teste.' }
          : { note: 'Recebe esta mensagem porque confirmou a inscrição.', link: { label: 'Cancelar subscrição', url: unsubscribeUrl } }
      };
      ids.push(await enqueue(tx, deps, {
        recipient: person.email,
        subject: (test ? '[TESTE] ' : '') + campaign.subject,
        body: campaign.body + suffix + footer,
        html,
        campaignId: id,
        attachments: campaign.attachments,
        subscriberId: person.id
      }));
    }
    if (!test) await tx.query('UPDATE campaigns SET state = $2 WHERE id = $1', [id, config.mail.mode === 'local' ? 'local' : 'queued']);
    return ids;
  });
  dispatchSoon(deps, mailIds, { deadlineMs: CAMPAIGN_DEADLINE_MS });
  return { recipients: mailIds.length };
}
