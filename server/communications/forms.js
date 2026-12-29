// Formulários públicos: mensagens de contacto (JSON) e candidaturas (multipart, com o CV em PDF).
// Referência histórica ao backend removido: Porta de Communications.ready/guard/submit (backend/communications.py), com as mesmas mensagens.
//
//   POST /api/messages  → JSON até 64 KB  → guard → submit → submissions + mail (uma transação)
//   POST /api/careers   → multipart até 4,5 MB (Origin obrigatória) → guard → CV no Blob privado (cv/<id>.pdf)
//                          → submissions + mail (rollback: apaga CV; COMMIT incerto: preserva até reconciliação)
import { randomBytes } from 'node:crypto';
import { CommitUncertainError } from '../db.js';
import { BASE } from '../content/base.js';
import { hasPdfEnd } from '../content/validate.js';
import { HttpError, clientKey, json, readJson, readMultipart } from '../http.js';
import { hit } from '../rate-limit.js';
import { CHECK_FIELDS, CommunicationError, emailAddress, field } from './fields.js';
import { dispatchSoon, enqueue } from './mail.js';

/** Versão da informação de privacidade aceite nos formulários (a mesma do Python). */
export const PRIVACY_VERSION = '2026-12-14';
/** Decisão D6: o CV passa de 5 MB para 4 MB (a Vercel recusa pedidos acima de ~4,5 MB). */
export const MAX_CV = 4 * 1024 * 1024;
const MESSAGE_BODY_LIMIT = 64 * 1024;
// Limite medido na Vercel (Fase 0b, S6): ~4 500 000 bytes decimais para o pedido inteiro.
const CAREER_BODY_LIMIT = 4_500_000;
const FORMS_BUCKET = 'forms';
const FORMS_MAX = 10;
const FORMS_WINDOW_SECONDS = 600;
// Destino fictício da caixa de saída local (modo de teste), como no Python.
export const LOCAL_DESTINATION = 'caixa-local@example.test';

const UNAVAILABLE = 'Os formulários estão temporariamente indisponíveis. Contacte a sua loja.';
const SAVE_ERROR = 'Não foi possível registar o pedido. Tente novamente.';
const CATEGORIES = new Set(['Comentário', 'Sugestão', 'Reclamação']);

/** Endereço que recebe a notificação. No modo local, sem variável, vai para a caixa de saída de teste. */
function destination(config, kind) {
  const configured = kind === 'career' ? config.mail.careers : config.mail.messages;
  if (configured === null && config.mail.mode === 'local') return LOCAL_DESTINATION;
  if (configured === null) throw new CommunicationError('O endereço de destino do envio ainda não foi configurado.');
  return emailAddress(configured);
}

/**
 * Formulários abertos ao público? Fora de produção, sempre. Em produção (decisão D9): SMTP, MH_LEGAL_READY=1,
 * site em HTTPS, legal.json aprovado, destinos e e-mail de privacidade válidos, operador e remetente definidos.
 */
export function ready(config, legal = BASE.legal) {
  if (config.environment !== 'production') return true;
  const { mail, operator } = config;
  if (mail.mode !== 'smtp' || !config.legalReady || !config.siteUrl.startsWith('https://')) return false;
  if (!legal || legal.productionApproved !== true || legal.status !== 'approved') return false;
  try {
    destination(config, 'message');
    destination(config, 'career');
    emailAddress(operator.privacyEmail ?? '');
  } catch {
    return false;
  }
  return Boolean(operator.name && operator.address && mail.host && mail.from);
}

/** Resposta de GET /api/communications/config (o site decide se mostra os formulários). */
export function publicConfig(config) {
  return { available: ready(config), testMode: config.mail.mode === 'local', privacyVersion: PRIVACY_VERSION };
}

/**
 * Antes de qualquer pedido público: disponibilidade, honeypot `website` e limite de 10 pedidos/10 min por IP.
 * O IP entra só como HMAC (clientKey). Exportado para a newsletter (Tarefa 8), que cancela com requiresReady=false.
 */
export async function guard(request, deps, data, { requiresReady = true } = {}) {
  if (requiresReady && !ready(deps.config)) throw new CommunicationError(UNAVAILABLE);
  if (data.website) throw new CommunicationError('Não foi possível aceitar o pedido.');
  const retryAfter = await hit(deps.db, FORMS_BUCKET, clientKey(request, deps.config), { max: FORMS_MAX, windowSeconds: FORMS_WINDOW_SECONDS, now: deps.now() });
  if (retryAfter) throw new CommunicationError('Demasiados pedidos. Aguarde dez minutos e tente novamente.', { retryAfter });
}

/**
 * Assunto, corpo (texto) e HTML do e-mail para a equipa. A candidatura só avisa e dá a referência (os dados ficam
 * no painel). O botão da candidatura usa o endereço do site, por isso recebe a configuração.
 */
export function notification(kind, { reference, category, name, email, phone, stores, message }, config) {
  const subject = `Marco Horizonte · ${category}`;
  if (kind === 'career') {
    return {
      subject,
      body: `Foi registada uma candidatura. Consulte-a na área de gestão.\nReferência: ${reference}`,
      html: {
        eyebrow: 'Aviso do site',
        title: 'Nova candidatura',
        body: 'Foi registada uma candidatura. Consulte-a na área de gestão.',
        button: { label: 'Abrir a área de gestão', url: `${config.siteUrl}/login/` },
        details: [['Referência', reference]],
        compact: true
      }
    };
  }
  const names = stores.map(id => BASE.storesById.get(id).nome).join(', ') || 'Empresa / todas as lojas';
  return {
    subject,
    body: `${category}\nNome: ${name}\nE-mail: ${email}\nTelefone: ${phone || 'Não indicado'}\nLojas: ${names}\nReferência: ${reference}\n\n${message}`,
    html: {
      eyebrow: 'Aviso do site',
      title: `Nova mensagem: ${category}`,
      details: [['Nome', name], ['E-mail', email, mailto(email)], ['Telefone', phone || 'Não indicado'], ['Lojas', names], ['Referência', reference]],
      message,
      hint: 'Para responder a esta pessoa, basta responder a este e-mail.',
      compact: true
    }
  };
}

/**
 * `mailto:` com o endereço todo codificado (parte local e domínio), para o visitante não acrescentar `?cc=`,
 * `&body=`. O endereço validado tem um só @: volta a ficar legível; um `%40` escrito pelo visitante fica `%2540`.
 */
function mailto(email) {
  return `mailto:${encodeURIComponent(email).replace('%40', '@')}`;
}

function validStores(kind, stores) {
  const valid = Array.isArray(stores)
    && stores.every(id => typeof id === 'string' && BASE.storesById.has(id))
    && new Set(stores).size === stores.length
    && !(kind === 'career' && stores.length === 0)
    && !(kind === 'message' && stores.length > 1);
  if (!valid) throw new CommunicationError('Selecione lojas válidas.');
  return stores;
}

/** Valida tudo antes de qualquer escrita. Ordem e mensagens iguais às do Python. */
function validate(kind, data) {
  const name = field(data, 'name', 120, kind === 'career');
  const email = emailAddress(field(data, 'email', 254));
  const message = field(data, 'message', 5000, kind === 'message');
  const phone = kind === 'career' ? field(data, 'phone', 30, false) : '';
  if (phone && !/^[+()\d .-]{6,30}$/.test(phone)) throw new CommunicationError('Indique um telefone válido ou deixe-o em branco.');
  if (data.privacy !== true) throw new CommunicationError('Confirme a leitura da informação de privacidade.');
  const stores = validStores(kind, data.stores);
  const category = kind === 'message' ? field(data, 'category', 30, false) : 'Candidatura';
  if (kind === 'message' && !CATEGORIES.has(category)) throw new CommunicationError('Selecione o tipo de mensagem.');
  let cv = null;
  if (kind === 'career') {
    const filename = field(data, 'filename', 160);
    cv = data.cv;
    const pdf = Buffer.isBuffer(cv) && cv.length > 5 && cv.length <= MAX_CV && cv.subarray(0, 5).toString('latin1') === '%PDF-';
    if (!filename.toLowerCase().endsWith('.pdf') || !pdf) throw new CommunicationError(`Envie o currículo em PDF, até ${MAX_CV / 1024 / 1024} MB.`);
    // Ficheiro cortado ou só com o cabeçalho. Ações, scripts, anexos e número de páginas não são motivo de recusa
    // (um PDF legítimo do Word ou do Canva pode tê-los); isto também não garante que o PDF abra.
    if (!hasPdfEnd(cv)) throw new CommunicationError('Não foi possível ler o currículo. Guarde-o novamente em PDF e tente outra vez.');
  }
  return { name, email, message, phone, stores, category, cv };
}

/**
 * Regista o pedido. O CV vai para o Blob privado em cv/<id>.pdf ANTES do INSERT (o nome do ficheiro do visitante
 * nunca é usado); com falha anterior ao COMMIT, o CV é apagado. Com COMMIT incerto fica para reconciliação
 * pelo cron, que só apaga órfãos. O pedido e o e-mail para a equipa gravam-se juntos.
 */
export async function submit(deps, kind, data) {
  const fields = validate(kind, data);
  const reference = randomBytes(16).toString('hex');
  const recipient = destination(deps.config, kind);
  const { subject, body, html } = notification(kind, { reference, ...fields }, deps.config);
  const cvPathname = kind === 'career' ? `cv/${reference}.pdf` : null;
  // Nunca sobrescreve: o id é novo, e um CV existente nunca pode ser trocado por outro pedido.
  if (cvPathname) await deps.blob.privado.put(cvPathname, fields.cv, { contentType: 'application/pdf', allowOverwrite: false });
  let mailId;
  try {
    mailId = await deps.db.transaction(async tx => {
      await tx.query(
        `INSERT INTO submissions (id, kind, name, email, phone, stores, category, message, cv_pathname, created_at, status, privacy_version)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, to_timestamp($10::float8 / 1000.0), 'new', $11)`,
        [reference, kind, fields.name, fields.email, fields.phone, JSON.stringify(fields.stores), fields.category, fields.message, cvPathname, deps.now(), PRIVACY_VERSION]
      );
      return enqueue(tx, deps, { recipient, subject, body, html, submissionId: reference });
    });
  } catch (error) {
    if (cvPathname && !(error instanceof CommitUncertainError)) {
      try {
        await deps.blob.privado.del(cvPathname);
      } catch {
        // Fica órfão; a limpeza do cron (Tarefa 11) apaga CV sem pedido.
        console.error('[mh] CV de um pedido falhado ficou por apagar');
      }
    }
    throw error;
  }
  dispatchSoon(deps, [mailId]);
  const local = deps.config.mail.mode === 'local';
  return {
    message: local ? 'Pedido registado para teste na caixa de saída local. Não foi enviado por e-mail.' : 'Pedido registado. A equipa irá recebê-lo por e-mail.',
    reference,
    testMode: local
  };
}

const TEXT_FIELDS = ['name', 'email', 'phone', 'message', 'website'];

/**
 * Lê a candidatura em multipart e devolve o mesmo formato do JSON do Python: campos de texto, `stores` (lista),
 * `privacy` (true só com o valor "true"), `filename` e `cv` (Buffer). Um campo repetido é recusado.
 * O browser envia as mudanças de linha das caixas de texto como CRLF: voltam a LF, como na versão JSON.
 */
async function careerData(request, config) {
  const form = await readMultipart(request, CAREER_BODY_LIMIT, config);
  const data = {};
  for (const key of TEXT_FIELDS) {
    const values = form.getAll(key);
    if (values.length > 1) throw new CommunicationError(CHECK_FIELDS);
    if (values.length === 1) data[key] = typeof values[0] === 'string' ? values[0].replace(/\r\n/g, '\n') : values[0];
  }
  data.stores = form.getAll('stores');
  data.privacy = form.getAll('privacy').length === 1 && form.get('privacy') === 'true';
  const files = form.getAll('cv');
  if (files.length > 1) throw new CommunicationError(CHECK_FIELDS);
  if (files.length === 1) {
    if (typeof files[0] === 'string') {
      // Campo de ficheiro vazio (filename="") chega como texto vazio: conta como «sem ficheiro».
      data.filename = files[0] === '' ? '' : null;
    } else {
      data.filename = files[0].name;
      data.cv = Buffer.from(await files[0].arrayBuffer());
    }
  }
  return data;
}

/**
 * Corre um pedido público e converte os erros: CommunicationError → 400, ou 429 com Retry-After quando é o limite
 * de tentativas (como o login; o Python antigo respondia 400), HttpError (403/413/400 da leitura do corpo) segue
 * para o router, qualquer outro (base de dados, Blob) → 503.
 * Usado também pela newsletter (Tarefa 8).
 */
export async function publicRequest(run) {
  try {
    return json(200, await run());
  } catch (error) {
    if (error instanceof CommitUncertainError) {
      console.error('[mh] resultado do COMMIT por confirmar');
      return json(503, { error: error.message });
    }
    if (error instanceof CommunicationError) return json(error.retryAfter ? 429 : 400, { error: error.message }, { retryAfter: error.retryAfter });
    if (error instanceof HttpError) throw error;
    // Texto fixo: o erro original pode conter dados do pedido.
    console.error('[mh] registo do pedido falhou');
    return json(503, { error: SAVE_ERROR });
  }
}

function receive(request, deps, kind) {
  return publicRequest(async () => {
    const data = kind === 'career' ? await careerData(request, deps.config) : await readJson(request, MESSAGE_BODY_LIMIT, deps.config);
    await guard(request, deps, data);
    return submit(deps, kind, data);
  });
}

export const formRoutes = [
  ['GET', '/api/communications/config', (request, deps) => json(200, publicConfig(deps.config))],
  ['POST', '/api/messages', (request, deps) => receive(request, deps, 'message')],
  ['POST', '/api/careers', (request, deps) => receive(request, deps, 'career')]
];
