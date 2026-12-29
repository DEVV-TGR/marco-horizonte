import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createDocument, importPage, until } from './helpers/mini-dom.mjs';

// Só adapta a serialização do formulário, que o FormData do Node não recebe de um DOM.
const NativeFormData = globalThis.FormData;
function prepare(t, html, location = { pathname: '/', search: '', hash: '' }) {
  const document = createDocument(); document.body.innerHTML = html;
  const previous = { document: globalThis.document, location: globalThis.location, history: globalThis.history, FormData: globalThis.FormData, fetch: globalThis.fetch, matchMedia: globalThis.matchMedia, visualViewport: globalThis.visualViewport };
  Object.assign(globalThis, { document, location, history: { replaceState() {} }, FormData: class extends NativeFormData {
    constructor(form) {
      super();
      if (!form) return;
      for (const input of form.querySelectorAll('input, select, textarea')) {
        const name = input.getAttribute('name') ?? input.name;
        if (!name || input.disabled) continue;
        if ((input.getAttribute('type') ?? input.type) === 'checkbox' && !input.checked) continue;
        this.append(name, input.file ?? input.value ?? '');
      }
    }
  } });
  t.after(() => Object.assign(globalThis, previous));
  return document;
}

for (const kind of ['message', 'career']) {
  test(`${kind}: resposta inesperada conserva campos e CV; só a confirmação válida limpa o formulário`, async t => {
    const file = kind === 'message' ? 'public/contactos/index.html' : 'public/trabalhe-connosco/index.html';
    const html = fs.readFileSync(file, 'utf8').match(/<form[\s\S]*?<\/form>/)[0];
    const document = prepare(t, html);
    const form = document.querySelector('form');
    const feedback = form.querySelector('[data-form-feedback]');
    const button = form.querySelector('[type=submit]');
    let response = () => new Response('<html>Manutenção</html>', { headers: { 'Content-Type': 'text/html' } });
    globalThis.fetch = async path => path === '/api/communications/config'
      ? Response.json({ available: true, testMode: false })
      : path === '/data/lojas.json' ? Response.json([{ id: '1', nome: 'Loja sintética' }]) : response();
    await importPage(fs, 'public/js/forms.js');
    await until(() => !button.disabled);
    for (const name of ['name', 'email', 'message', 'category']) {
      const input = form.querySelector(`[name=${name}]`); if (input) input.value = `valor-${name}`;
    }
    form.querySelector('[name=privacy]').checked = true;
    let cv;
    if (kind === 'career') {
      const store = form.querySelector('[data-store-checks]').querySelector('input');
      store.checked = true; store.value = '1';
      cv = new File(['%PDF-1.4\n%%EOF'], 'teste.pdf', { type: 'application/pdf' });
      form.querySelector('[name=cv]').file = cv;
    }
    let resets = 0;
    form.reset = () => {
      resets++;
      for (const input of form.querySelectorAll('input, textarea')) { input.value = ''; input.file = undefined; input.checked = false; }
    };
    const submit = async () => {
      form.dispatchEvent({ type: 'submit', preventDefault() {} });
      await until(() => !form.hasAttribute('aria-busy'));
    };
    await submit();
    assert.equal(resets, 0);
    assert.equal(form.querySelector('[name=message]').value, 'valor-message');
    assert.equal(form.querySelector('[name=email]').value, 'valor-email');
    if (cv) assert.equal(form.querySelector('[name=cv]').file, cv);
    assert.equal(feedback.classList.contains('is-error'), true);
    assert.equal(button.disabled, false);
    response = () => Response.json({ message: 'Pedido registado.' });
    await submit();
    assert.equal(resets, 1);
    assert.equal(form.querySelector('[name=message]').value, '');
    assert.equal(feedback.textContent, 'Pedido registado.');
    assert.equal(feedback.classList.contains('is-error'), false);
    assert.equal(button.disabled, false);
  });
}

for (const action of ['confirm', 'unsubscribe']) {
  test(`newsletter ${action}: resposta inesperada conserva a ação; confirmação válida esconde o botão`, async t => {
    const document = prepare(t, fs.readFileSync('public/newsletter/index.html', 'utf8'), { pathname: '/newsletter/', search: `?action=${action}`, hash: '#token=sintetico' });
    let valid = false;
    globalThis.fetch = async () => valid ? Response.json({ message: 'Operação confirmada.' }) : Response.json({});
    await importPage(fs, 'public/js/forms.js');
    const form = document.querySelector('[data-newsletter-action]'), button = form.querySelector('button');
    await form.onsubmit({ preventDefault() {} });
    assert.equal(button.hidden, false);
    assert.equal(button.disabled, false);
    assert.equal(form.querySelector('[data-form-feedback]').classList.contains('is-error'), true);
    valid = true;
    await form.onsubmit({ preventDefault() {} });
    assert.equal(button.hidden, true);
    assert.equal(form.querySelector('[data-form-feedback]').textContent, 'Operação confirmada.');
  });
}

const BROKEN_CV = 'Não foi possível ler o currículo. Guarde-o novamente em PDF e tente outra vez.';

// Formulário aberto e pronto a enviar, com o que foi pedido ao servidor em `sent`.
async function openForm(t, file, reply = () => Response.json({ message: 'Pedido registado.' })) {
  const document = prepare(t, fs.readFileSync(file, 'utf8').match(/<form[\s\S]*?<\/form>/)[0]);
  const form = document.querySelector('form'), sent = [];
  globalThis.fetch = async (path, init) => {
    if (path === '/api/communications/config') return Response.json({ available: true, testMode: false });
    if (path === '/data/lojas.json') return Response.json([{ id: '1', nome: 'Loja sintética' }]);
    sent.push([path, init]);
    return reply();
  };
  form.reset = () => { for (const input of form.querySelectorAll('input, textarea')) { input.value = ''; input.file = undefined; input.checked = false; } };
  await importPage(fs, 'public/js/forms.js');
  await until(() => !form.querySelector('[type=submit]').disabled);
  const submit = async () => {
    form.dispatchEvent({ type: 'submit', preventDefault() {} });
    await until(() => !form.hasAttribute('aria-busy'));
  };
  return { document, form, sent, submit, feedback: form.querySelector('[data-form-feedback]') };
}

test('candidatura: um PDF estragado não é enviado e os campos mantêm-se; um PDF completo segue', async t => {
  const { form, sent, submit, feedback } = await openForm(t, 'public/trabalhe-connosco/index.html');
  form.querySelector('[name=name]').value = 'Nome de teste';
  form.querySelector('[name=email]').value = 'teste@example.test';
  form.querySelector('[name=privacy]').checked = true;
  const store = form.querySelector('[data-store-checks]').querySelector('input');
  store.checked = true; store.value = '1';
  const input = form.querySelector('[name=cv]');
  for (const parts of [['%PDF-1.4\n'], ['%PDF-1.4\n', 'x'.repeat(5000)], ['%PDF-1.4\n%%EOF\n', ' '.repeat(2048)]]) {
    const cv = new File(parts, 'curriculo.pdf', { type: 'application/pdf' });
    input.file = cv;
    await submit();
    assert.equal(sent.length, 0);
    assert.equal(feedback.textContent, BROKEN_CV);
    assert.equal(feedback.classList.contains('is-error'), true);
    assert.equal(form.querySelector('[name=name]').value, 'Nome de teste');
    assert.equal(form.querySelector('[name=email]').value, 'teste@example.test');
    assert.equal(form.querySelector('[name=privacy]').checked, true);
    assert.equal(store.checked, true);
    assert.equal(input.file, cv);
    assert.equal(form.querySelector('[type=submit]').disabled, false);
  }
  input.file = new File(['%PDF-1.4\n', 'x'.repeat(5000), '\n%%EOF\n', 'bytes a mais'], 'curriculo.pdf', { type: 'application/pdf' });
  await submit();
  assert.deepEqual(sent.map(([path]) => path), ['/api/careers']);
  assert.equal(feedback.textContent, 'Pedido registado.');
});

// No iPhone, enviar com Enter a partir do e-mail deixava a confirmação fora do ecrã.
for (const [name, { rect, header, reduced = false, view = { offsetTop: 0, height: 600 }, expected }] of Object.entries({
  'abaixo do ecrã': { rect: { top: 900, bottom: 950 }, expected: 'smooth' },
  'acima do ecrã': { rect: { top: -80, bottom: -30 }, expected: 'smooth' },
  'tapada pelo teclado': { rect: { top: 400, bottom: 450 }, view: { offsetTop: 0, height: 350 }, expected: 'smooth' },
  'tapada pelo cabeçalho fixo': { rect: { top: 40, bottom: 90 }, header: 85, expected: 'smooth' },
  'fora do ecrã, com movimento reduzido': { rect: { top: 900, bottom: 950 }, reduced: true, expected: 'instant' },
  'já visível': { rect: { top: 100, bottom: 150 }, header: 85, expected: null }
})) {
  test(`mensagem depois do envio ${name}: ${expected ? 'é trazida à vista' : 'a página não se mexe'}`, async t => {
    const { document, form, submit, feedback } = await openForm(t, 'public/contactos/index.html');
    if (header) {
      const bar = document.createElement('header'); bar.className = 'header';
      bar.getBoundingClientRect = () => ({ top: 0, bottom: header });
      document.body.prepend(bar);
    }
    globalThis.visualViewport = view;
    globalThis.matchMedia = query => ({ matches: reduced && query === '(prefers-reduced-motion: reduce)' });
    const scrolls = [];
    feedback.getBoundingClientRect = () => rect;
    feedback.scrollIntoView = options => scrolls.push(options);
    form.querySelector('[name=message]').value = 'Olá';
    await submit();
    assert.equal(feedback.textContent, 'Pedido registado.');
    assert.equal(document.activeElement, feedback);
    assert.deepEqual(scrolls, expected ? [{ block: 'center', behavior: expected }] : []);
  });
}

test('uma falha ao carregar a página mostra a mensagem sem deslocar o visitante até ao formulário', async t => {
  const document = prepare(t, fs.readFileSync('public/contactos/index.html', 'utf8').match(/<form[\s\S]*?<\/form>/)[0]);
  const feedback = document.querySelector('[data-form-feedback]'), scrolls = [];
  globalThis.visualViewport = { offsetTop: 0, height: 600 };
  globalThis.matchMedia = () => ({ matches: false });
  feedback.getBoundingClientRect = () => ({ top: 900, bottom: 950 });
  feedback.scrollIntoView = options => scrolls.push(options);
  globalThis.fetch = async () => new Response('', { status: 503 });
  await importPage(fs, 'public/js/forms.js');
  await until(() => feedback.textContent !== '');
  assert.deepEqual(scrolls, []);
});
