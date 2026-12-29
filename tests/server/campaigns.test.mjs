// Tarefa 10: painel de comunicações (GET /api/communications, CV, .eml) e campanhas.
// Referência histórica ao backend removido: Porta as rotas privadas de backend/http.py (_communications_get, _communications_post) e
// Communications.dashboard/campaign/send_campaign/delete_submission, com os casos do plano.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { createSession, passwordRecord } from '../../server/auth.js';
import { markUncertain, readText, SendError, settleCampaigns } from '../../server/communications/mail.js';
import { saveCampaign, sendCampaign } from '../../server/communications/campaigns.js';
import { publishSnapshot } from '../../server/content/publish.js';
import { purge } from '../../server/maintenance.js';
import { unsubscribeToken } from '../../server/communications/newsletter.js';
import { loadConfig } from '../../server/config.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob, createFakeCdn } from './helpers/fake-blob.mjs';
import { createFakeTransport } from './helpers/fake-transport.mjs';
import { linkToken, parseMail } from './helpers/mail.mjs';
import { devEnv, prodEnv, req } from './helpers/request.mjs';

const RECORD = await passwordRecord('uma-palavra-passe-de-teste');
const EMAIL = 'ana@mh.pt';
const NOW = Date.parse('2026-12-09T10:00:00Z');
const ORIGIN = 'http://localhost:3000';
const NOT_SAVED = 'Guarde um rascunho antes de enviar. Esta campanha pode já ter sido enviada.';
const NOT_READY = 'Configure SMTP e os dados legais antes do envio.';
const NO_FLYER = 'Não há nenhum folheto em vigor. Desmarque a ligação para o folheto, guarde o rascunho e tente novamente.';
const UNAVAILABLE_FILE = 'Ficheiro indisponível.';
const SMTP = {
  MH_MAIL_MODE: 'smtp',
  MH_SMTP_HOST: 'smtp.example.test',
  MH_MAIL_FROM: 'Marco Horizonte <suporte@marcohorizonte.pt>',
  MH_MESSAGES_EMAIL: 'atendimento@example.test',
  MH_CAREERS_EMAIL: 'recrutamento@example.test'
};
const PDF = Buffer.from('%PDF-1.7\nconteúdo de teste\n%%EOF');
const hex = n => String(n).padStart(32, '0');

async function setup(env = devEnv) {
  const db = await createTestDb();
  await db.query('INSERT INTO accounts (email, password_hash) VALUES ($1, $2)', [EMAIL, RECORD]);
  const token = await createSession(db, EMAIL, NOW);
  const blob = createFakeBlob();
  const transport = createFakeTransport();
  const pending = [];
  const config = loadConfig(env);
  const deps = { config, db, blob, cdn: createFakeCdn(), transport, now: () => NOW, waitUntil: promise => pending.push(promise) };
  const origin = config.siteUrl;
  const call = (method, path, { body, auth = true, cookie } = {}) => {
    const headers = {};
    if (auth) headers.cookie = cookie ?? `mh_panel_session=${token}`;
    if (body !== undefined) Object.assign(headers, { 'content-type': 'application/json', origin });
    return handle(new Request(`${origin}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), deps);
  };
  const post = async (path, body) => {
    const response = await call('POST', path, { body });
    return { status: response.status, body: await response.json() };
  };
  const dashboard = async () => (await call('GET', '/api/communications')).json();
  const mails = async () => (await db.query('SELECT * FROM mail ORDER BY created_at, id')).rows;
  return { db, blob, transport, pending, deps, call, post, dashboard, mails, token };
}

async function subscriber(db, n, status = 'active') {
  const id = hex(`9${n}`);
  await db.query(
    `INSERT INTO subscribers (id, email, status, created_at, confirmed_at, version)
     VALUES ($1, $2, $3, to_timestamp($4::float8 / 1000.0), to_timestamp($4::float8 / 1000.0), '2026-12-14')`,
    [id, `pessoa${n}@example.test`, status, NOW - n * 1000]
  );
  return id;
}

async function submission(db, blob, { id, kind = 'career', created = NOW, cv = kind === 'career' } = {}) {
  const pathname = cv ? `cv/${id}.pdf` : null;
  await db.query(
    `INSERT INTO submissions (id, kind, name, email, phone, stores, category, message, cv_pathname, created_at, privacy_version)
     VALUES ($1, $2, 'Rita', 'rita@example.test', NULL, '[1, 3]'::jsonb, $3, 'Olá', $4, to_timestamp($5::float8 / 1000.0), '2026-12-14')`,
    [id, kind, kind === 'career' ? 'Candidatura' : 'Comentário', pathname, created]
  );
  if (pathname) await blob.privado.put(pathname, PDF, { contentType: 'application/pdf' });
}

/** Grava na base e publica no snapshot que o site lê: espaços 1–2 são folhetos e 3–4 promoções especiais. */
async function publication(deps, id, inicio, fim) {
  const { db } = deps;
  const metadata = { titulo: 'Publicação de teste', inicio, fim, nomeFicheiro: 'f.pdf', paginas: 1, caminho: 'data/folheto-publicado.pdf', exemplo: false };
  await db.query('INSERT INTO flyer (id, metadata, blob_url, blob_pathname) VALUES ($1, $2::jsonb, $3, $4)',
    [id, JSON.stringify(metadata), `https://teste.public.blob.vercel-storage.com/folhetos/${id}.pdf`, `folhetos/${id}.pdf`]);
  await publishSnapshot(deps);
}

async function draft(post, extra = {}) {
  const response = await post('/api/communications/campaign', { subject: 'Novidades de dezembro', body: 'Há novidades nas lojas.', flyer: false, ...extra });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.id;
}

test('todas as rotas do painel de comunicações sem sessão → 401', async () => {
  const { call } = await setup();
  const routes = [
    ['GET', '/api/communications'],
    ['GET', `/api/communications/cv/${hex(1)}`],
    ['GET', `/api/communications/mail/${hex(1)}`],
    ['GET', `/api/communications/mail/${hex(1)}?preview=1`],
    ['POST', '/api/communications/campaign', {}],
    ['POST', '/api/communications/test', { id: hex(1) }],
    ['POST', '/api/communications/send', { id: hex(1) }],
    ['POST', '/api/communications/delete', { id: hex(1) }],
    ['POST', '/api/communications/status', { id: hex(1), status: 'handled' }],
    ['POST', '/api/communications/retry', { id: hex(1) }]
  ];
  for (const [method, path, body] of routes) {
    for (const options of [{ auth: false }, { cookie: 'mh_panel_session=forjado' }]) {
      const response = await call(method, path, { body, ...options });
      assert.equal(response.status, 401, `${method} ${path}`);
      assert.deepEqual(await response.json(), { error: 'É necessário iniciar sessão.' });
    }
  }
});

test('GET /api/communications devolve o mesmo JSON do Python (datas em segundos, stores em texto, filename do CV)', async () => {
  const { db, blob, post, dashboard, call } = await setup();
  await submission(db, blob, { id: hex(1) });
  await submission(db, blob, { id: hex(2), kind: 'message', created: NOW + 1000 });
  await subscriber(db, 1);
  await subscriber(db, 2, 'pending');
  await subscriber(db, 3, 'unsubscribed');
  const campaign = await draft(post, { flyer: false });
  await db.query("INSERT INTO mail (id, recipient, subject, mime, state, created_at, submission_id, error) VALUES ($1, 'x@example.test', 'Assunto', 'MIME', 'failed', to_timestamp($2::float8 / 1000.0), $3, 'Erro')", [hex(5), NOW, hex(1)]);
  const response = await call('GET', '/api/communications');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await dashboard();
  assert.deepEqual(data.config, { available: true, testMode: true, privacyVersion: '2026-12-14' });
  assert.deepEqual(data.submissions.map(s => s.id), [hex(2), hex(1)]);
  assert.deepEqual(data.submissions[1], {
    id: hex(1), kind: 'career', name: 'Rita', email: 'rita@example.test', phone: null, stores: '[1,3]',
    category: 'Candidatura', message: 'Olá', filename: 'curriculo.pdf', created: NOW / 1000, status: 'new'
  });
  assert.equal(data.submissions[0].filename, null);
  assert.deepEqual(data.subscribers[0], { id: hex(91), email: 'pessoa1@example.test', status: 'active', created: (NOW - 1000) / 1000, confirmed: (NOW - 1000) / 1000, withdrawn: null, version: '2026-12-14' });
  assert.deepEqual(data.mail, [{ id: hex(5), recipient: 'x@example.test', subject: 'Assunto', state: 'failed', created: NOW / 1000, error: 'Erro', campaign: null, submission: hex(1) }]);
  assert.deepEqual(data.campaigns, [{ id: campaign, subject: 'Novidades de dezembro', body: 'Há novidades nas lojas.', flyer: 0, state: 'draft', attachments: [], created: NOW / 1000 }]);
  assert.deepEqual(data.counts, { active: 1, pending: 1, unsubscribed: 1 });
});

test('GET /api/communications respeita os limites de 200/200/100/50', async () => {
  const { db, dashboard } = await setup();
  await db.query(`INSERT INTO submissions (id, kind, name, email, created_at) SELECT lpad(i::text, 32, '0'), 'message', 'N', 'n@example.test', now() FROM generate_series(1, 205) i`);
  await db.query(`INSERT INTO subscribers (id, email, status) SELECT lpad(i::text, 32, '0'), i || '@example.test', 'active' FROM generate_series(1, 205) i`);
  await db.query(`INSERT INTO mail (id, recipient, subject, state) SELECT lpad(i::text, 32, '0'), 'n@example.test', 'S', 'sent' FROM generate_series(1, 105) i`);
  await db.query(`INSERT INTO campaigns (id, subject, body, state) SELECT lpad(i::text, 32, '0'), 'S', 'B', 'draft' FROM generate_series(1, 55) i`);
  const data = await dashboard();
  assert.deepEqual([data.submissions.length, data.subscribers.length, data.mail.length, data.campaigns.length], [200, 200, 100, 50]);
  assert.equal(data.counts.active, 205);
});

test('rascunho: guardar, editar, validar assunto e id', async () => {
  const { db, post } = await setup();
  const id = await draft(post);
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal((await post('/api/communications/campaign', { id, subject: 'Outro assunto', body: 'Outro texto', flyer: false })).body.id, id);
  const { rows } = await db.query('SELECT subject, body, flyer, state FROM campaigns');
  assert.deepEqual(rows, [{ subject: 'Outro assunto', body: 'Outro texto', flyer: false, state: 'draft' }]);
  // id vazio → campanha nova (como o `data.get('id') or token_hex` do Python).
  assert.notEqual(await draft(post, { id: '' }), id);
  const errors = [
    [{ subject: 'Duas\nlinhas', body: 'x' }, 'O assunto deve ocupar uma única linha.'],
    [{ subject: '', body: 'x' }, 'Preencha todos os campos obrigatórios.'],
    [{ subject: 'x'.repeat(161), body: 'x' }, 'Verifique os campos do formulário.'],
    [{ subject: 'x', body: 'x'.repeat(12001) }, 'Verifique os campos do formulário.'],
    [{ subject: 'x', body: 'x', id: 'abc' }, 'Campanha inválida.'],
    [{ subject: 'x', body: 'x', id: 5 }, 'Campanha inválida.']
  ];
  for (const [body, message] of errors) assert.deepEqual(await post('/api/communications/campaign', body), { status: 400, body: { error: message } });
});

test('campanha enviada já não pode ser alterada', async () => {
  const { db, post } = await setup();
  await subscriber(db, 1);
  const id = await draft(post);
  assert.deepEqual(await post('/api/communications/send', { id }), { status: 200, body: { recipients: 1 } });
  assert.deepEqual(await post('/api/communications/campaign', { id, subject: 'Mudado', body: 'Mudado' }), { status: 400, body: { error: 'Uma campanha enviada já não pode ser alterada.' } });
  assert.deepEqual(await post('/api/communications/send', { id }), { status: 400, body: { error: NOT_SAVED } });
  assert.equal((await db.query('SELECT subject FROM campaigns')).rows[0].subject, 'Novidades de dezembro');
});

test('envio em modo local: só para os ativos, com folheto e ligação de cancelamento válida; campanha → local', async () => {
  const { db, post, mails, transport, pending, deps } = await setup();
  await publication(deps, 1, '2026-12-08', '2026-12-09');
  const active = [await subscriber(db, 1), await subscriber(db, 2)];
  await subscriber(db, 3, 'pending');
  await subscriber(db, 4, 'unsubscribed');
  const id = await draft(post, { flyer: true });
  assert.deepEqual(await post('/api/communications/send', { id }), { status: 200, body: { recipients: 2 } });
  const rows = await mails();
  assert.deepEqual(rows.map(r => r.recipient).sort(), ['pessoa1@example.test', 'pessoa2@example.test']);
  for (const row of rows) {
    assert.equal(row.state, 'local');
    assert.equal(row.campaign_id, id);
    assert.ok(active.includes(row.subscriber_id));
    const { headers, text } = parseMail(row.mime);
    assert.equal(headers.subject, 'Novidades de dezembro');
    assert.ok(text.startsWith('Há novidades nas lojas.\n\nConsulte o folheto atualizado: http://localhost:3000/#folheto\n\nRecebe esta mensagem porque confirmou a inscrição.\nCancelar subscrição: '), text);
    assert.equal(linkToken(text, 'unsubscribe'), unsubscribeToken(deps.config, row.subscriber_id));
  }
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'local');
  await Promise.all(pending);
  assert.equal(transport.sent.length, 0);
  // A ligação do e-mail cancela mesmo a subscrição.
  const token = linkToken(parseMail(rows[0].mime).text, 'unsubscribe');
  const response = await handle(new Request(`${ORIGIN}/api/newsletter/action`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-real-ip': '198.51.100.20' },
    body: JSON.stringify({ action: 'unsubscribe', token })
  }), deps);
  assert.equal(response.status, 200);
  assert.equal((await db.query('SELECT status FROM subscribers WHERE id = $1', [rows[0].subscriber_id])).rows[0].status, 'unsubscribed');
});

test('a campanha real leva HTML com fotografia, folheto e cancelar', async () => {
  const { db, deps, post, mails } = await setup();
  await subscriber(db, 1);
  await publication(deps, 1, '2026-12-08', '2026-12-09');
  const id = await draft(post, { body: 'Promoção <b>já</b> & mais', flyer: true });
  await post('/api/communications/send', { id });
  const [row] = await mails();
  const { text, html } = parseMail(row.mime);
  assert.ok(text.startsWith('Promoção <b>já</b> & mais\n\nConsulte o folheto atualizado: http://localhost:3000/#folheto'), text);
  assert.ok(html.includes('frescos-campanha-1024.jpg'));
  assert.ok(html.includes('Promoção &lt;b&gt;já&lt;/b&gt; &amp; mais'));
  assert.ok(!html.includes('<b>já</b>'));
  assert.ok(html.includes('/#folheto'));
  assert.ok(html.includes('Cancelar subscrição'));
  const token = linkToken(text, 'unsubscribe');
  assert.ok(html.includes(`href="http://localhost:3000/newsletter/?action=unsubscribe#token=${token}"`), html);
});

test('a ligação para o folheto exige um folheto em vigor em Lisboa, no teste e no envio real', async () => {
  const cases = [
    ['sem publicações', [], false],
    ['espaço 1 em vigor', [[1, '2026-12-08', '2026-12-09']], true],
    ['só o espaço 2 em vigor', [[1, '2026-12-01', '2026-12-05'], [2, '2026-12-09', '2026-12-12']], true],
    ['só uma promoção especial em vigor', [[3, '2026-12-08', '2026-12-12']], false],
    ['folheto agendado', [[1, '2026-12-10', '2026-12-12']], false],
    ['folheto terminado', [[1, '2026-12-01', '2026-12-08']], false]
  ];
  for (const [name, publications, active] of cases) {
    const { db, deps, post, mails, dashboard } = await setup();
    await subscriber(db, 1);
    for (const entry of publications) await publication(deps, ...entry);
    const id = await draft(post, { flyer: true });
    assert.equal((await dashboard()).flyerActive, active, name);
    for (const path of ['/api/communications/test', '/api/communications/send']) {
      const response = await post(path, { id });
      if (active) assert.equal(response.status, 200, `${name} ${path}`);
      else assert.deepEqual(response, { status: 400, body: { error: NO_FLYER } }, `${name} ${path}`);
    }
    assert.equal((await mails()).length, active ? 2 : 0, name);
    assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, active ? 'local' : 'draft', name);
    if (active) continue;
    // Sem a ligação, a mesma campanha pode sair.
    await draft(post, { id, flyer: false });
    assert.equal((await post('/api/communications/send', { id })).status, 200, name);
  }
});

test('a ligação para o folheto segue o que está publicado no site, e não a base de dados', async () => {
  const { db, deps, blob, post, mails, dashboard } = await setup();
  await subscriber(db, 1);
  const id = await draft(post, { flyer: true });
  const sends = ['/api/communications/test', '/api/communications/send'];
  // O folheto ficou gravado na base, mas a publicação falhou: o site não tem a secção #folheto.
  blob.privado.failNext = 'put';
  await assert.rejects(publication(deps, 1, '2026-12-08', '2026-12-09'));
  assert.equal((await db.query('SELECT id FROM flyer')).rows.length, 1);
  assert.equal((await dashboard()).flyerActive, false);
  for (const path of sends) assert.deepEqual(await post(path, { id }), { status: 400, body: { error: NO_FLYER } }, path);
  // O inverso: retirado da base, mas ainda publicado no site.
  await publishSnapshot(deps);
  await db.query('DELETE FROM flyer');
  assert.equal((await dashboard()).flyerActive, true);
  assert.equal((await post(sends[0], { id })).status, 200);
  assert.equal((await mails()).length, 1);
});

test('sem conseguir ler o que está publicado, só param as campanhas com ligação; o painel continua a abrir', async () => {
  const { db, deps, blob, post, mails, call } = await setup();
  await subscriber(db, 1);
  await publication(deps, 1, '2026-12-08', '2026-12-09');
  const linked = await draft(post, { flyer: true });
  const plain = await draft(post, { flyer: false });
  blob.privado.failNext = 'get';
  const panel = await call('GET', '/api/communications');
  assert.equal(panel.status, 200);
  assert.equal((await panel.json()).flyerActive, false);
  blob.privado.failNext = 'get';
  assert.deepEqual(await post('/api/communications/send', { id: linked }), { status: 400, body: { error: 'Não foi possível confirmar o folheto publicado. Tente novamente dentro de momentos.' } });
  assert.deepEqual(await mails(), []);
  // Sem ligação nem sequer lê o snapshot: a falha preparada fica por usar.
  blob.privado.failNext = 'get';
  assert.equal((await post('/api/communications/send', { id: plain })).status, 200);
  assert.equal(blob.privado.failNext, 'get');
});

test('campanha sem folheto não tem botão; o teste diz Mensagem de teste.', async () => {
  const { db, post, mails } = await setup();
  await subscriber(db, 1);
  const noFlyer = await draft(post, { flyer: false });
  await post('/api/communications/send', { id: noFlyer });
  assert.ok(!parseMail((await mails())[0].mime).html.includes('/#folheto'));
  const testId = await draft(post, { subject: 'Outra', flyer: false });
  await post('/api/communications/test', { id: testId });
  const { html } = parseMail((await mails()).find(row => row.subject === '[TESTE] Outra').mime);
  assert.ok(html.includes('Mensagem de teste.'));
  assert.ok(!html.includes('Cancelar subscrição'));
  // O título é o assunto sem o prefixo de teste.
  assert.ok(!/<h1[^>]*>\s*\[TESTE\]/.test(html));
});

test('sem subscritores ativos → «Ainda não existem subscritores confirmados.»', async () => {
  const { db, post, mails } = await setup();
  await subscriber(db, 1, 'pending');
  const id = await draft(post);
  assert.deepEqual(await post('/api/communications/send', { id }), { status: 400, body: { error: 'Ainda não existem subscritores confirmados.' } });
  assert.deepEqual(await mails(), []);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'draft');
});

test('campanha inexistente ou id mal formado → «Guarde um rascunho…»', async () => {
  const { post } = await setup();
  for (const id of [hex(7), 'abc', undefined, 3]) {
    for (const path of ['/api/communications/send', '/api/communications/test']) {
      assert.deepEqual(await post(path, { id }), { status: 400, body: { error: NOT_SAVED } }, `${path} ${id}`);
    }
  }
});

test('teste com SMTP configurado e legal em draft é permitido (D9)', async () => {
  const { db, post, mails, transport, pending } = await setup({ ...prodEnv, ...SMTP, MH_TEST_EMAIL: 'teste-interno@example.test' });
  await subscriber(db, 1);
  const id = await draft(post, { flyer: false });
  assert.deepEqual(await post('/api/communications/test', { id }), { status: 200, body: { recipients: 1 } });
  // Sai logo (waitUntil) e a campanha continua em rascunho.
  await Promise.all(pending);
  const [row] = await mails();
  assert.equal(row.recipient, 'teste-interno@example.test');
  assert.equal(row.state, 'sent');
  assert.equal(row.subscriber_id, null);
  assert.deepEqual(transport.sent.map(m => m.to), ['teste-interno@example.test']);
  const { headers, text } = parseMail(transport.sent[0].raw);
  assert.equal(headers.subject, '[TESTE] Novidades de dezembro');
  assert.ok(text.startsWith('Há novidades nas lojas.\n\nMensagem de teste.'), text);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'draft');
  // Pode repetir-se o teste depois do envio real (o Python também o permite).
  assert.equal((await post('/api/communications/test', { id })).status, 200);
});

test('envio real com legal em draft é recusado', async () => {
  const { db, post, mails } = await setup({ ...prodEnv, ...SMTP, MH_TEST_EMAIL: 'teste-interno@example.test' });
  await subscriber(db, 1);
  const id = await draft(post);
  assert.deepEqual(await post('/api/communications/send', { id }), { status: 400, body: { error: NOT_READY } });
  assert.deepEqual(await mails(), []);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'draft');
});

test('teste sem SMTP em produção, ou sem MH_TEST_EMAIL, é recusado', async () => {
  const noSmtp = await setup({ ...prodEnv, MH_TEST_EMAIL: 'teste-interno@example.test' });
  assert.deepEqual(await noSmtp.post('/api/communications/test', { id: await draft(noSmtp.post) }), { status: 400, body: { error: NOT_READY } });
  const noAddress = await setup({ ...prodEnv, ...SMTP });
  assert.deepEqual(await noAddress.post('/api/communications/test', { id: await draft(noAddress.post) }), { status: 400, body: { error: 'O endereço de destino do envio ainda não foi configurado.' } });
  // Em modo local, sem MH_TEST_EMAIL, o teste vai para a caixa de saída local (como no Python).
  const local = await setup();
  assert.deepEqual(await local.post('/api/communications/test', { id: await draft(local.post) }), { status: 200, body: { recipients: 1 } });
  assert.deepEqual((await local.mails()).map(r => [r.recipient, r.state]), [['caixa-local@example.test', 'local']]);
});

test('envio real em SMTP: fica em fila, sai em segundo plano e a campanha fecha como sent', async () => {
  const { db, post, transport, pending } = await setup({ ...devEnv, ...SMTP });
  await subscriber(db, 1);
  await subscriber(db, 2);
  const id = await draft(post);
  assert.deepEqual(await post('/api/communications/send', { id }), { status: 200, body: { recipients: 2 } });
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'queued');
  assert.equal(pending.length, 1);
  await Promise.all(pending);
  assert.deepEqual(transport.sent.map(m => m.to).sort(), ['pessoa1@example.test', 'pessoa2@example.test']);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'sent');
});

test('um teste que falhou não marca a campanha como falhada', async () => {
  const { db, post, transport, pending } = await setup({ ...devEnv, ...SMTP, MH_TEST_EMAIL: 'teste-interno@example.test' });
  await subscriber(db, 1);
  const id = await draft(post);
  transport.failWith = new SendError(false);
  await post('/api/communications/test', { id });
  await Promise.all(pending);
  transport.failWith = null;
  await post('/api/communications/send', { id });
  await Promise.all(pending);
  assert.equal((await db.query('SELECT state FROM campaigns')).rows[0].state, 'sent');
});

test('eliminar pedido apaga CV no Blob privado e as cópias na caixa de saída', async () => {
  const { db, blob, post, mails } = await setup();
  await submission(db, blob, { id: hex(1) });
  await submission(db, blob, { id: hex(2) });
  await db.query("INSERT INTO mail (id, recipient, subject, state, submission_id) VALUES ($1, 'x@example.test', 'S', 'local', $2), ($3, 'x@example.test', 'S', 'local', $4)", [hex(11), hex(1), hex(12), hex(2)]);
  assert.deepEqual(await post('/api/communications/delete', { id: hex(1) }), {
    status: 200, body: { message: 'Pedido e ficheiros eliminados do servidor. Elimine também as cópias recebidas por e-mail, se existirem.' }
  });
  assert.equal(blob.privado.has(`cv/${hex(1)}.pdf`), false);
  assert.equal(blob.privado.has(`cv/${hex(2)}.pdf`), true);
  assert.deepEqual((await db.query('SELECT id FROM submissions')).rows, [{ id: hex(2) }]);
  assert.deepEqual((await mails()).map(r => r.id), [hex(12)]);
  // Mensagem sem CV também se elimina.
  await submission(db, blob, { id: hex(3), kind: 'message' });
  assert.equal((await post('/api/communications/delete', { id: hex(3) })).status, 200);
});

test('eliminar pedido: falha no Blob → 503 e nada é apagado (pode repetir-se)', async () => {
  const { db, blob, post } = await setup();
  await submission(db, blob, { id: hex(1) });
  blob.privado.failNext = 'del';
  const response = await post('/api/communications/delete', { id: hex(1) });
  assert.equal(response.status, 503);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM submissions')).rows[0].n, 1);
  assert.equal((await post('/api/communications/delete', { id: hex(1) })).status, 200);
  assert.equal(blob.privado.has(`cv/${hex(1)}.pdf`), false);
});

test('estado do pedido: new ↔ handled; estado ou id inválido → 400', async () => {
  const { db, blob, post } = await setup();
  await submission(db, blob, { id: hex(1), kind: 'message' });
  assert.deepEqual(await post('/api/communications/status', { id: hex(1), status: 'handled' }), { status: 200, body: { message: 'Estado atualizado.' } });
  assert.equal((await db.query('SELECT status FROM submissions')).rows[0].status, 'handled');
  assert.equal((await post('/api/communications/status', { id: hex(1), status: 'new' })).status, 200);
  assert.equal((await db.query('SELECT status FROM submissions')).rows[0].status, 'new');
  assert.deepEqual(await post('/api/communications/status', { id: hex(1), status: 'apagado' }), { status: 400, body: { error: 'Estado inválido.' } });
  for (const path of ['/api/communications/status', '/api/communications/delete', '/api/communications/retry']) {
    for (const id of ['ABC', 'x'.repeat(32), 'A'.repeat(32), `${hex(1)}0`, null]) {
      assert.deepEqual(await post(path, { id, status: 'new' }), { status: 400, body: { error: 'Pedido inválido.' } }, `${path} ${id}`);
    }
  }
});

test('retry só aceita failed: volta a queued, sem erro, e sai logo em SMTP', async () => {
  const { db, post, mails, transport, pending } = await setup({ ...devEnv, ...SMTP });
  await db.query(
    `INSERT INTO mail (id, recipient, subject, mime, state, error) VALUES
     ($1, 'a@example.test', 'S', 'MIME', 'failed', 'Erro'), ($2, 'b@example.test', 'S', 'MIME', 'sent', NULL),
     ($3, 'c@example.test', 'S', 'MIME', 'uncertain', 'Envio interrompido'), ($4, 'd@example.test', 'S', 'MIME', 'queued', NULL)`,
    [hex(1), hex(2), hex(3), hex(4)]
  );
  for (const id of [hex(2), hex(3), hex(4), hex(9)]) {
    assert.deepEqual(await post('/api/communications/retry', { id }), { status: 400, body: { error: 'Só é possível repetir um envio que falhou.' } }, id);
  }
  assert.equal(pending.length, 0);
  assert.deepEqual(await post('/api/communications/retry', { id: hex(1) }), { status: 200, body: { message: 'Envio colocado novamente em fila.' } });
  await Promise.all(pending);
  assert.deepEqual(transport.sent.map(m => m.to), ['a@example.test']);
  const states = Object.fromEntries((await mails()).map(r => [r.id, r.state]));
  assert.deepEqual(states, { [hex(1)]: 'sent', [hex(2)]: 'sent', [hex(3)]: 'uncertain', [hex(4)]: 'queued' });
});

test('CV: descarrega do Blob privado como anexo, sem cache', async () => {
  const { db, blob, call } = await setup();
  await submission(db, blob, { id: hex(1) });
  const response = await call('GET', `/api/communications/cv/${hex(1)}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="curriculo.pdf"');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-length'), String(PDF.length));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PDF);
  const head = await call('HEAD', `/api/communications/cv/${hex(1)}`);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('CV de outro id ou id mal formado → 404', async () => {
  const { db, blob, call } = await setup();
  await submission(db, blob, { id: hex(1) });
  await submission(db, blob, { id: hex(2), kind: 'message' });
  // Pedido cujo ficheiro já não está no Blob.
  await submission(db, blob, { id: hex(3) });
  blob.privado.files.delete(`cv/${hex(3)}.pdf`);
  for (const id of [hex(9), hex(2), hex(3), 'abc', `${hex(1)}x`, 'A'.repeat(32), '..%2Fcv%2F' + hex(1)]) {
    const response = await call('GET', `/api/communications/cv/${id}`);
    assert.equal(response.status, 404, id);
    assert.deepEqual(await response.json(), { error: UNAVAILABLE_FILE });
  }
});

test('caixa de saída: .eml e pré-visualização só para mensagens locais', async () => {
  const { db, post, call, mails } = await setup();
  await subscriber(db, 1);
  const id = await draft(post);
  await post('/api/communications/send', { id });
  const [row] = await mails();
  const eml = await call('GET', `/api/communications/mail/${row.id}`);
  assert.equal(eml.status, 200);
  assert.equal(eml.headers.get('content-type'), 'message/rfc822');
  assert.equal(eml.headers.get('content-disposition'), 'attachment; filename="mensagem.eml"');
  assert.equal(eml.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await eml.arrayBuffer()), row.mime);
  const preview = await call('GET', `/api/communications/mail/${row.id}?preview=1`);
  assert.equal(preview.status, 200);
  const { subject, body } = await preview.json();
  assert.equal(subject, 'Novidades de dezembro');
  assert.equal(body, parseMail(row.mime).text);
  assert.ok(body.includes('Cancelar subscrição: http://localhost:3000/newsletter/?action=unsubscribe#token='));
  await db.query("UPDATE mail SET state = 'queued'");
  for (const path of [`/api/communications/mail/${row.id}`, `/api/communications/mail/${row.id}?preview=1`, `/api/communications/mail/${hex(9)}`, '/api/communications/mail/abc']) {
    const response = await call('GET', path);
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), { error: UNAVAILABLE_FILE });
  }
});

test('readText descodifica o texto do MIME (quoted-printable e base64)', async () => {
  const { db, deps } = await setup();
  const { enqueue } = await import('../../server/communications/mail.js');
  for (const body of ['Só ASCII simples', 'Acentuação: ção, à, é, ü — e “aspas”', 'ç'.repeat(400), `linha muito longa ${'x'.repeat(300)}\nsegunda`]) {
    const id = await db.transaction(tx => enqueue(tx, deps, { recipient: 'x@example.test', subject: 'S', body }));
    const { rows: [row] } = await db.query('SELECT mime FROM mail WHERE id = $1', [id]);
    assert.equal(readText(row.mime), parseMail(row.mime).text);
    assert.ok(readText(row.mime).startsWith(body));
  }
});

test('pedido com sessão mas de outra origem → 403, sem alterar nada', async () => {
  const { db, deps, token } = await setup(prodEnv);
  const response = await handle(req('POST', '/api/communications/campaign', {
    headers: { 'content-type': 'application/json', origin: 'https://evil.example', cookie: `mh_panel_session=${token}` },
    body: JSON.stringify({ subject: 'x', body: 'x' })
  }), deps);
  assert.equal(response.status, 403);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM campaigns')).rows[0].n, 0);
});

// Revisão do PR #11: o estado da campanha acompanha sempre a fila (retry, cancelamento e envio incerto).

/** Campanha `queued` com um envio em fila para cada subscritor (como o sendCampaign a deixa, sem o dispatch). */
async function queuedCampaign(db, deps, subscriberIds, id = hex(70)) {
  const { enqueue } = await import('../../server/communications/mail.js');
  await db.query("INSERT INTO campaigns (id, subject, body, flyer, state) VALUES ($1, 'Novidades', 'Texto', false, 'queued')", [id]);
  const mailIds = [];
  for (const subscriberId of subscriberIds) {
    const { rows: [{ email }] } = await db.query('SELECT email FROM subscribers WHERE id = $1', [subscriberId]);
    mailIds.push(await db.transaction(tx => enqueue(tx, deps, { recipient: email, subject: 'Novidades', body: 'Texto', campaignId: id, subscriberId })));
  }
  return { id, mailIds };
}

const campaignState = async (db, id = hex(70)) => (await db.query('SELECT state FROM campaigns WHERE id = $1', [id])).rows[0].state;

test('campanha failed → retry do último envio falhado → sent', async () => {
  const { db, deps, post, transport, pending } = await setup({ ...devEnv, ...SMTP });
  const { dispatch } = await import('../../server/communications/mail.js');
  const { mailIds: [mailId] } = await queuedCampaign(db, deps, [await subscriber(db, 1)]);
  transport.failWith = new SendError(false);
  await dispatch(deps);
  assert.equal(await campaignState(db), 'failed');
  transport.failWith = null;
  assert.equal((await post('/api/communications/retry', { id: mailId })).status, 200);
  // A campanha volta a «em fila» na mesma transação do retry, antes de o envio sair.
  await Promise.all(pending);
  assert.deepEqual(transport.sent.map(m => m.to), ['pessoa1@example.test']);
  assert.equal(await campaignState(db), 'sent');
});

test('retry de um envio quando outro da mesma campanha continua falhado → a campanha fica failed', async () => {
  const { db, deps, post, transport, pending } = await setup({ ...devEnv, ...SMTP });
  const { dispatch } = await import('../../server/communications/mail.js');
  const { mailIds: [first] } = await queuedCampaign(db, deps, [await subscriber(db, 1), await subscriber(db, 2)]);
  transport.failWith = new SendError(false);
  await dispatch(deps);
  assert.equal(await campaignState(db), 'failed');
  transport.failWith = null;
  await post('/api/communications/retry', { id: first });
  await Promise.all(pending);
  assert.equal(await campaignState(db), 'failed');
});

test('retry de um teste (sem subscritor) não reabre a campanha', async () => {
  const { db, deps, post, pending } = await setup({ ...devEnv, ...SMTP });
  const { enqueue } = await import('../../server/communications/mail.js');
  await db.query("INSERT INTO campaigns (id, subject, body, flyer, state) VALUES ($1, 'Novidades', 'Texto', false, 'failed')", [hex(70)]);
  const testId = await db.transaction(tx => enqueue(tx, deps, { recipient: 'interno@example.test', subject: '[TESTE] Novidades', body: 'Texto', campaignId: hex(70) }));
  await db.query("UPDATE mail SET state = 'failed' WHERE id = $1", [testId]);
  await post('/api/communications/retry', { id: testId });
  await Promise.all(pending);
  assert.equal(await campaignState(db), 'failed');
});

test('o último destinatário cancela a subscrição antes do envio → a campanha fecha logo (não fica em fila)', async () => {
  const { db, deps } = await setup({ ...devEnv, ...SMTP });
  const { createHash } = await import('node:crypto');
  const subscriberId = await subscriber(db, 1);
  const token = unsubscribeToken(deps.config, subscriberId);
  await db.query('UPDATE subscribers SET unsubscribe_token_hash = $2 WHERE id = $1', [subscriberId, createHash('sha256').update(token).digest('hex')]);
  await queuedCampaign(db, deps, [subscriberId]);
  const response = await handle(new Request(`${ORIGIN}/api/newsletter/action`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-real-ip': '198.51.100.21' },
    body: JSON.stringify({ action: 'unsubscribe', token })
  }), deps);
  assert.equal(response.status, 200);
  assert.deepEqual((await db.query('SELECT state FROM mail')).rows, [{ state: 'cancelled' }]);
  assert.equal(await campaignState(db), 'sent');
});

test('o último destinatário deixou de estar ativo e o dispatch cancela o envio → a campanha fecha', async () => {
  const { db, deps, transport } = await setup({ ...devEnv, ...SMTP });
  const { dispatch } = await import('../../server/communications/mail.js');
  const keep = await subscriber(db, 1);
  const gone = await subscriber(db, 2);
  await queuedCampaign(db, deps, [keep, gone]);
  await db.query("UPDATE subscribers SET status = 'unsubscribed' WHERE id = $1", [gone]);
  await dispatch(deps);
  assert.deepEqual(transport.sent.map(m => m.to), ['pessoa1@example.test']);
  assert.deepEqual((await db.query('SELECT state FROM mail ORDER BY state')).rows.map(r => r.state), ['cancelled', 'sent']);
  assert.equal(await campaignState(db), 'sent');
});

test('o último envio fica uncertain (no envio ou pelo markUncertain) → a campanha fecha como failed', async () => {
  const lost = await setup({ ...devEnv, ...SMTP });
  const { dispatch } = await import('../../server/communications/mail.js');
  await queuedCampaign(lost.db, lost.deps, [await subscriber(lost.db, 1)]);
  lost.transport.failWith = new SendError(true);
  await dispatch(lost.deps);
  assert.equal(await campaignState(lost.db), 'failed');

  const interrupted = await setup({ ...devEnv, ...SMTP });
  const { mailIds: [mailId] } = await queuedCampaign(interrupted.db, interrupted.deps, [await subscriber(interrupted.db, 1)]);
  // A função morreu a meio do envio: a linha ficou em sending e a campanha em fila.
  await interrupted.db.query("UPDATE mail SET state = 'sending', sending_since = to_timestamp($2::float8 / 1000.0) WHERE id = $1", [mailId, NOW - 16 * 60 * 1000]);
  assert.equal(await campaignState(interrupted.db), 'queued');
  assert.equal(await markUncertain(interrupted.db, NOW), 1);
  assert.equal(await campaignState(interrupted.db), 'failed');
});

test('settleCampaigns fecha campanhas em fila sem nada pendente e não mexe nas outras', async () => {
  const { db } = await setup();
  const states = { [hex(71)]: 'queued', [hex(72)]: 'queued', [hex(73)]: 'draft', [hex(74)]: 'local', [hex(75)]: 'failed' };
  for (const [id, state] of Object.entries(states)) {
    await db.query("INSERT INTO campaigns (id, subject, body, flyer, state) VALUES ($1, 'S', 'B', false, $2)", [id, state]);
  }
  const sub = await subscriber(db, 1);
  await db.query("INSERT INTO mail (id, recipient, subject, state, campaign_id, subscriber_id) VALUES ($1, 'x@example.test', 'S', 'queued', $2, $3)", [hex(81), hex(72), sub]);
  await settleCampaigns(db);
  const after = Object.fromEntries((await db.query('SELECT id, state FROM campaigns')).rows.map(r => [r.id, r.state]));
  assert.deepEqual(after, { [hex(71)]: 'sent', [hex(72)]: 'queued', [hex(73)]: 'draft', [hex(74)]: 'local', [hex(75)]: 'failed' });
});

test('o preheader corta por pontos de código: um emoji no limite não fica partido', async () => {
  const { db, post, mails } = await setup();
  await subscriber(db, 1);
  const id = await draft(post, { body: `${'a'.repeat(99)}😀 e mais texto depois` });
  await post('/api/communications/send', { id });
  const { html } = parseMail((await mails())[0].mime);
  assert.ok(!html.includes('�'));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(html));
  assert.ok(html.includes(`${'a'.repeat(99)}😀`));
});

test('anexos privados entram no teste e na campanha sem copiar os bytes para cada linha da fila', async () => {
  const { db, token, blob, deps, post, mails, call } = await setup();
  await subscriber(db, 1);
  await subscriber(db, 2);
  const submit = async (draft, file) => {
    const body = new FormData();
    body.set('draft', JSON.stringify(draft));
    if (file) body.append('files', file);
    return handle(new Request(`${ORIGIN}/api/communications/campaign`, {
      method: 'POST', headers: { origin: ORIGIN, cookie: `mh_panel_session=${token}` }, body
    }), deps);
  };
  const draftFields = { subject: 'Anexos da newsletter', body: 'Ofertas do dia' };
  const rejected = await submit(draftFields, new File(['inválido'], 'ofertas.pdf', { type: 'application/pdf' }));
  assert.equal(rejected.status, 400);
  const saved = await submit(draftFields, new File([PDF], 'ofertas.pdf', { type: 'application/pdf' }));
  assert.equal(saved.status, 200);
  const { id, attachments } = await saved.json();
  assert.equal(attachments.length, 1);
  assert.deepEqual([...blob.privado.files.keys()], [`newsletter/anexos/${attachments[0].id}`]);
  assert.equal((await post('/api/communications/test', { id })).status, 200);
  assert.equal((await post('/api/communications/send', { id })).status, 200);
  const rows = await mails();
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.equal(row.mime.includes(PDF.toString('base64')), false);
    assert.deepEqual(row.attachment_delivery.files, attachments);
    const response = await call('GET', `/api/communications/mail/${row.id}`);
    assert.equal(response.status, 200);
    const mime = await response.text();
    assert.match(mime, /multipart\/mixed/);
    assert.match(mime, /filename=ofertas\.pdf/);
    assert.ok(mime.includes(PDF.toString('base64')));
    assert.equal(!!linkToken(parseMail(Buffer.from(mime)).text, 'unsubscribe'), !!row.subscriber_id);
  }
  assert.equal((await post('/api/communications/campaign', { ...draftFields, id, keep: [] })).status, 400);
});

const PNG = Buffer.from('89504e470d0a1a0a00000000', 'hex');
const JPG = Buffer.from('ffd8ffe000000000', 'hex');
const attachmentFiles = () => [
  new File([PDF], 'ofertas.pdf', { type: 'application/pdf' }),
  new File([PNG], 'cartaz.png', { type: 'image/png' }),
  new File([JPG], 'loja.jpg', { type: 'image/jpeg' })
];

test('rascunho mantém e retira anexos; o .eml anterior e a limpeza respeitam as referências da fila', async () => {
  const { db, deps, call, blob, mails } = await setup();
  const data = { subject: 'Anexos de teste', body: 'Conteúdo sintético' };
  const id = await saveCampaign(deps, data, attachmentFiles());
  const original = (await db.query('SELECT attachments FROM campaigns WHERE id = $1', [id])).rows[0].attachments;
  assert.equal(original.length, 3);
  await saveCampaign(deps, { ...data, id });
  assert.deepEqual((await db.query('SELECT attachments FROM campaigns WHERE id = $1', [id])).rows[0].attachments, original);
  await sendCampaign(deps, { id }, { test: true });
  const [mail] = await mails();
  await saveCampaign(deps, { ...data, id, keep: [] });
  assert.deepEqual((await db.query('SELECT attachments FROM campaigns WHERE id = $1', [id])).rows[0].attachments, []);
  const response = await call('GET', `/api/communications/mail/${mail.id}`);
  assert.equal(response.status, 200);
  const mime = await response.text();
  for (const [name, content] of [['ofertas.pdf', PDF], ['cartaz.png', PNG], ['loja.jpg', JPG]]) {
    assert.ok(mime.includes(`filename=${name}`));
    assert.ok(mime.includes(content.toString('base64')));
  }
  // Os ficheiros já passaram a margem de uma hora; só as referências os protegem.
  for (const file of blob.privado.files.values()) file.uploadedAt = new Date(NOW - 2 * 3600000);
  assert.equal((await purge(deps, NOW)).orphanAttachments, 0);
  assert.equal(blob.privado.files.size, 3);
  await db.query('DELETE FROM mail WHERE id = $1', [mail.id]);
  assert.equal((await purge(deps, NOW)).orphanAttachments, 3);
  assert.equal(blob.privado.files.size, 0);
});

test('retry recupera os anexos originais depois de alterar o rascunho e falhar a leitura do Blob', async () => {
  const { db, deps, blob, transport, post, pending, mails } = await setup({ ...devEnv, ...SMTP, MH_TEST_EMAIL: 'equipa@example.test' });
  const data = { subject: 'Teste retry', body: 'Conteúdo sintético' };
  const id = await saveCampaign(deps, data, attachmentFiles().slice(0, 2));
  blob.privado.failNext = 'get';
  await sendCampaign(deps, { id }, { test: true });
  await Promise.all(pending);
  const [failed] = await mails();
  assert.equal(failed.state, 'failed');
  assert.equal(transport.sent.length, 0);
  await saveCampaign(deps, { ...data, id, keep: [] }, [attachmentFiles()[2]]);
  assert.equal((await post('/api/communications/retry', { id: failed.id })).status, 200);
  await Promise.all(pending);
  assert.equal(transport.sent.length, 1);
  const raw = transport.sent[0].raw.toString();
  assert.ok(raw.includes(PDF.toString('base64')));
  assert.ok(raw.includes(PNG.toString('base64')));
  assert.ok(!raw.includes('filename=loja.jpg'));
  assert.equal((await mails())[0].state, 'sent');
  assert.equal((await mails())[0].attachment_delivery, null);
  assert.equal((await db.query('SELECT state FROM campaigns WHERE id = $1', [id])).rows[0].state, 'draft');
});

test('um PDF cortado ou só com o cabeçalho é recusado como anexo, sem gravar nada', async () => {
  const { deps, db, blob } = await setup();
  const data = { subject: 'Anexo estragado', body: 'Conteúdo sintético' };
  const whole = Buffer.from(`%PDF-1.7\n${'conteúdo da página\n'.repeat(400)}%%EOF\n`);
  for (const bytes of [Buffer.from('%PDF-1.7\n'), whole.subarray(0, whole.length / 2)]) {
    await assert.rejects(saveCampaign(deps, data, [new File([bytes], 'folheto.pdf', { type: 'application/pdf' })]), /Não foi possível ler um dos PDF/);
  }
  assert.equal(blob.privado.files.size, 0);
  assert.equal((await db.query('SELECT id FROM campaigns')).rows.length, 0);
  await saveCampaign(deps, data, [new File([whole], 'folheto.pdf', { type: 'application/pdf' })]);
  assert.equal(blob.privado.files.size, 1);
});

test('limites dos anexos incluem os ficheiros mantidos e aceitam exatamente 2 MiB', async () => {
  const { deps, db, blob } = await setup();
  const data = { subject: 'Limites', body: 'Conteúdo sintético' };
  const pdf = size => new File([PDF, Buffer.alloc(size - PDF.length - 5), '%%EOF'], 'limite.pdf', { type: 'application/pdf' });
  await assert.rejects(saveCampaign(deps, data, [...attachmentFiles(), attachmentFiles()[0]]), /3 anexos/);
  await assert.rejects(saveCampaign(deps, data, [pdf(2 * 1024 * 1024 + 1)]), /2 MB/);
  await assert.rejects(saveCampaign(deps, data, [new File([''], 'vazio.png', { type: 'image/png' })]), /2 MB/);
  assert.equal(blob.privado.files.size, 0);
  const id = await saveCampaign(deps, data, [pdf(2 * 1024 * 1024)]);
  await assert.rejects(saveCampaign(deps, { ...data, id }, [attachmentFiles()[1]]), /2 MB/);
  const [{ attachments }] = (await db.query('SELECT attachments FROM campaigns WHERE id = $1', [id])).rows;
  assert.equal(attachments.length, 1);
  assert.equal(attachments[0].size, 2 * 1024 * 1024);
  assert.equal(blob.privado.files.size, 1);
});
