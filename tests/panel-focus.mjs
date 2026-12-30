// Foco do teclado no painel (Tarefa 13): depois de uma ação, quem usa só o teclado continua no mesmo sítio.
// Defeitos encontrados no navegador: «Marcar como tratado» voltava ao separador Mensagens e o foco caía no body.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createDocument, until } from './helpers/mini-dom.mjs';
import { importPage } from './helpers/mini-dom.mjs';

const submission = (id, kind, extra = {}) => ({ id, kind, status: 'new', name: `Pessoa ${id}`, email: `${id}@example.test`, phone: '', category: kind === 'career' ? 'Candidatura' : 'Pedido', stores: '["1"]', created: 1797000000, message: 'Texto sintético.', filename: kind === 'career' ? 'cv.pdf' : null, ...extra });

function server() {
  const data = {
    config: { available: true, testMode: false }, counts: { active: 1, pending: 0 },
    submissions: [submission('m1', 'message'), submission('c1', 'career'), submission('c2', 'career')],
    subscribers: [], campaigns: [], mail: [{ id: 'mail1', subject: 'Confirme', recipient: 'x@example.test', created: 1797000000, state: 'local', error: null }]
  };
  const reply = (value, status = 200) => Response.json(value, { status });
  const fetch = async (path, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (path === '/api/communications') return reply(structuredClone(data));
    if (path === '/api/communications/status') { data.submissions.find(s => s.id === body.id).status = body.status; return reply({ ok: true }); }
    if (path === '/api/communications/delete') { data.submissions = data.submissions.filter(s => s.id !== body.id); return reply({ ok: true }); }
    if (path.startsWith('/api/communications/mail/mail1?preview=1')) return reply({ subject: 'Confirme', body: 'Texto' });
    throw new Error(`Pedido inesperado no teste: ${path}`);
  };
  return { data, fetch };
}

async function panel(mode = 'inbox') {
  const document = createDocument();
  const { fetch } = server();
  Object.assign(globalThis, { document, fetch, location: { origin: 'http://localhost' } });
  const { renderCommunications } = await importPage(fs, 'privado/js/panel-communications.js', { 'utils.js': 'public/js/utils.js', 'forms.js': 'public/js/forms.js' });
  const container = document.createElement('div');
  document.body.append(container);
  await renderCommunications(container, mode, [{ id: '1', nome: 'Lousada' }]);
  const tab = kind => container.querySelector(`[data-inbox-tab="${kind}"]`);
  return { document, container, tab };
}

test('«Marcar como tratado» mantém o separador Candidaturas e devolve o foco ao botão da mesma linha', async () => {
  const { document, container, tab } = await panel();
  tab('career').click();
  const button = container.querySelector('[data-handle="c2"]');
  button.focus();
  button.click();
  await until(() => container.querySelector('[data-handle="c2"]')?.textContent === 'Marcar como não lida', 'novo estado');
  assert.equal(tab('career').getAttribute('aria-pressed'), 'true');
  assert.equal(tab('message').getAttribute('aria-pressed'), 'false');
  assert.equal(container.querySelector('[data-handle="m1"]'), null, 'a lista continua a mostrar só candidaturas');
  const again = container.querySelector('[data-handle="c2"]');
  assert.equal(document.activeElement, again);
  assert.equal(again.closest('details').open, true, 'o pedido continua aberto');
});

test('eliminar um pedido mantém o separador e põe o foco na mensagem de confirmação', async () => {
  const { document, container, tab } = await panel();
  tab('career').click();
  container.querySelector('[data-delete="c1"]').click();
  const dialog = container.querySelector('dialog');
  dialog.querySelector('[data-confirm]').click();
  await until(() => !container.querySelector('[data-delete="c1"]') && !container.querySelector('dialog'), 'pedido eliminado');
  assert.equal(tab('career').getAttribute('aria-pressed'), 'true');
  assert.ok(container.querySelector('[data-delete="c2"]'));
  const feedback = container.querySelector('[data-comms-feedback]');
  assert.equal(document.activeElement, feedback);
  assert.equal(feedback.textContent, 'Pedido eliminado.');
});

test('«Atualizar» mantém o separador e devolve o foco ao botão Atualizar', async () => {
  const { document, container, tab } = await panel();
  tab('career').click();
  container.querySelector('[data-refresh]').focus();
  container.querySelector('[data-refresh]').click();
  await until(() => document.activeElement.matches('[data-refresh]'), 'foco no botão Atualizar');
  assert.equal(tab('career').getAttribute('aria-pressed'), 'true');
});

test('a mensagem de estado recebe o foco sem impedir o navegador de a mostrar', async () => {
  const { document, container, tab } = await panel();
  tab('career').click();
  container.querySelector('[data-delete="c1"]').click();
  container.querySelector('dialog').querySelector('[data-confirm]').click();
  await until(() => document.activeElement.matches('[data-comms-feedback]'), 'foco na mensagem');
  assert.deepEqual(document.activeElement.focusCalls.filter(options => options?.preventScroll), []);
});

test('os diálogos de pré-visualização têm nome acessível (aria-labelledby aponta para o título)', async () => {
  const named = dialog => {
    const id = dialog.getAttribute('aria-labelledby');
    return !!id && dialog.querySelector(`#${id}`)?.textContent.trim().length > 0;
  };
  const inbox = await panel();
  inbox.container.querySelector('[data-mail-preview="mail1"]').click();
  await until(() => inbox.container.querySelector('dialog'), 'diálogo da caixa de saída');
  assert.ok(named(inbox.container.querySelector('dialog')));

  const newsletter = await panel('newsletter');
  newsletter.container.querySelector('[data-preview]').click();
  assert.ok(named(newsletter.container.querySelector('dialog')));
});

// Funções do próprio panel.js (o módulo inteiro precisa de sessão, dados e PDF.js para arrancar).
async function inlineConfirmation() {
  const { esc } = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync('public/js/utils.js')).toString('base64')}`);
  const source = fs.readFileSync('privado/js/panel.js', 'utf8');
  const fn = name => source.match(new RegExp(`^function ${name}\\(.*$`, 'm'))?.[0] ?? '';
  const document = createDocument();
  document.body.innerHTML = '<main id="workspace" tabindex="-1"><button id="reset-store">Repor</button><div id="confirm"></div></main>';
  const context = vm.createContext({ document, e: esc, toast() {}, friendlyError: (_, fallback) => fallback, panelEvents: new AbortController() });
  vm.runInContext(`${fn('restoreFocus')}\n${fn('confirmInline')}`, context);
  const open = callback => { document.querySelector('#reset-store').focus(); context.confirmInline(document.querySelector('#confirm'), 'Repor?', callback); };
  return { document, context, source, open, buttons: () => document.querySelector('#confirm').querySelectorAll('button') };
}

test('cancelar uma confirmação do painel devolve o foco ao botão que a abriu', async () => {
  const { document, open, buttons } = await inlineConfirmation();
  open(async () => {});
  assert.equal(document.activeElement.textContent, 'Confirmar reposição');
  buttons()[1].click();
  assert.equal(document.activeElement, document.querySelector('#reset-store'));
});

test('depois de confirmar e o painel ser desenhado de novo, o foco vai para o botão equivalente ou para o conteúdo', async () => {
  const { document, open, buttons } = await inlineConfirmation();
  open(async () => { document.querySelector('#workspace').innerHTML = '<button id="reset-store">Repor</button><div id="confirm"></div>'; });
  buttons()[0].click();
  await until(() => document.activeElement !== document.body, 'foco reposto');
  assert.equal(document.activeElement, document.querySelector('#reset-store'));

  open(async () => { document.querySelector('#workspace').innerHTML = '<p>Sem botões.</p>'; });
  buttons()[0].click();
  await until(() => document.activeElement !== document.body, 'foco no conteúdo');
  assert.equal(document.activeElement, document.querySelector('#workspace'));
});

test('retirar uma publicação pede «Confirmar retirada» em todos os espaços', async () => {
  const { context, source, buttons } = await inlineConfirmation();
  const handler = pattern => source.match(pattern)?.[1] ?? assert.fail(`Ação não encontrada no painel: ${pattern}`);
  const flyer = handler(/field\('reset-flyer'\)\.onclick=(.*?\}(?:,'[^']*')?\));renderCover/);
  const slots = handler(/remove\.onclick=([\s\S]*?\n \}(?:,'[^']*')?\));/);
  const target = context.document.querySelector('#confirm');
  Object.assign(context, { field: () => target, card: { querySelector: () => target } });
  for (const shared of [true, false]) {
    context.contentClient = { shared };
    for (const code of [flyer, slots]) {
      target.replaceChildren();
      vm.runInContext(`(${code})()`, context);
      assert.equal(buttons()[0].textContent, 'Confirmar retirada');
    }
  }
});

test('depois de retirar uma publicação, a pergunta fecha-se e o foco não fica num botão desativado', async () => {
  const { document, open, buttons } = await inlineConfirmation();
  let calls = 0;
  open(async () => { calls += 1; document.querySelector('#reset-store').disabled = true; });
  buttons()[0].click();
  await until(() => buttons().length === 0, 'pergunta fechada');
  assert.equal(calls, 1);
  assert.equal(document.activeElement, document.querySelector('#workspace'));

  // Se a operação falhar, a pergunta mantém-se para se poder tentar de novo.
  document.querySelector('#reset-store').disabled = false;
  open(async () => { throw new Error('falha'); });
  buttons()[0].click();
  await until(() => buttons()[0].disabled === false, 'nova tentativa possível');
  assert.equal(buttons().length, 2);
});

// Newsletter: o envio usa o rascunho gravado, por isso não pode seguir com alterações por guardar.
async function newsletterPanel() {
  const document = createDocument(), sent = [];
  const data = {
    config: { available: true, testMode: false }, counts: { active: 2, pending: 0 }, flyerActive: true,
    submissions: [], subscribers: [], mail: [],
    campaigns: [{ id: 'k1', subject: 'Assunto', body: 'Texto antigo', flyer: false, attachments: [], state: 'draft', created: 1797000000 }]
  };
  const fetch = async (path, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (path === '/api/communications') return Response.json(structuredClone(data));
    if (path === '/api/communications/campaign') { Object.assign(data.campaigns[0], body); return Response.json({ id: 'k1', attachments: [] }); }
    if (path === '/api/communications/send' || path === '/api/communications/test') { sent.push([path.split('/').at(-1), data.campaigns[0].body]); return Response.json({ recipients: 2 }); }
    throw new Error(`Pedido inesperado no teste: ${path}`);
  };
  Object.assign(globalThis, { document, fetch, location: { origin: 'http://localhost' } });
  const { renderCommunications } = await importPage(fs, 'privado/js/panel-communications.js', { 'utils.js': 'public/js/utils.js', 'forms.js': 'public/js/forms.js' });
  const container = document.createElement('div');
  document.body.append(container);
  await renderCommunications(container, 'newsletter', []);
  const form = () => container.querySelector('[data-campaign-form]');
  return { container, sent, form, click: selector => container.querySelector(selector).click(), feedback: () => container.querySelector('[data-comms-feedback]').textContent };
}

test('newsletter: com alterações por guardar, nem o envio nem o teste seguem, e o texto fica no formulário', async () => {
  const { container, sent, form, click, feedback } = await newsletterPanel();
  form().elements.body.scrollIntoView = form().scrollIntoView = () => {};
  click('[data-edit="k1"]');
  form().elements.body.value = 'Texto novo';
  for (const action of ['send', 'test']) {
    click(`[data-${action}="k1"]`);
    assert.match(feedback(), /alterações por guardar/);
    assert.equal(container.querySelector('dialog'), null);
  }
  assert.deepEqual(sent, []);
  assert.equal(form().elements.body.value, 'Texto novo');

  await form().onsubmit({ preventDefault() {} });
  click('[data-send="k1"]');
  container.querySelector('dialog').querySelector('[data-confirm]').click();
  await until(() => sent.length === 1, 'campanha enviada');
  assert.deepEqual(sent, [['send', 'Texto novo']]);
});

test('newsletter: sem alterações por guardar, o envio continua a pedir só a confirmação', async () => {
  const { container, form, click } = await newsletterPanel();
  click('[data-send="k1"]');
  assert.ok(container.querySelector('dialog'), 'formulário vazio não bloqueia');
  container.querySelector('dialog').querySelector('[data-cancel]').click();
  form().elements.subject.value = 'Outra mensagem';
  click('[data-send="k1"]');
  assert.equal(container.querySelector('dialog'), null, 'uma mensagem nova por guardar também bloqueia');
  click('[data-new]');
  click('[data-send="k1"]');
  assert.ok(container.querySelector('dialog'), '«Novo rascunho» descarta e desbloqueia');
});

// A resposta da gravação chega quando o teste decidir, para se poder agir no painel enquanto ela não vem.
async function slowSavePanel() {
  const document = createDocument(), saves = [];
  const campaign = (id, body) => ({ id, subject: `Assunto ${id}`, body, flyer: false, attachments: [], state: 'draft', created: 1797000000 });
  const data = {
    config: { available: true, testMode: false }, counts: { active: 2, pending: 0 }, flyerActive: true,
    submissions: [], subscribers: [], mail: [], campaigns: [campaign('A', 'Texto A'), campaign('B', 'Texto B')]
  };
  const fetch = async (path, init = {}) => {
    if (path === '/api/communications') return Response.json(structuredClone(data));
    if (path !== '/api/communications/campaign') throw new Error(`Pedido inesperado no teste: ${path}`);
    const { keep, ...body } = JSON.parse(init.body);
    return new Promise(resolve => saves.push({
      body,
      accept() {
        const id = body.id ?? 'C', found = data.campaigns.find(c => c.id === id);
        if (found) Object.assign(found, body); else data.campaigns.push({ ...campaign(id, ''), ...body });
        resolve(Response.json({ id, attachments: [{ id: `anexo-${id}`, filename: `${id}.pdf`, size: 10 }] }));
      },
      reject() { resolve(Response.json({ error: 'Falhou a gravação.' }, { status: 500 })); }
    }));
  };
  Object.assign(globalThis, { document, fetch, location: { origin: 'http://localhost' } });
  const { renderCommunications } = await importPage(fs, 'privado/js/panel-communications.js', { 'utils.js': 'public/js/utils.js', 'forms.js': 'public/js/forms.js' });
  let container;
  // Mudar de secção no painel cria sempre um contentor novo.
  const open = async () => { container?.remove(); container = document.createElement('div'); document.body.append(container); await renderCommunications(container, 'newsletter', []); };
  await open();
  const find = selector => container.querySelector(selector);
  const field = name => find('[data-campaign-form]').elements[name];
  const type = (name, value) => { field(name).value = value; find('[data-campaign-form]').oninput(); };
  const save = () => find('[data-campaign-form]').onsubmit({ preventDefault() {} });
  return { data, saves, open, find, field, type, save, body: id => data.campaigns.find(c => c.id === id).body, feedback: () => find('[data-comms-feedback]').textContent };
}

test('newsletter: com a gravação de A por responder, não se troca para B nem se redesenha a secção', async () => {
  const { saves, find, field, type, save, body, feedback } = await slowSavePanel();
  find('[data-edit="A"]').click();
  type('body', 'Texto A novo');
  const saving = save();
  find('[data-edit="B"]').click();
  assert.equal(field('body').value, 'Texto A novo', '«Editar» B não faz nada durante a gravação');
  for (const selector of ['[data-refresh]', '[data-edit="A"]', '[data-test="A"]', '[data-send="B"]', '[data-new]']) assert.equal(find(selector).disabled, true, selector);
  await save();
  assert.equal(saves.length, 1, 'não começa uma segunda gravação');
  saves[0].accept();
  await saving;
  assert.match(feedback(), /Rascunho guardado/);
  assert.equal(find('[data-attachment-list]').querySelectorAll('li').length, 1);

  find('[data-edit="B"]').click();
  assert.equal(field('body').value, 'Texto B');
  assert.equal(find('[data-attachment-list]').querySelectorAll('li').length, 0, 'B não fica com os anexos de A');
  const again = save();
  saves[1].accept();
  await again;
  assert.equal(saves[1].body.id, 'B');
  assert.equal(body('A'), 'Texto A novo', 'guardar B não escreve por cima de A');
});

test('newsletter: sair da secção e voltar durante a gravação mantém o bloqueio até chegar a resposta', async () => {
  const { data, saves, open, find, field, type, save } = await slowSavePanel();
  type('subject', 'Assunto novo'); type('body', 'Texto novo');
  const saving = save();
  await open();
  assert.equal(field('body').value, 'Texto novo');
  find('[data-edit="B"]').click();
  assert.equal(field('body').value, 'Texto novo');
  saves[0].accept();
  await saving;
  assert.equal(find('[data-edit="B"]').disabled, false);
  assert.equal(field('body').disabled, false);
  const again = save();
  saves[1].accept();
  await again;
  assert.equal(saves[1].body.id, 'C', 'guardar de novo atualiza o mesmo rascunho');
  assert.equal(data.campaigns.length, 3);
});

test('newsletter: se a gravação falhar, o texto fica e os botões voltam a funcionar, mesmo depois de sair e voltar', async () => {
  for (const leave of [false, true]) {
    const { saves, open, find, field, type, save, feedback } = await slowSavePanel();
    find('[data-edit="A"]').click();
    type('body', 'Texto A novo');
    const saving = save();
    if (leave) await open();
    saves[0].reject();
    await saving;
    assert.equal(feedback(), 'Falhou a gravação.');
    assert.equal(field('body').value, 'Texto A novo');
    find('[data-send="A"]').click();
    assert.match(feedback(), /alterações por guardar/);
    find('[data-edit="B"]').click();
    assert.equal(field('body').value, 'Texto B');
  }
});
