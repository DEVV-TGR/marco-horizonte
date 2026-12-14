// Fila de e-mails: composição do MIME no enqueue (Tarefa 8). O envio por SMTP e os estados são da Tarefa 9.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { CommunicationError } from '../../server/communications/fields.js';
import { enqueue, readText } from '../../server/communications/mail.js';
import { loadConfig } from '../../server/config.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob } from './helpers/fake-blob.mjs';
import { parseMail } from './helpers/mail.mjs';
import { devEnv } from './helpers/request.mjs';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const ORIGIN = 'http://localhost:3000';
const OPERATOR = {
  MH_MAIL_FROM: 'Marco Horizonte <suporte@marcohorizonte.pt>',
  MH_OPERATOR_NAME: 'Operador de teste, Lda.',
  MH_OPERATOR_ADDRESS: 'Rua de Teste, 1',
  MH_PRIVACY_EMAIL: 'privacidade@example.test'
};

async function setup(env = devEnv) {
  const db = await createTestDb();
  const deps = { config: loadConfig(env), db, blob: createFakeBlob(), now: () => NOW, waitUntil() {} };
  const rows = async () => (await db.query('SELECT * FROM mail ORDER BY created_at, id')).rows;
  return { db, deps, rows };
}

test('sem html, continua uma só parte text/plain: From, To, Subject, Date, Message-ID do domínio do remetente e rodapé do operador', async () => {
  const { db, deps, rows } = await setup({ ...devEnv, ...OPERATOR });
  const id = await db.transaction(tx => enqueue(tx, deps, { recipient: 'Pessoa@Example.TEST', subject: 'Marco Horizonte · Sugestão', body: 'Olá,\nlinha dois' }));
  const [row] = await rows();
  assert.equal(row.id, id);
  assert.equal(row.recipient, 'pessoa@example.test');
  assert.equal(row.state, 'local');
  assert.ok(Buffer.isBuffer(row.mime));
  const { headers, text } = parseMail(row.mime);
  assert.equal(headers.from, 'Marco Horizonte <suporte@marcohorizonte.pt>');
  assert.equal(headers.to, 'pessoa@example.test');
  assert.equal(headers.subject, 'Marco Horizonte · Sugestão');
  assert.equal(headers['message-id'], `<${id}@marcohorizonte.pt>`);
  assert.equal(new Date(headers.date).getTime(), NOW);
  assert.equal(headers['reply-to'], undefined);
  assert.match(headers['content-type'], /text\/plain; charset=utf-8/i);
  assert.equal(text, 'Olá,\nlinha dois\n\n—\nOperador de teste, Lda.\nRua de Teste, 1\nPrivacidade: privacidade@example.test');
});

test('sem remetente nem operador configurados, usa os valores de teste do Python', async () => {
  const { db, deps, rows } = await setup();
  const id = await db.transaction(tx => enqueue(tx, deps, { recipient: 'a@example.test', subject: 'Teste', body: 'Corpo' }));
  const { headers, text } = parseMail((await rows())[0].mime);
  assert.equal(headers.from, 'Marco Horizonte <teste@localhost>');
  assert.equal(headers['message-id'], `<${id}@localhost>`);
  assert.equal(text, 'Corpo\n\n—\nMarco Horizonte · ambiente de teste\nMorada do operador por configurar\nPrivacidade: contactar a equipa da loja');
});

test('modo SMTP grava em queued; destinatário inválido → recusado e nada é gravado', async () => {
  const { db, deps, rows } = await setup({ ...devEnv, MH_MAIL_MODE: 'smtp', MH_SMTP_HOST: 'smtp.example.test' });
  await db.transaction(tx => enqueue(tx, deps, { recipient: 'a@example.test', subject: 'Teste', body: 'Corpo' }));
  assert.equal((await rows())[0].state, 'queued');
  await assert.rejects(db.transaction(tx => enqueue(tx, deps, { recipient: 'sem-arroba', subject: 'Teste', body: 'Corpo' })), CommunicationError);
  assert.equal((await rows()).length, 1);
});

test('mensagem de contacto leva Reply-To do visitante; candidatura não, e não inclui os dados do candidato', async () => {
  const { deps, rows } = await setup();
  const message = await handle(new Request(`${ORIGIN}/api/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-real-ip': '198.51.100.1' },
    body: JSON.stringify({ name: 'Ana', email: 'Ana@Example.test', message: 'Olá', category: 'Comentário', stores: ['5'], privacy: true })
  }), deps);
  assert.equal(message.status, 200);
  const form = new FormData();
  for (const [key, value] of Object.entries({ name: 'Rui Candidato', email: 'rui@example.test', phone: '912345678', stores: '1', privacy: 'true' })) form.append(key, value);
  form.append('cv', new Blob([Buffer.from('%PDF-1.4\nx\n%%EOF\n')], { type: 'application/pdf' }), 'cv.pdf');
  const encoded = new Request('http://codificar.invalid/', { method: 'POST', body: form });
  const career = await handle(new Request(`${ORIGIN}/api/careers`, {
    method: 'POST',
    headers: { 'content-type': encoded.headers.get('content-type'), origin: ORIGIN, 'x-real-ip': '198.51.100.2' },
    body: Buffer.from(await encoded.arrayBuffer())
  }), deps);
  assert.equal(career.status, 200);
  // Os dois têm a mesma hora (NOW): escolhem-se pelo assunto.
  const bySubject = async subject => parseMail((await rows()).find(row => row.subject === subject).mime);
  const forMessage = await bySubject('Marco Horizonte · Comentário');
  const forCareer = await bySubject('Marco Horizonte · Candidatura');
  assert.equal(forMessage.headers['reply-to'], 'ana@example.test');
  assert.match(forMessage.text, /^Comentário\nNome: Ana\nE-mail: ana@example.test\nTelefone: Não indicado\nLojas: Mercearia da Cidade\nReferência: [0-9a-f]{32}\n\nOlá\n\n—\n/);
  assert.equal(forCareer.headers['reply-to'], undefined);
  assert.equal(forCareer.headers.subject, 'Marco Horizonte · Candidatura');
  for (const personal of ['Rui', 'rui@example.test', '912345678']) assert.ok(!forCareer.text.includes(personal), personal);
  assert.match(forCareer.text, /^Foi registada uma candidatura\. Consulte-a na área de gestão\.\nReferência: [0-9a-f]{32}\n/);
});

test('MH_REPLY_TO: Reply-To nos e-mails sem visitante; a mensagem de contacto continua a responder ao visitante', async () => {
  const env = { ...devEnv, MH_REPLY_TO: 'Geral@Example.test' };
  const { db, deps, rows } = await setup(env);
  await db.transaction(tx => enqueue(tx, deps, { recipient: 'a@example.test', subject: 'Newsletter', body: 'Corpo' }));
  assert.equal(parseMail((await rows())[0].mime).headers['reply-to'], 'geral@example.test');
  const message = await handle(new Request(`${ORIGIN}/api/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-real-ip': '198.51.100.3' },
    body: JSON.stringify({ name: 'Ana', email: 'ana@example.test', message: 'Olá', category: 'Comentário', stores: ['5'], privacy: true })
  }), deps);
  assert.equal(message.status, 200);
  const forMessage = parseMail((await rows()).find(row => row.subject === 'Marco Horizonte · Comentário').mime);
  assert.equal(forMessage.headers['reply-to'], 'ana@example.test');
  for (const invalid of ['sem-arroba', 'a@b', 'Nome <a@example.test>', 'a@example.test, b@example.test']) {
    assert.throws(() => loadConfig({ ...devEnv, MH_REPLY_TO: invalid }), /MH_REPLY_TO/, invalid);
  }
});

test('com html, o MIME é multipart/alternative com texto e HTML', async () => {
  const { db, deps, rows } = await setup({ ...devEnv, ...OPERATOR });
  await db.transaction(tx => enqueue(tx, deps, { recipient: 'a@example.test', subject: 'Marco Horizonte · Sugestão', body: 'Olá,\nlinha dois', html: { title: 'Olá', body: 'Olá,\nlinha dois' } }));
  const { headers, text, html } = parseMail((await rows())[0].mime);
  assert.match(headers['content-type'], /multipart\/alternative/);
  assert.equal(text, 'Olá,\nlinha dois\n\n—\nOperador de teste, Lda.\nRua de Teste, 1\nPrivacidade: privacidade@example.test');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('Operador de teste, Lda.'));
});

test('readText lê a parte de texto de um multipart', async () => {
  const { db, deps, rows } = await setup({ ...devEnv, ...OPERATOR });
  await db.transaction(tx => enqueue(tx, deps, { recipient: 'a@example.test', subject: 'Teste', body: 'Olá,\nlinha dois', html: { title: 'Olá', body: 'Olá,\nlinha dois' } }));
  const [row] = await rows();
  assert.ok(readText(row.mime).startsWith('Olá,\nlinha dois'));
  assert.equal(readText(row.mime), parseMail(row.mime).text);
});

test('HTML com acentos e linhas longas sobrevive à codificação', async () => {
  const { db, deps, rows } = await setup({ ...devEnv, ...OPERATOR });
  const long = 'Pão de centeio ' + 'á'.repeat(300);
  await db.transaction(tx => enqueue(tx, deps, { recipient: 'a@example.test', subject: 'Teste', body: long, html: { title: 'Olá', body: long } }));
  assert.ok(parseMail((await rows())[0].mime).html.includes(long));
});
