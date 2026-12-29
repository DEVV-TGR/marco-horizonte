// Tarefa 7: formulários públicos (mensagens e candidaturas).
// Porta os casos de formulários de tests/test_communications.py e acrescenta os casos do plano.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../../server/app.js';
import { notification, ready } from '../../server/communications/forms.js';
import { renderHtml } from '../../server/communications/template.js';
import { loadConfig } from '../../server/config.js';
import { BASE } from '../../server/content/base.js';
import { createTestDb } from './helpers/db.mjs';
import { createFakeBlob } from './helpers/fake-blob.mjs';
import { devEnv, prodEnv } from './helpers/request.mjs';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const SITE = 'https://marcohorizonte.pt';
const DEV_ORIGIN = 'http://localhost:3000';
const MB = 1024 * 1024;
const PDF = Buffer.from('%PDF-1.4\nCurrículo de teste\n%%EOF\n');
const LOCAL_OK = 'Pedido registado para teste na caixa de saída local. Não foi enviado por e-mail.';
const SMTP_OK = 'Pedido registado. A equipa irá recebê-lo por e-mail.';
const UNAVAILABLE = 'Os formulários estão temporariamente indisponíveis. Contacte a sua loja.';
const CHECK = 'Verifique os campos do formulário.';
const REQUIRED = 'Preencha todos os campos obrigatórios.';
const BAD_CV = 'Envie o currículo em PDF, até 4 MB.';
const BROKEN_CV = 'Não foi possível ler o currículo. Guarde-o novamente em PDF e tente outra vez.';
const STORE_ERROR = 'Selecione lojas válidas.';
const SAVE_ERROR = 'Não foi possível registar o pedido. Tente novamente.';
const MESSAGE = { name: 'Teste', email: 'Person@Example.test', message: 'Sugestão', category: 'Sugestão', stores: ['1'], privacy: true };
const CAREER = { name: 'Teste', email: 'person@example.test', phone: '+351 912 345 678', message: 'Disponível já.', stores: ['1', '9'], privacy: 'true' };

// Produção completa, com SMTP e destinos. O legal da base está aprovado desde 14/12/2026; quem fecha os formulários é MH_LEGAL_READY=0.
const SMTP_ENV = {
  MH_MAIL_MODE: 'smtp',
  MH_SMTP_HOST: 'smtp.example.test',
  MH_MAIL_FROM: 'Marco Horizonte <suporte@example.test>',
  MH_MESSAGES_EMAIL: 'atendimento@example.test',
  MH_CAREERS_EMAIL: 'recrutamento@example.test',
  MH_TEST_EMAIL: 'testes@example.test',
  MH_PRIVACY_EMAIL: 'privacidade@example.test',
  MH_OPERATOR_NAME: 'Operador de teste',
  MH_OPERATOR_ADDRESS: 'Morada de teste',
  MH_LEGAL_READY: '1'
};
const APPROVED = { ...BASE.legal, status: 'approved', productionApproved: true };

let ipCounter = 0;
const nextIp = () => `198.51.100.${(++ipCounter % 250) + 1}`;

async function setup(env = devEnv) {
  const db = await createTestDb();
  const blob = createFakeBlob();
  let now = NOW;
  const deps = { config: loadConfig(env), db, blob, now: () => now, waitUntil() {} };
  const origin = deps.config.siteUrl;
  /** POST /api/messages em JSON. Cada pedido usa um IP novo, salvo indicação (o limite tem o seu próprio teste). */
  const message = (body, { ip = nextIp(), headers = {} } = {}) => handle(new Request(`${origin}/api/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-real-ip': ip, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  }), deps);
  /** POST /api/careers em multipart, como o browser: campos de texto, lojas repetidas e o CV como ficheiro. */
  const career = async (fields = CAREER, { cv = PDF, filename = 'curriculo.pdf', ip = nextIp(), origin: sent = origin, extra = [] } = {}) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      for (const item of [value].flat()) form.append(key, item);
    }
    if (cv !== null) form.append('cv', new Blob([cv], { type: 'application/pdf' }), filename);
    for (const [key, value] of extra) form.append(key, value);
    // O corpo é codificado primeiro (como chega da rede): o stream do FormData do Node lança depois de cancelado
    // quando o servidor deixa de ler a meio (413), o que não acontece com um corpo vindo da rede.
    const encoded = new Request('http://codificar.invalid/', { method: 'POST', body: form });
    const headers = { 'x-real-ip': ip, 'content-type': encoded.headers.get('content-type') };
    if (sent) headers.origin = sent;
    return handle(new Request(`${origin}/api/careers`, { method: 'POST', headers, body: Buffer.from(await encoded.arrayBuffer()) }), deps);
  };
  const submissions = async () => (await db.query('SELECT * FROM submissions ORDER BY created_at, id')).rows;
  const mail = async () => (await db.query('SELECT * FROM mail ORDER BY created_at, id')).rows;
  const cvFiles = () => [...blob.privado.files.keys()].filter(name => name.startsWith('cv/'));
  return { db, blob, deps, message, career, submissions, mail, cvFiles, setNow: value => { now = value; } };
}

async function expectError(response, status, error) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error });
}

// ---------------------------------------------------------------------------------------------
// Mensagens (POST /api/messages, JSON)
// ---------------------------------------------------------------------------------------------

test('mensagem válida em modo local: grava o pedido e põe a notificação na caixa local', async () => {
  const { message, submissions, mail } = await setup();
  const response = await message(MESSAGE);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.message, LOCAL_OK);
  assert.equal(body.testMode, true);
  assert.match(body.reference, /^[0-9a-f]{32}$/);
  const [row] = await submissions();
  assert.equal(row.id, body.reference);
  assert.equal(row.kind, 'message');
  assert.equal(row.name, 'Teste');
  assert.equal(row.email, 'person@example.test');
  assert.equal(row.phone, '');
  assert.deepEqual(row.stores, ['1']);
  assert.equal(row.category, 'Sugestão');
  assert.equal(row.message, 'Sugestão');
  assert.equal(row.cv_pathname, null);
  assert.equal(row.status, 'new');
  assert.equal(row.privacy_version, '2026-12-14');
  assert.equal(row.created_at.getTime(), NOW);
  const [queued] = await mail();
  assert.equal(queued.recipient, 'caixa-local@example.test');
  assert.equal(queued.subject, 'Marco Horizonte · Sugestão');
  assert.equal(queued.state, 'local');
  assert.equal(queued.submission_id, body.reference);
  assert.equal(queued.campaign_id, null);
});

test('mensagem sem nome e sem loja é aceite (nome opcional; «Empresa / todas as lojas»)', async () => {
  const { message, submissions } = await setup();
  const response = await message({ ...MESSAGE, name: undefined, stores: [], category: 'Reclamação' });
  assert.equal(response.status, 200);
  const [row] = await submissions();
  assert.equal(row.name, '');
  assert.deepEqual(row.stores, []);
});

test('mensagem em modo SMTP vai para MH_MESSAGES_EMAIL, em fila, e a resposta deixa o modo de teste', async () => {
  const { message, mail } = await setup({ ...devEnv, ...SMTP_ENV });
  const response = await message(MESSAGE);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.message, SMTP_OK);
  assert.equal(body.testMode, false);
  const [queued] = await mail();
  assert.equal(queued.recipient, 'atendimento@example.test');
  assert.equal(queued.state, 'queued');
});

test('SMTP sem destino configurado, ou com destino inválido: recusado e nada é gravado', async () => {
  const missing = await setup({ ...devEnv, ...SMTP_ENV, MH_MESSAGES_EMAIL: '' });
  await expectError(await missing.message(MESSAGE), 400, 'O endereço de destino do envio ainda não foi configurado.');
  assert.deepEqual(await missing.submissions(), []);
  assert.deepEqual(await missing.mail(), []);
  const invalid = await setup({ ...devEnv, MH_MESSAGES_EMAIL: 'invalid' });
  await expectError(await invalid.message(MESSAGE), 400, 'Indique um endereço de e-mail válido.');
  assert.deepEqual(await invalid.submissions(), []);
});

test('mensagem: as mesmas validações e mensagens do Python, sem gravar nada', async () => {
  const { message, submissions, mail } = await setup();
  const cases = [
    [{ email: undefined }, REQUIRED],
    [{ email: '   ' }, REQUIRED],
    [{ email: 'sem-arroba' }, 'Indique um endereço de e-mail válido.'],
    [{ email: 'a b@example.test' }, 'Indique um endereço de e-mail válido.'],
    [{ email: `${'a'.repeat(250)}@x.pt` }, CHECK],
    [{ message: '' }, REQUIRED],
    [{ message: 'x'.repeat(5001) }, CHECK],
    [{ message: 'com\u0000nulo' }, CHECK],
    [{ message: 'com\rretorno' }, CHECK],
    [{ name: 42 }, CHECK],
    [{ name: 'x'.repeat(121) }, CHECK],
    [{ name: 'só\ud800metade' }, CHECK],
    [{ privacy: false }, 'Confirme a leitura da informação de privacidade.'],
    [{ privacy: 'true' }, 'Confirme a leitura da informação de privacidade.'],
    [{ stores: ['desconhecida'] }, STORE_ERROR],
    [{ stores: ['1', '2'] }, STORE_ERROR],
    [{ stores: '1' }, STORE_ERROR],
    [{ stores: [1] }, STORE_ERROR],
    [{ category: 'Outro' }, 'Selecione o tipo de mensagem.'],
    [{ category: undefined }, 'Selecione o tipo de mensagem.']
  ];
  for (const [changes, error] of cases) {
    const response = await message({ ...MESSAGE, ...changes });
    assert.equal(response.status, 400, JSON.stringify(changes));
    assert.equal((await response.json()).error, error, JSON.stringify(changes));
  }
  // Até 5000 caracteres (contados como no Python, por carácter e não por unidade UTF-16), com mudanças de linha.
  assert.equal((await message({ ...MESSAGE, message: `${'😀'.repeat(4998)}\n\t` })).status, 200);
  assert.equal((await submissions()).length, 1);
  assert.equal((await mail()).length, 1);
});

test('mensagem: corpo acima de 64 KB → 413; JSON inválido → 400; Content-Type errado → 403', async () => {
  const { message, submissions } = await setup();
  await expectError(await message({ ...MESSAGE, message: 'x'.repeat(70 * 1024) }), 413, 'O pedido excede o limite permitido.');
  await expectError(await message('{"email":'), 400, 'Pedido inválido.');
  await expectError(await message(MESSAGE, { headers: { 'content-type': 'text/plain' } }), 403, 'Pedido não permitido.');
  assert.deepEqual(await submissions(), []);
});

test('notificação da mensagem: os dados do pedido e os nomes das lojas; a da candidatura só a referência', () => {
  const reference = 'a'.repeat(32);
  const config = loadConfig(devEnv);
  const { html: _m, ...sent } = notification('message', { reference, category: 'Reclamação', name: 'Ana', email: 'ana@example.test', phone: '', stores: ['5'], message: 'Texto' }, config);
  assert.deepEqual(sent, {
    subject: 'Marco Horizonte · Reclamação',
    body: `Reclamação\nNome: Ana\nE-mail: ana@example.test\nTelefone: Não indicado\nLojas: Mercearia da Cidade\nReferência: ${reference}\n\nTexto`
  });
  assert.equal(notification('message', { reference, category: 'Comentário', name: '', email: 'x@y.pt', phone: '', stores: [], message: 'T' }, config).body.split('\n')[4], 'Lojas: Empresa / todas as lojas');
  const { html: _c, ...career } = notification('career', { reference, category: 'Candidatura', name: 'Ana', email: 'ana@example.test', phone: '912345678', stores: ['1', '9'], message: 'Olá' }, config);
  assert.deepEqual(career, { subject: 'Marco Horizonte · Candidatura', body: `Foi registada uma candidatura. Consulte-a na área de gestão.\nReferência: ${reference}` });
});

test('notification devolve HTML escapado', () => {
  const reference = 'b'.repeat(32);
  const config = loadConfig(devEnv);
  const render = ({ subject, html }) => renderHtml(config, { subject, ...html });
  const html = render(notification('message', { reference, category: 'Sugestão', name: 'Ana', email: 'ana@example.test', phone: '', stores: ['5'], message: 'Olá <script>x</script> & adeus' }, config));
  assert.ok(html.includes('Olá &lt;script&gt;x&lt;/script&gt; &amp; adeus'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('mailto:ana@example.test'));
  assert.ok(html.includes('Para responder a esta pessoa, basta responder a este e-mail.'));
  assert.ok(!html.includes('.jpg'));
  const career = render(notification('career', { reference, category: 'Candidatura', name: 'Ana', email: 'ana@example.test', phone: '', stores: ['1'], message: '' }, config));
  assert.ok(career.includes('Nova candidatura'));
  assert.ok(career.includes(`${config.siteUrl}/login/`));
  assert.ok(career.includes(reference));
});

test('notification codifica o endereço do visitante no mailto:', () => {
  const config = loadConfig(devEnv);
  const { subject, html } = notification('message', { reference: 'c'.repeat(32), category: 'Sugestão', name: 'Ana', email: 'a?cc=b%40x.pt@site.pt', phone: '', stores: ['5'], message: 'Olá' }, config);
  const out = renderHtml(config, { subject, ...html });
  assert.ok(out.includes('href="mailto:a%3Fcc%3Db%2540x.pt@site.pt"'), out);
  assert.ok(!out.includes('mailto:a?cc='));  // o texto visível mantém o endereço tal como foi escrito
  // O domínio também é codificado: `?`, `&`, `=` e `%` passam a validação do endereço.
  const domain = notification('message', { reference: 'c'.repeat(32), category: 'Sugestão', name: 'Ana', email: 'a@x.pt?cc=evil%40y.pt&body=oi', phone: '', stores: ['5'], message: 'Olá' }, config);
  const out2 = renderHtml(config, { subject: domain.subject, ...domain.html });
  assert.ok(out2.includes('href="mailto:a@x.pt%3Fcc%3Devil%2540y.pt%26body%3Doi"'), out2);
  assert.ok(!out2.includes('mailto:a@x.pt?'));
});

// ---------------------------------------------------------------------------------------------
// Candidaturas (POST /api/careers, multipart)
// ---------------------------------------------------------------------------------------------

test('candidatura válida: o CV vai para o Blob privado em cv/<id>.pdf e o nome do ficheiro do visitante nunca é usado', async () => {
  const { career, submissions, mail, cvFiles, blob } = await setup();
  const response = await career(CAREER, { filename: '../../cv.pdf' });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.message, LOCAL_OK);
  assert.equal(body.testMode, true);
  const [row] = await submissions();
  assert.equal(row.kind, 'career');
  assert.equal(row.cv_pathname, `cv/${body.reference}.pdf`);
  assert.deepEqual(row.stores, ['1', '9']);
  assert.equal(row.category, 'Candidatura');
  assert.equal(row.phone, '+351 912 345 678');
  assert.deepEqual(cvFiles(), [`cv/${body.reference}.pdf`]);
  const file = blob.privado.files.get(`cv/${body.reference}.pdf`);
  assert.deepEqual(file.body, PDF);
  assert.equal(file.contentType, 'application/pdf');
  assert.equal(file.options.allowOverwrite, false);
  // Só o store privado recebe CV.
  assert.deepEqual([...blob.publico.files.keys()], []);
  const [queued] = await mail();
  assert.equal(queued.subject, 'Marco Horizonte · Candidatura');
  assert.equal(queued.submission_id, body.reference);
});

test('candidatura: mudanças de linha do multipart (CRLF) ficam como na versão JSON (LF)', async () => {
  const { career, submissions } = await setup();
  // O FormData envia as mudanças de linha como CRLF, tal como o browser.
  assert.equal((await career({ ...CAREER, message: 'linha 1\nlinha 2' })).status, 200);
  assert.equal((await submissions())[0].message, 'linha 1\nlinha 2');
});

test('candidatura: CV com 4 MB passa; 4 MB + 1 byte, sem %PDF- ou sem .pdf é recusado e nada é gravado no Blob', async () => {
  const { career, submissions, cvFiles } = await setup();
  // O enchimento fica antes do fim do PDF: um %%EOF seguido de megabytes de espaços não é um PDF plausível.
  const start = Buffer.from('%PDF-1.4\n'), end = Buffer.from('\n%%EOF\n');
  const exact = Buffer.concat([start, Buffer.alloc(4 * MB - start.length - end.length, 0x20), end]);
  assert.equal((await career(CAREER, { cv: exact })).status, 200);
  assert.equal(cvFiles().length, 1);
  const cases = [
    { cv: Buffer.concat([exact, Buffer.from(' ')]) },
    { cv: Buffer.from('não é um PDF, só texto') },
    { cv: Buffer.from('%PDF-') },
    { filename: 'cv.exe' },
    { filename: 'cv.pdf.exe' }
  ];
  for (const options of cases) await expectError(await career(CAREER, options), 400, BAD_CV);
  assert.equal(cvFiles().length, 1);
  assert.equal((await submissions()).length, 1);
});

test('candidatura: PDF estragado (cortado, só o cabeçalho, lixo com cabeçalho) → 400 e nada é gravado no Blob nem na base', async () => {
  const { career, submissions, mail, cvFiles } = await setup();
  const whole = Buffer.from(`%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\n${'conteúdo da página\n'.repeat(400)}trailer <</Root 1 0 R>>\n%%EOF\n`);
  const cases = {
    'cortado a meio': whole.subarray(0, whole.length / 2),
    'só o cabeçalho': Buffer.from('%PDF-1.4\n'),
    'lixo com cabeçalho': Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5000, 0xa7)]),
    '%%EOF antes dos últimos 2048 bytes': Buffer.concat([PDF, Buffer.alloc(2048, 0x20)])
  };
  for (const [name, cv] of Object.entries(cases)) {
    const response = await career(CAREER, { cv });
    assert.equal(response.status, 400, name);
    assert.deepEqual(await response.json(), { error: BROKEN_CV }, name);
  }
  assert.deepEqual(cvFiles(), []);
  assert.deepEqual(await submissions(), []);
  assert.deepEqual(await mail(), []);
  // O mesmo ficheiro, inteiro, passa.
  assert.equal((await career(CAREER, { cv: whole })).status, 200);
});

test('candidatura: aceita bytes depois de %%EOF e PDF com ações, scripts, anexos ou muitas páginas (as regras do folheto não se aplicam)', async () => {
  const { career, submissions, cvFiles } = await setup();
  const accepted = [
    Buffer.concat([PDF, Buffer.from('\r\n\0\0 bytes a mais')]),
    Buffer.from('%PDF-1.7\n1 0 obj <</Type /Catalog /OpenAction 2 0 R /AA <<>>>> endobj\n2 0 obj <</S /JavaScript /JS (x)>> endobj\n3 0 obj <</EmbeddedFiles 4 0 R>> endobj\n%%EOF\n'),
    Buffer.from(`%PDF-1.7\n${'<</Type /Page>>\n'.repeat(60)}%%EOF`)
  ];
  for (const cv of accepted) assert.equal((await career(CAREER, { cv })).status, 200);
  assert.equal(cvFiles().length, accepted.length);
  assert.equal((await submissions()).length, accepted.length);
});

test('candidatura: as mesmas validações e mensagens do Python, sem gravar nada', async () => {
  const { career, submissions, mail, cvFiles } = await setup();
  const cases = [
    [{ stores: [] }, {}, STORE_ERROR],
    [{ stores: ['1', '1'] }, {}, STORE_ERROR],
    [{ stores: ['99'] }, {}, STORE_ERROR],
    [{ name: '' }, {}, REQUIRED],
    [{ phone: 'liga-me' }, {}, 'Indique um telefone válido ou deixe-o em branco.'],
    [{ phone: '12345' }, {}, 'Indique um telefone válido ou deixe-o em branco.'],
    [{ privacy: undefined }, {}, 'Confirme a leitura da informação de privacidade.'],
    [{ privacy: 'on' }, {}, 'Confirme a leitura da informação de privacidade.'],
    [{}, { cv: null }, REQUIRED],
    // Campo de ficheiro vazio, como o browser o envia sem ficheiro escolhido.
    [{}, { cv: Buffer.alloc(0), filename: '' }, REQUIRED],
    [{}, { extra: [['cv', 'texto em vez de ficheiro']] }, CHECK],
    [{}, { extra: [['email', 'outro@example.test']] }, CHECK],
    [{}, { extra: [['stores', new Blob(['x'])]] }, STORE_ERROR]
  ];
  for (const [changes, options, error] of cases) {
    const fields = Object.fromEntries(Object.entries({ ...CAREER, ...changes }).filter(([, value]) => value !== undefined));
    const response = await career(fields, options);
    assert.equal(response.status, 400, JSON.stringify(changes));
    assert.equal((await response.json()).error, error, JSON.stringify(changes));
  }
  assert.deepEqual(await submissions(), []);
  assert.deepEqual(await mail(), []);
  assert.deepEqual(cvFiles(), []);
});

test('/api/careers sem Origin, com Origin de outro domínio ou em JSON → 403, sem gravar nada', async () => {
  const { career, submissions, cvFiles, deps } = await setup(prodEnv);
  await expectError(await career(CAREER, { origin: null }), 403, 'Pedido não permitido.');
  await expectError(await career(CAREER, { origin: 'https://outro.example' }), 403, 'Pedido não permitido.');
  const asJson = await handle(new Request(`${SITE}/api/careers`, { method: 'POST', headers: { 'content-type': 'application/json', origin: SITE }, body: JSON.stringify(CAREER) }), deps);
  await expectError(asJson, 403, 'Pedido não permitido.');
  assert.deepEqual(await submissions(), []);
  assert.deepEqual(cvFiles(), []);
});

test('/api/messages com Origin de outro domínio → 403', async () => {
  const { message, submissions } = await setup();
  await expectError(await message(MESSAGE, { headers: { origin: 'https://outro.example' } }), 403, 'Pedido não permitido.');
  assert.deepEqual(await submissions(), []);
});

test('candidatura acima de 4,5 MB → 413 sem gravar nada', async () => {
  const { career, submissions, cvFiles } = await setup();
  const big = Buffer.concat([PDF, Buffer.alloc(4_500_001, 0x20)]);
  await expectError(await career(CAREER, { cv: big }), 413, 'O pedido excede o limite permitido.');
  assert.deepEqual(await submissions(), []);
  assert.deepEqual(cvFiles(), []);
});

// ---------------------------------------------------------------------------------------------
// Proteções: honeypot, limite por IP, falhas a meio
// ---------------------------------------------------------------------------------------------

test('honeypot website preenchido: recusado nos dois formulários, sem gravar nada', async () => {
  const { message, career, submissions, cvFiles } = await setup();
  await expectError(await message({ ...MESSAGE, website: 'http://spam.example' }), 400, 'Não foi possível aceitar o pedido.');
  await expectError(await career({ ...CAREER, website: 'http://spam.example' }), 400, 'Não foi possível aceitar o pedido.');
  assert.deepEqual(await submissions(), []);
  assert.deepEqual(cvFiles(), []);
  // Vazio (como o browser envia) passa.
  assert.equal((await message({ ...MESSAGE, website: '' })).status, 200);
});

test('11.º pedido do mesmo IP em 10 min → «Demasiados pedidos…»; outro IP passa; a janela termina; o IP nunca é guardado', async () => {
  const { message, career, db, setNow } = await setup();
  const ip = '203.0.113.50';
  // Contam todos os pedidos, válidos ou não, nos dois formulários (como no Python).
  for (let i = 0; i < 5; i += 1) assert.equal((await message(MESSAGE, { ip })).status, 200);
  for (let i = 0; i < 4; i += 1) assert.equal((await message({ ...MESSAGE, privacy: false }, { ip })).status, 400);
  assert.equal((await career(CAREER, { ip })).status, 200);
  const blocked = await message(MESSAGE, { ip });
  await expectError(blocked, 429, 'Demasiados pedidos. Aguarde dez minutos e tente novamente.');
  assert.equal(blocked.headers.get('retry-after'), '600');
  await expectError(await career(CAREER, { ip }), 429, 'Demasiados pedidos. Aguarde dez minutos e tente novamente.');
  assert.equal((await message(MESSAGE, { ip: '203.0.113.51' })).status, 200);
  setNow(NOW + 600_000);
  assert.equal((await message(MESSAGE, { ip })).status, 200);
  const { rows } = await db.query("SELECT bucket, key_hash FROM rate_limits WHERE bucket = 'forms'");
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.match(row.key_hash, /^[0-9a-f]{64}$/);
    assert.ok(!row.key_hash.includes('203.0.113'));
  }
});

test('erro da base de dados depois de gravar o CV: o CV é apagado, nada fica na base e o log não tem dados pessoais', async () => {
  const { career, db, submissions, cvFiles } = await setup();
  await db.query('DROP TABLE mail');
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    await expectError(await career(CAREER), 503, SAVE_ERROR);
  } finally {
    console.error = original;
  }
  assert.deepEqual(cvFiles(), []);
  assert.deepEqual(await submissions(), []);
  assert.ok(logged.length > 0);
  for (const line of logged) {
    for (const secret of ['person@example.test', 'Teste', '912', 'curriculo']) assert.ok(!line.includes(secret), line);
  }
});

test('Blob privado em baixo: 503 e nada é gravado na base', async () => {
  const { career, blob, submissions, mail } = await setup();
  blob.privado.failNext = 'put';
  await expectError(await career(CAREER), 503, SAVE_ERROR);
  assert.deepEqual(await submissions(), []);
  assert.deepEqual(await mail(), []);
});

// ---------------------------------------------------------------------------------------------
// Disponibilidade (decisão D9) e /api/communications/config
// ---------------------------------------------------------------------------------------------

test('produção com MH_LEGAL_READY=0: formulários indisponíveis e /api/communications/config → available:false', async () => {
  const { deps, message, career, submissions, cvFiles } = await setup({ ...prodEnv, ...SMTP_ENV, MH_LEGAL_READY: '0' });
  const config = await handle(new Request(`${SITE}/api/communications/config`), deps);
  assert.equal(config.status, 200);
  assert.equal(config.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await config.json(), { available: false, testMode: false, privacyVersion: '2026-12-14' });
  await expectError(await message(MESSAGE), 400, UNAVAILABLE);
  await expectError(await career(CAREER), 400, UNAVAILABLE);
  assert.deepEqual(await submissions(), []);
  assert.deepEqual(cvFiles(), []);
});

test('/api/communications/config fora de produção: disponível e em modo de teste com MH_MAIL_MODE=local', async () => {
  const { deps } = await setup();
  const response = await handle(new Request(`${DEV_ORIGIN}/api/communications/config`), deps);
  assert.deepEqual(await response.json(), { available: true, testMode: true, privacyVersion: '2026-12-14' });
});

test('ready: em produção exige SMTP, MH_LEGAL_READY, HTTPS, legal aprovado, destinos, privacidade e operador', () => {
  const full = loadConfig({ ...prodEnv, ...SMTP_ENV });
  assert.equal(ready(full, APPROVED), true);
  assert.equal(ready(full, BASE.legal), true); // legal da base aprovado a 14/12/2026
  assert.equal(ready(loadConfig({ ...prodEnv, ...SMTP_ENV, MH_LEGAL_READY: '0' }), BASE.legal), false);
  assert.equal(ready(full, { ...APPROVED, productionApproved: false }), false);
  assert.equal(ready(full, { ...APPROVED, status: 'draft' }), false);
  const without = changes => ready(loadConfig({ ...prodEnv, ...SMTP_ENV, ...changes }), APPROVED);
  for (const changes of [
    { MH_MAIL_MODE: 'local' },
    { MH_LEGAL_READY: '0' },
    { MH_MESSAGES_EMAIL: '' },
    { MH_CAREERS_EMAIL: '' },
    { MH_CAREERS_EMAIL: 'invalido' },
    { MH_PRIVACY_EMAIL: '' },
    { MH_PRIVACY_EMAIL: 'invalido' },
    { MH_OPERATOR_NAME: '' },
    { MH_OPERATOR_ADDRESS: '' },
    { MH_SMTP_HOST: '' },
    { MH_MAIL_FROM: '' }
  ]) assert.equal(without(changes), false, JSON.stringify(changes));
  // Fora de produção está sempre disponível (como no Python).
  assert.equal(ready(loadConfig(devEnv), BASE.legal), true);
});
