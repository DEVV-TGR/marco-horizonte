import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createDocument, importPage, until } from './helpers/mini-dom.mjs';

// Só adapta a serialização do formulário, que o FormData do Node não recebe de um DOM.
const NativeFormData = globalThis.FormData;
function prepare(t, html, location = { pathname: '/', search: '', hash: '' }) {
  const document = createDocument(); document.body.innerHTML = html;
  const previous = { document: globalThis.document, location: globalThis.location, history: globalThis.history, FormData: globalThis.FormData, fetch: globalThis.fetch };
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
