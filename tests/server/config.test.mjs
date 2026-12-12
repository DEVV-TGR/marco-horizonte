import assert from 'node:assert/strict';
import test from 'node:test';
import { ConfigError, loadConfig } from '../../server/config.js';
import { devEnv, previewEnv, prodEnv } from './helpers/request.mjs';

const variable = name => e => e instanceof ConfigError && e.variable === name;

test('produção sem MH_HASH_KEY falha fechada', () => {
  assert.throws(() => loadConfig({ ...prodEnv, MH_HASH_KEY: undefined }), variable('MH_HASH_KEY'));
});

test('a mensagem do erro não contém o valor da variável', () => {
  const secret = 'valor-secreto-invalido';
  try {
    loadConfig({ ...prodEnv, MH_HASH_KEY: secret });
    assert.fail('devia lançar');
  } catch (error) {
    assert.equal(error.variable, 'MH_HASH_KEY');
    assert.ok(!error.message.includes(secret));
  }
});

test('DATABASE_URL é obrigatória em todos os ambientes', () => {
  for (const env of [prodEnv, previewEnv, devEnv]) {
    assert.throws(() => loadConfig({ ...env, DATABASE_URL: undefined }), variable('DATABASE_URL'));
    assert.throws(() => loadConfig({ ...env, DATABASE_URL: '  ' }), variable('DATABASE_URL'));
  }
  assert.equal(loadConfig(devEnv).databaseUrl, 'postgres://teste@localhost/teste');
});

test('MH_ENV obrigatório e dentro dos valores conhecidos', () => {
  assert.throws(() => loadConfig({ ...prodEnv, MH_ENV: undefined }), variable('MH_ENV'));
  assert.throws(() => loadConfig({ ...prodEnv, MH_ENV: 'staging' }), variable('MH_ENV'));
});

test('chaves exigem 64 hex em todos os ambientes', () => {
  for (const env of [prodEnv, previewEnv, devEnv]) {
    assert.throws(() => loadConfig({ ...env, MH_NEWSLETTER_KEY: undefined }), variable('MH_NEWSLETTER_KEY'));
    assert.throws(() => loadConfig({ ...env, MH_HASH_KEY: 'ab' }), variable('MH_HASH_KEY'));
    assert.throws(() => loadConfig({ ...env, MH_HASH_KEY: 'g'.repeat(64) }), variable('MH_HASH_KEY'));
  }
  const config = loadConfig(devEnv);
  assert.ok(Buffer.isBuffer(config.hashKey));
  assert.equal(config.hashKey.length, 32);
});

test('produção exige CRON_SECRET e MH_SITE_URL https; fora dela o segredo é null', () => {
  assert.throws(() => loadConfig({ ...prodEnv, CRON_SECRET: undefined }), variable('CRON_SECRET'));
  assert.throws(() => loadConfig({ ...prodEnv, MH_SITE_URL: undefined }), variable('MH_SITE_URL'));
  assert.throws(() => loadConfig({ ...prodEnv, MH_SITE_URL: 'http://marcohorizonte.pt' }), variable('MH_SITE_URL'));
  const production = loadConfig(prodEnv);
  assert.deepEqual(production.allowedOrigins, ['https://marcohorizonte.pt']);
  assert.equal(production.siteUrl, 'https://marcohorizonte.pt');
  assert.equal(production.environment, 'production');
  assert.equal(loadConfig(previewEnv).cronSecret, null);
});

test('produção exige CRON_SECRET com pelo menos 32 caracteres (A6)', () => {
  assert.throws(() => loadConfig({ ...prodEnv, CRON_SECRET: 'x' }), variable('CRON_SECRET'));
  assert.throws(() => loadConfig({ ...prodEnv, CRON_SECRET: 'c'.repeat(31) }), variable('CRON_SECRET'));
  assert.throws(() => loadConfig({ ...prodEnv, CRON_SECRET: ` ${'c'.repeat(30)} ` }), variable('CRON_SECRET'));
  assert.equal(loadConfig({ ...prodEnv, CRON_SECRET: 'c'.repeat(32) }).cronSecret, 'c'.repeat(32));
  assert.equal(loadConfig({ ...prodEnv, CRON_SECRET: 'f'.repeat(64) }).cronSecret, 'f'.repeat(64));
});

test('preview aceita a origem de VERCEL_BRANCH_URL e VERCEL_URL', () => {
  const c = loadConfig({ ...previewEnv, VERCEL_BRANCH_URL: 'mh-git-x.vercel.app', VERCEL_URL: 'mh-abc.vercel.app' });
  assert.deepEqual(c.allowedOrigins, ['https://mh-git-x.vercel.app', 'https://mh-abc.vercel.app']);
  assert.equal(c.siteUrl, 'https://mh-git-x.vercel.app');
});

test('preview com MH_SITE_URL junta essa origem sem duplicar', () => {
  const c = loadConfig({ ...previewEnv, MH_SITE_URL: 'https://teste.exemplo.pt/', VERCEL_URL: 'mh-abc.vercel.app' });
  assert.equal(c.siteUrl, 'https://teste.exemplo.pt');
  assert.deepEqual(c.allowedOrigins, ['https://teste.exemplo.pt', 'https://mh-git-x.vercel.app', 'https://mh-abc.vercel.app']);
  assert.throws(() => loadConfig({ ...previewEnv, VERCEL_BRANCH_URL: undefined }), variable('VERCEL_BRANCH_URL'));
});

test('desenvolvimento usa localhost:3000 por omissão', () => {
  const c = loadConfig(devEnv);
  assert.equal(c.siteUrl, 'http://localhost:3000');
  assert.deepEqual(c.allowedOrigins, ['http://localhost:3000']);
  assert.equal(loadConfig({ ...devEnv, MH_SITE_URL: 'http://localhost:4000' }).siteUrl, 'http://localhost:4000');
});

test('MH_LEGAL_READY só vale com 1', () => {
  assert.equal(loadConfig(devEnv).legalReady, false);
  assert.equal(loadConfig({ ...devEnv, MH_LEGAL_READY: '0' }).legalReady, false);
  assert.equal(loadConfig({ ...devEnv, MH_LEGAL_READY: '1' }).legalReady, true);
});

test('correio: omissões, portas e limites', () => {
  const mail = loadConfig(devEnv).mail;
  assert.deepEqual([mail.mode, mail.security, mail.port, mail.hourlyLimit], ['local', 'ssl', 465, 100]);
  assert.equal(mail.host, null);
  assert.equal(loadConfig({ ...devEnv, MH_SMTP_SECURITY: 'starttls' }).mail.port, 587);
  assert.equal(loadConfig({ ...devEnv, MH_SMTP_SECURITY: 'starttls', MH_SMTP_PORT: '2525' }).mail.port, 2525);
  assert.equal(loadConfig({ ...devEnv, MH_MAIL_MODE: 'smtp' }).mail.mode, 'smtp');
  assert.throws(() => loadConfig({ ...devEnv, MH_MAIL_MODE: 'x' }), variable('MH_MAIL_MODE'));
  assert.throws(() => loadConfig({ ...devEnv, MH_SMTP_SECURITY: 'tls' }), variable('MH_SMTP_SECURITY'));
  assert.throws(() => loadConfig({ ...devEnv, MH_SMTP_PORT: 'abc' }), variable('MH_SMTP_PORT'));
  assert.throws(() => loadConfig({ ...devEnv, MH_SMTP_HOURLY_LIMIT: '0' }), variable('MH_SMTP_HOURLY_LIMIT'));
  assert.throws(() => loadConfig({ ...devEnv, MH_SMTP_HOURLY_LIMIT: '1.5' }), variable('MH_SMTP_HOURLY_LIMIT'));
  assert.equal(loadConfig({ ...devEnv, MH_SMTP_HOURLY_LIMIT: '20' }).mail.hourlyLimit, 20);
});

test('modo smtp sem anfitrião, credenciais ou destinos não é erro de configuração', () => {
  assert.doesNotThrow(() => loadConfig({ ...prodEnv, MH_MAIL_MODE: 'smtp' }));
});

test('tokens do Blob (privado e público) obrigatórios em todos os ambientes, com o prefixo dos tokens da Vercel', () => {
  for (const env of [prodEnv, previewEnv, devEnv]) {
    for (const name of ['MH_BLOB_PRIVADO_READ_WRITE_TOKEN', 'MH_BLOB_PUBLICO_READ_WRITE_TOKEN']) {
      assert.throws(() => loadConfig({ ...env, [name]: undefined }), variable(name));
      assert.throws(() => loadConfig({ ...env, [name]: 'token-sem-prefixo' }), variable(name));
    }
  }
  const { blob } = loadConfig(prodEnv);
  assert.equal(blob.privadoToken, 'vercel_blob_rw_privadoteste_x');
  assert.equal(blob.publicoToken, 'vercel_blob_rw_publicoteste_x');
});

test('o operador inclui o e-mail de privacidade de MH_PRIVACY_EMAIL', () => {
  const config = loadConfig({ ...prodEnv, MH_OPERATOR_NAME: 'Empresa', MH_OPERATOR_ADDRESS: 'Rua 1', MH_PRIVACY_EMAIL: 'p@example.test' });
  assert.deepEqual(config.operator, { name: 'Empresa', address: 'Rua 1', privacyEmail: 'p@example.test' });
  assert.deepEqual(loadConfig(prodEnv).operator, { name: null, address: null, privacyEmail: null });
});
