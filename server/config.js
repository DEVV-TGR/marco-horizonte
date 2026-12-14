// Leitura e validação das variáveis de ambiente. Falha fechada: nunca há valores de demonstração.
// O erro indica só o NOME da variável, nunca o seu valor.

export class ConfigError extends Error {
  constructor(variable) {
    super(`Configuração inválida: ${variable}`);
    this.name = 'ConfigError';
    this.variable = variable;
  }
}

const ENVIRONMENTS = ['production', 'preview', 'development'];

function optional(env, name) {
  const value = env[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function required(env, name) {
  const value = optional(env, name);
  if (value === null) throw new ConfigError(name);
  return value;
}

// A6: segredos partilhados (CRON_SECRET) têm pelo menos 32 caracteres; um valor curto falha fechado.
const MIN_SECRET_LENGTH = 32;

function secret(env, name) {
  const value = required(env, name);
  if (value.length < MIN_SECRET_LENGTH) throw new ConfigError(name);
  return value;
}

function hexKey(env, name) {
  const value = required(env, name);
  if (!/^[0-9a-fA-F]{64}$/.test(value)) throw new ConfigError(name);
  return Buffer.from(value, 'hex');
}

function origin(value, name, { httpsOnly }) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(name);
  }
  const allowed = url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:');
  if (!allowed || url.username || url.password) throw new ConfigError(name);
  return url.origin;
}

function vercelHost(env, name) {
  const value = optional(env, name);
  return value === null ? null : origin(`https://${value}`, name, { httpsOnly: true });
}

// Tokens de leitura e escrita dos Blob stores: a Vercel cria-os sempre com este prefixo.
function blobToken(env, name) {
  const value = required(env, name);
  if (!value.startsWith('vercel_blob_rw_')) throw new ConfigError(name);
  return value;
}

function integer(env, name, fallback, { min, max }) {
  const value = optional(env, name);
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw new ConfigError(name);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new ConfigError(name);
  return number;
}

function sites(env, environment) {
  const configured = optional(env, 'MH_SITE_URL');
  if (environment === 'production') {
    const siteUrl = origin(required(env, 'MH_SITE_URL'), 'MH_SITE_URL', { httpsOnly: true });
    return { siteUrl, allowedOrigins: [siteUrl] };
  }
  if (environment === 'preview') {
    const branch = vercelHost(env, 'VERCEL_BRANCH_URL');
    const deployment = vercelHost(env, 'VERCEL_URL');
    const own = configured === null ? null : origin(configured, 'MH_SITE_URL', { httpsOnly: true });
    const siteUrl = own ?? branch;
    if (siteUrl === null) throw new ConfigError('VERCEL_BRANCH_URL');
    return { siteUrl, allowedOrigins: [...new Set([own, branch, deployment].filter(Boolean))] };
  }
  const siteUrl = configured === null ? 'http://localhost:3000' : origin(configured, 'MH_SITE_URL', { httpsOnly: false });
  return { siteUrl, allowedOrigins: [siteUrl] };
}

function mailSettings(env) {
  const mode = optional(env, 'MH_MAIL_MODE') ?? 'local';
  if (!['local', 'smtp'].includes(mode)) throw new ConfigError('MH_MAIL_MODE');
  const security = optional(env, 'MH_SMTP_SECURITY') ?? 'ssl';
  if (!['ssl', 'starttls'].includes(security)) throw new ConfigError('MH_SMTP_SECURITY');
  return {
    mode,
    host: optional(env, 'MH_SMTP_HOST'),
    port: integer(env, 'MH_SMTP_PORT', security === 'ssl' ? 465 : 587, { min: 1, max: 65535 }),
    security,
    user: optional(env, 'MH_SMTP_USER'),
    password: optional(env, 'MH_SMTP_PASSWORD'),
    from: optional(env, 'MH_MAIL_FROM'),
    hourlyLimit: integer(env, 'MH_SMTP_HOURLY_LIMIT', 100, { min: 1, max: Number.MAX_SAFE_INTEGER }),
    messages: optional(env, 'MH_MESSAGES_EMAIL'),
    careers: optional(env, 'MH_CAREERS_EMAIL'),
    test: optional(env, 'MH_TEST_EMAIL'),
    privacy: optional(env, 'MH_PRIVACY_EMAIL'),
    // «Responder para» dos e-mails do site quando não há visitante a quem responder (newsletter, campanhas,
    // avisos de candidatura). O remetente (MH_MAIL_FROM) pode ser uma caixa só de envio.
    replyTo: replyAddress(env, 'MH_REPLY_TO')
  };
}

function replyAddress(env, name) {
  const value = optional(env, name);
  if (value !== null && !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(value)) throw new ConfigError(name);
  return value === null ? null : value.toLowerCase();
}

/** @param {Record<string, string | undefined>} env */
export function loadConfig(env) {
  const environment = optional(env, 'MH_ENV');
  if (!ENVIRONMENTS.includes(environment)) throw new ConfigError('MH_ENV');
  const { siteUrl, allowedOrigins } = sites(env, environment);
  return {
    environment,
    siteUrl,
    allowedOrigins,
    legalReady: env.MH_LEGAL_READY === '1',
    databaseUrl: required(env, 'DATABASE_URL'),
    hashKey: hexKey(env, 'MH_HASH_KEY'),
    newsletterKey: hexKey(env, 'MH_NEWSLETTER_KEY'),
    cronSecret: environment === 'production' ? secret(env, 'CRON_SECRET') : null,
    blob: {
      privadoToken: blobToken(env, 'MH_BLOB_PRIVADO_READ_WRITE_TOKEN'),
      publicoToken: blobToken(env, 'MH_BLOB_PUBLICO_READ_WRITE_TOKEN')
    },
    mail: mailSettings(env),
    operator: { name: optional(env, 'MH_OPERATOR_NAME'), address: optional(env, 'MH_OPERATOR_ADDRESS'), privacyEmail: optional(env, 'MH_PRIVACY_EMAIL') }
  };
}
