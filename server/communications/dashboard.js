// Painel de comunicações (Tarefa 10): leitura de tudo, CV, .eml, eliminar pedidos, estado e repetir envios.
// Referência histórica ao backend removido: Porta Communications.dashboard e as rotas privadas de backend/http.py (_communications_get, _communications_post).
// Todas as rotas exigem sessão; o 401 vem antes de ler o corpo, como no Python.
import { requireSession } from '../auth.js';
import { json, readJson, readMultipart } from '../http.js';
import { CAMPAIGN_MULTIPART_LIMIT } from './attachments.js';
import { saveCampaign, sendCampaign } from './campaigns.js';
import { CommunicationError } from './fields.js';
import { publishedFlyerActive } from '../content/publish.js';
import { publicConfig, publicRequest } from './forms.js';
import { deliveryMime, dispatchSoon, readText } from './mail.js';

const ID = /^[0-9a-f]{32}$/;
const BODY_LIMIT = 64 * 1024;
const UNAVAILABLE_FILE = 'Ficheiro indisponível.';
const INVALID_REQUEST = 'Pedido inválido.';
// Datas em segundos (como o time.time() do Python): o painel faz new Date(value * 1000).
const EPOCH = column => `extract(epoch from ${column})::float8`;

/** O mesmo JSON do Python: config, submissions (200), subscribers (200), mail (100), campaigns (50) e counts; mais flyerActive. */
export async function dashboard(deps) {
  const { db } = deps;
  const [submissions, subscribers, mail, campaigns, counts, flyerActive] = await Promise.all([
    db.query(`SELECT id, kind, name, email, phone, stores, category, message, cv_pathname, ${EPOCH('created_at')} AS created, status
              FROM submissions ORDER BY created_at DESC, id DESC LIMIT 200`),
    db.query(`SELECT id, email, status, ${EPOCH('created_at')} AS created, ${EPOCH('confirmed_at')} AS confirmed, ${EPOCH('withdrawn_at')} AS withdrawn, version
              FROM subscribers ORDER BY created_at DESC, id DESC LIMIT 200`),
    db.query(`SELECT id, recipient, subject, state, ${EPOCH('created_at')} AS created, error, campaign_id AS campaign, submission_id AS submission
              FROM mail ORDER BY created_at DESC, id DESC LIMIT 100`),
    db.query(`SELECT id, subject, body, flyer, state, attachments, ${EPOCH('created_at')} AS created FROM campaigns ORDER BY created_at DESC, id DESC LIMIT 50`),
    db.query('SELECT status, count(*)::int AS n FROM subscribers GROUP BY status'),
    // Só decide se a opção vem marcada: uma falha do Blob não pode impedir a consulta dos pedidos.
    publishedFlyerActive(deps).catch(() => false)
  ]);
  return {
    config: publicConfig(deps.config),
    flyerActive,
    // `stores` em texto JSON e `filename` só quando há CV, como no SQLite do Python (o painel faz JSON.parse).
    submissions: submissions.rows.map(({ cv_pathname: cv, stores, ...row }) => ({
      id: row.id, kind: row.kind, name: row.name, email: row.email, phone: row.phone, stores: JSON.stringify(stores ?? []),
      category: row.category, message: row.message, filename: cv ? 'curriculo.pdf' : null, created: row.created, status: row.status
    })),
    subscribers: subscribers.rows,
    mail: mail.rows,
    campaigns: campaigns.rows.map(row => ({ ...row, flyer: row.flyer ? 1 : 0 })),
    counts: Object.fromEntries(counts.rows.map(row => [row.status, row.n]))
  };
}

const unavailable = () => json(404, { error: UNAVAILABLE_FILE });

function attachment(body, contentType, filename, size) {
  const headers = new Headers({
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  if (size !== undefined) headers.set('Content-Length', String(size));
  return new Response(body, { status: 200, headers });
}

/** GET /api/communications/cv/:id → o PDF do Blob privado, por stream (nunca passa por um URL público). */
async function downloadCv(request, deps, { id }) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  if (!ID.test(id)) return unavailable();
  const { rows } = await deps.db.query("SELECT cv_pathname FROM submissions WHERE id = $1 AND kind = 'career' AND cv_pathname IS NOT NULL", [id]);
  if (rows.length === 0) return unavailable();
  const file = await deps.blob.privado.get(rows[0].cv_pathname);
  if (!file) return unavailable();
  return attachment(file.stream, 'application/pdf', 'curriculo.pdf', file.size);
}

/** GET /api/communications/mail/:id → .eml, ou `?preview=1` → { subject, body }. Só mensagens locais (de teste). */
async function readMail(request, deps, { id }) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  if (!ID.test(id)) return unavailable();
  const { rows } = await deps.db.query("SELECT subject, mime, attachment_delivery FROM mail WHERE id = $1 AND state = 'local' AND mime IS NOT NULL", [id]);
  if (rows.length === 0) return unavailable();
  const { subject, mime } = rows[0];
  if (new URL(request.url).search === '?preview=1') return json(200, { subject, body: readText(mime) || 'Sem conteúdo de texto.' });
  try {
    const raw = await deliveryMime(deps, rows[0]);
    return attachment(raw, 'message/rfc822', 'mensagem.eml', raw.length);
  } catch {
    return json(503, { error: 'Não foi possível recuperar os anexos da mensagem.' });
  }
}

function submissionId(data) {
  if (typeof data.id !== 'string' || !ID.test(data.id)) throw new CommunicationError(INVALID_REQUEST);
  return data.id;
}

/** Apaga o CV no Blob privado e depois o pedido e as cópias na caixa de saída. Se o Blob falhar, nada é apagado. */
async function deleteSubmission(deps, data) {
  const id = submissionId(data);
  const { rows } = await deps.db.query('SELECT cv_pathname FROM submissions WHERE id = $1', [id]);
  if (rows[0]?.cv_pathname) await deps.blob.privado.del(rows[0].cv_pathname);
  await deps.db.transaction(async tx => {
    await tx.query('DELETE FROM mail WHERE submission_id = $1', [id]);
    await tx.query('DELETE FROM submissions WHERE id = $1', [id]);
  });
  return { message: 'Pedido e ficheiros eliminados do servidor. Elimine também as cópias recebidas por e-mail, se existirem.' };
}

async function setStatus(deps, data) {
  const id = submissionId(data);
  if (data.status !== 'new' && data.status !== 'handled') throw new CommunicationError('Estado inválido.');
  await deps.db.query('UPDATE submissions SET status = $2 WHERE id = $1', [id, data.status]);
  return { message: 'Estado atualizado.' };
}

/**
 * Só um envio `failed` volta à fila: `uncertain` exige confirmar com o fornecedor (Review Focus 2).
 * Se for de uma campanha, a campanha volta a «em fila» na mesma transação; o dispatch volta a fechá-la (sent, ou
 * failed se este ou outro envio falhar). Sem isto ficava failed mesmo depois de o retry sair (revisão do PR #11).
 */
async function retry(deps, data) {
  const id = submissionId(data);
  const retried = await deps.db.transaction(async tx => {
    const { rows } = await tx.query(
      "UPDATE mail SET state = 'queued', error = NULL WHERE id = $1 AND state = 'failed' RETURNING campaign_id, subscriber_id",
      [id]
    );
    if (rows.length === 0) return false;
    const { campaign_id: campaignId, subscriber_id: subscriberId } = rows[0];
    // Também bloqueia uma campanha ainda queued: uma reconciliação concorrente pode estar a fechá-la.
    if (campaignId && subscriberId) await tx.query("UPDATE campaigns SET state = 'queued' WHERE id = $1 AND state IN ('failed', 'queued')", [campaignId]);
    return true;
  });
  if (!retried) throw new CommunicationError('Só é possível repetir um envio que falhou.');
  dispatchSoon(deps, [id]);
  return { message: 'Envio colocado novamente em fila.' };
}

/** Rota POST privada: sessão → corpo JSON (mesma origem) → ação; erros como no Python (400 / 503). */
function action(run) {
  return async (request, deps) => {
    const session = await requireSession(request, deps);
    if (session instanceof Response) return session;
    return publicRequest(async () => run(deps, await readJson(request, BODY_LIMIT, deps.config)));
  };
}

async function saveDraft(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  return publicRequest(async () => {
    const save = async (data, files) => {
      const id = await saveCampaign(deps, data, files);
      const { rows } = await deps.db.query('SELECT attachments FROM campaigns WHERE id = $1', [id]);
      return { id, attachments: rows[0].attachments };
    };
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
      return save(await readJson(request, BODY_LIMIT, deps.config));
    }
    const form = await readMultipart(request, CAMPAIGN_MULTIPART_LIMIT, deps.config);
    const payload = form.get('draft');
    if (typeof payload !== 'string' || payload.length > BODY_LIMIT) throw new CommunicationError(INVALID_REQUEST);
    let data;
    try { data = JSON.parse(payload); } catch { throw new CommunicationError(INVALID_REQUEST); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CommunicationError(INVALID_REQUEST);
    return save(data, form.getAll('files'));
  });
}

async function readDashboard(request, deps) {
  const session = await requireSession(request, deps);
  if (session instanceof Response) return session;
  return json(200, await dashboard(deps));
}

export const dashboardRoutes = [
  ['GET', '/api/communications', readDashboard],
  ['GET', '/api/communications/cv/:id', downloadCv],
  ['GET', '/api/communications/mail/:id', readMail],
  ['POST', '/api/communications/campaign', saveDraft],
  ['POST', '/api/communications/test', action((deps, data) => sendCampaign(deps, data, { test: true }))],
  ['POST', '/api/communications/send', action((deps, data) => sendCampaign(deps, data))],
  ['POST', '/api/communications/delete', action(deleteSubmission)],
  ['POST', '/api/communications/status', action(setStatus)],
  ['POST', '/api/communications/retry', action(retry)]
];
