// Cron de hora a hora (Tarefa 11): GET /api/cron/hourly, chamado pela Vercel com `Authorization: Bearer $CRON_SECRET`.
//
//   markUncertain (sending há > 15 min → uncertain) → dispatch (o que ficou em fila, até 200 / 240 s)
//   → settleCampaigns (rede de segurança: nenhuma campanha fica em fila sem envios pendentes) → purge
//
// Cada passo, e cada regra da limpeza, corre mesmo que o anterior falhe: um SMTP em baixo nunca impede que os
// dados pessoais sejam apagados a tempo. Se algum passo falhar a resposta é 500, para a Vercel marcar a execução
// como falhada; o que ficou por fazer é feito na hora seguinte (todas as regras podem repetir-se sem efeitos).
//
// Retenção (Global Constraints e A3), com o mesmo critério do Python (Communications.purge):
//   pedidos e CV ............................ 180 dias depois de criados (o CV no Blob privado é apagado primeiro)
//   histórico de e-mails .................... 7 dias, exceto em fila ou a enviar
//   inscrições pendentes .................... 24 h depois de expirarem
//   inscrições canceladas ................... 90 dias depois do cancelamento
//   sessões e limites de tentativas ......... quando expiram
//   folhetos pendentes (folhetos/pendentes/)  24 h depois do envio
// E os ficheiros que ficaram sem dono quando um pedido falhou a meio (forms.js e flyer.js):
//   CV sem pedido ........................... 1 h depois do envio (antes disso o INSERT pode ainda estar a correr)
//   PDF do folheto sem dono ................. não é o da base de dados nem o do snapshot, tem mais de 1 h,
//                                             e o conteúdo não muda há 1 h (a CDN pode ainda servir o snapshot antigo)
import { createHash, timingSafeEqual } from 'node:crypto';
import { dispatch, markUncertain, settleCampaigns } from './communications/mail.js';
import { readSnapshot } from './content/publish.js';
import { json } from './http.js';

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
export const RETENTION = Object.freeze({
  submissions: 180 * DAY,
  mail: 7 * DAY,
  pendingSubscribers: DAY,
  withdrawnSubscribers: 90 * DAY,
  pendingFlyers: DAY,
  orphanFiles: HOUR
});
// Pedidos apagados por execução (cada um com o seu CV no Blob). O resto fica para a hora seguinte.
const SUBMISSION_BATCH = 500;
// Caminhos por chamada a del() do Blob.
const BLOB_BATCH = 100;
const DISPATCH = { max: 200, deadlineMs: 240 * SECOND };

const at = ms => ms / 1000;
const FILE_CV = /^cv\/[^/]+\.pdf$/;
const FILE_FLYER = /^folhetos\/[^/]+\.pdf$/;

async function deleteBlobs(store, pathnames) {
  for (let i = 0; i < pathnames.length; i += BLOB_BATCH) await store.del(pathnames.slice(i, i + BLOB_BATCH));
}

/** Ficheiros de `prefix` carregados antes de `before` (ms). Sem data conhecida, nunca é considerado antigo. */
async function olderThan(store, prefix, before) {
  const files = await store.list(prefix);
  return files.filter(file => file.uploadedAt instanceof Date && file.uploadedAt.getTime() < before);
}

/** Pedidos com mais de 180 dias: primeiro os CV no Blob, depois os e-mails ligados e o pedido (como deleteSubmission). */
async function purgeSubmissions(deps, now) {
  const { rows } = await deps.db.query(
    'SELECT id, cv_pathname FROM submissions WHERE created_at < to_timestamp($1::float8) ORDER BY created_at LIMIT $2',
    [at(now - RETENTION.submissions), SUBMISSION_BATCH]
  );
  if (rows.length === 0) return 0;
  // Se o Blob falhar, nada é apagado da base de dados: o pedido continua a apontar para o CV e repete-se na hora seguinte.
  await deleteBlobs(deps.blob.privado, rows.map(row => row.cv_pathname).filter(Boolean));
  const ids = rows.map(row => row.id);
  return deps.db.transaction(async tx => {
    await tx.query("DELETE FROM mail WHERE submission_id = ANY($1::text[]) AND state <> 'sending'", [ids]);
    const deleted = await tx.query('DELETE FROM submissions WHERE id = ANY($1::text[]) RETURNING id', [ids]);
    return deleted.rows.length;
  });
}

async function purgeMail(deps, now) {
  const { rows } = await deps.db.query(
    "DELETE FROM mail WHERE created_at < to_timestamp($1::float8) AND state NOT IN ('queued', 'sending') RETURNING id",
    [at(now - RETENTION.mail)]
  );
  return rows.length;
}

/** Pendentes expirados há mais de 24 h e cancelados há mais de 90 dias, com os e-mails ligados (exceto a enviar). */
async function purgeSubscribers(deps, now) {
  return deps.db.transaction(async tx => {
    const { rows } = await tx.query(
      `SELECT id FROM subscribers
       WHERE (status = 'pending' AND expires_at < to_timestamp($1::float8))
          OR (status = 'unsubscribed' AND withdrawn_at < to_timestamp($2::float8))
       FOR UPDATE`,
      [at(now - RETENTION.pendingSubscribers), at(now - RETENTION.withdrawnSubscribers)]
    );
    if (rows.length === 0) return 0;
    const ids = rows.map(row => row.id);
    await tx.query("DELETE FROM mail WHERE subscriber_id = ANY($1::text[]) AND state <> 'sending'", [ids]);
    await tx.query('DELETE FROM subscribers WHERE id = ANY($1::text[])', [ids]);
    return ids.length;
  });
}

async function purgeSessions(deps, now) {
  const { rows } = await deps.db.query('DELETE FROM sessions WHERE expires_at < to_timestamp($1::float8) RETURNING token_hash', [at(now)]);
  return rows.length;
}

async function purgeRateLimits(deps, now) {
  const { rows } = await deps.db.query('DELETE FROM rate_limits WHERE window_ends < to_timestamp($1::float8) RETURNING key_hash', [at(now)]);
  return rows.length;
}

/** Folhetos carregados pelo browser e nunca validados (o painel fechou a meio). */
async function purgePendingFlyers(deps, now) {
  const stale = await olderThan(deps.blob.publico, 'folhetos/pendentes/', now - RETENTION.pendingFlyers);
  await deleteBlobs(deps.blob.publico, stale.map(file => file.pathname));
  return stale.length;
}

/** CV no Blob privado sem pedido na base de dados (o INSERT falhou e o CV não pôde ser apagado logo). */
async function purgeOrphanCvs(deps, now) {
  const files = (await olderThan(deps.blob.privado, 'cv/', now - RETENTION.orphanFiles)).filter(file => FILE_CV.test(file.pathname));
  if (files.length === 0) return 0;
  const { rows } = await deps.db.query('SELECT cv_pathname FROM submissions WHERE cv_pathname = ANY($1::text[])', [files.map(file => file.pathname)]);
  const owned = new Set(rows.map(row => row.cv_pathname));
  const orphans = files.map(file => file.pathname).filter(pathname => !owned.has(pathname));
  await deleteBlobs(deps.blob.privado, orphans);
  return orphans.length;
}

/** Caminho no Blob público do PDF para que o snapshot publicado aponta, ou null. Lança se não o conseguir ler. */
async function publishedFlyer(deps) {
  // A mesma leitura que serve /data/folheto-publicado.pdf: o PDF que o site está mesmo a mostrar.
  const url = (await readSnapshot(deps))?.pdf?.url;
  return url ? decodeURIComponent(new URL(url).pathname.slice(1)) : null;
}

/**
 * PDF do folheto que já não é o atual nem o publicado (a publicação ou a purga da CDN falharam na troca).
 * Na dúvida, fica: sem ler o ponteiro publicado, ou com o conteúdo alterado na última hora, nada é apagado.
 */
async function purgeOrphanFlyers(deps, now) {
  const published = await publishedFlyer(deps);
  const { rows: [state] } = await deps.db.query(
    `SELECT (SELECT blob_pathname FROM flyer WHERE id = 1) AS current,
            COALESCE((SELECT updated_at >= to_timestamp($1::float8) FROM content_state WHERE id = 1), false) AS recent`,
    [at(now - RETENTION.orphanFiles)]
  );
  if (state.recent) return 0;
  const keep = new Set([state.current, published].filter(Boolean));
  const files = await olderThan(deps.blob.publico, 'folhetos/', now - RETENTION.orphanFiles);
  const orphans = files.map(file => file.pathname).filter(pathname => FILE_FLYER.test(pathname) && !keep.has(pathname));
  await deleteBlobs(deps.blob.publico, orphans);
  return orphans.length;
}

const RULES = [
  ['submissions', purgeSubmissions],
  ['mail', purgeMail],
  ['subscribers', purgeSubscribers],
  ['sessions', purgeSessions],
  ['rateLimits', purgeRateLimits],
  ['pendingFlyers', purgePendingFlyers],
  ['orphanCvs', purgeOrphanCvs],
  ['orphanFlyers', purgeOrphanFlyers]
];

/**
 * Aplica todas as regras de retenção ao instante `now` (ms). Cada regra corre mesmo que outra falhe.
 * @returns {Promise<Record<string, number> & { errors: string[] }>} quantos registos ou ficheiros cada regra apagou
 */
export async function purge(deps, now) {
  const result = { errors: [] };
  for (const [name, rule] of RULES) {
    try {
      result[name] = await rule(deps, now);
    } catch {
      // Só o nome da regra: nunca ids, caminhos ou o erro (pode conter dados do pedido).
      console.error(`[mh] cron: limpeza ${name} falhou`);
      result[name] = 0;
      result.errors.push(name);
    }
  }
  return result;
}

/**
 * Execução de hora a hora. Nunca lança.
 * @returns {Promise<{ uncertain: number, sent: number, failed: number, purged: Record<string, number>, errors: string[] }>}
 */
export async function runHourly(deps) {
  const result = { uncertain: 0, sent: 0, failed: 0, purged: {}, errors: [] };
  try {
    result.uncertain = await markUncertain(deps.db, deps.now());
  } catch {
    console.error('[mh] cron: markUncertain falhou');
    result.errors.push('uncertain');
  }
  try {
    const { sent, failed } = await dispatch(deps, DISPATCH);
    result.sent = sent;
    result.failed = failed;
  } catch {
    console.error('[mh] cron: envio da fila falhou');
    result.errors.push('dispatch');
  }
  try {
    await settleCampaigns(deps.db);
  } catch {
    console.error('[mh] cron: fecho das campanhas falhou');
    result.errors.push('campaigns');
  }
  const { errors, ...purged } = await purge(deps, deps.now());
  result.purged = purged;
  result.errors.push(...errors);
  return result;
}

const digest = value => createHash('sha256').update(value).digest();

/** `Authorization: Bearer <CRON_SECRET>`, comparado em tempo constante. Sem segredo (fora de produção), nunca passa. */
function authorized(request, config) {
  if (!config.cronSecret) return false;
  return timingSafeEqual(digest(request.headers.get('authorization') ?? ''), digest(`Bearer ${config.cronSecret}`));
}

async function hourly(request, deps) {
  if (!authorized(request, deps.config)) return json(401, { error: 'Pedido não autorizado.' });
  const result = await runHourly(deps);
  return json(result.errors.length > 0 ? 500 : 200, result);
}

export const maintenanceRoutes = [['GET', '/api/cron/hourly', hourly]];
