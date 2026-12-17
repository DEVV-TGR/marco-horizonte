// Revisão final (I4): com os formulários fechados (`available:false`), o visitante vê logo no topo que não pode
// enviar e os campos ficam desativados. Antes só havia uma nota pequena por cima do botão, no fim do formulário.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createDocument, importPage, until } from './helpers/mini-dom.mjs';

const formHtml = file => fs.readFileSync(file, 'utf8').match(/<form[\s\S]*?<\/form>/)[0];

async function page(file, config) {
  const document = createDocument();
  document.body.innerHTML = formHtml(file);
  const reply = value => ({ ok: true, status: 200, json: async () => value });
  const fetch = async path => {
    if (path === '/api/communications/config') return reply(config);
    if (path === '/data/lojas.json') return reply([{ id: '1', nome: 'Lousada' }, { id: '2', nome: 'Penafiel' }]);
    throw new Error(`Pedido inesperado no teste: ${path}`);
  };
  Object.assign(globalThis, { document, fetch, location: { search: '', hash: '', pathname: '/' } });
  const form = document.querySelector('[data-public-form]');
  const mode = form.querySelector('[data-form-mode]');
  const checking = mode.textContent;
  await importPage(fs, 'public/js/forms.js');
  await until(() => mode.textContent !== checking, 'disponibilidade verificada');
  return form;
}
const controls = form => [...form.querySelectorAll('input, select, textarea, button')];

for (const [file, title] of [
  ['public/contactos/index.html', 'De momento não é possível enviar mensagens por aqui.'],
  ['public/trabalhe-connosco/index.html', 'De momento não é possível enviar candidaturas por aqui.']
]) {
  test(`${file}: fechado → aviso no topo, ligação aos telefones das lojas e campos desativados`, async () => {
    const form = await page(file, { available: false, testMode: false });
    const notice = form.children[0];
    assert.equal(notice.getAttribute('data-form-closed'), '');
    assert.equal(notice.getAttribute('role'), 'status');
    assert.equal(notice.querySelector('strong').textContent, title);
    assert.equal(notice.querySelector('a').getAttribute('href'), '/#lojas');
    assert.ok(form.classList.contains('is-closed'));
    assert.ok(controls(form).length > 5);
    for (const control of controls(form)) assert.equal(control.disabled, true, control.getAttribute('name') ?? control.tagName);
  });

  test(`${file}: aberto → sem aviso e campos ativos`, async () => {
    const form = await page(file, { available: true, testMode: false });
    assert.equal(form.querySelector('[data-form-closed]'), null);
    assert.ok(!form.classList.contains('is-closed'));
    for (const control of controls(form)) assert.equal(control.disabled, false, control.getAttribute('name') ?? control.tagName);
  });
}

test('em modo de teste (correio local) também fica fechado', async () => {
  const form = await page('public/contactos/index.html', { available: true, testMode: true });
  assert.notEqual(form.querySelector('[data-form-closed]'), null);
});

test('newsletter da página inicial: aviso próprio, sem ligação às lojas', async () => {
  const html = fs.readFileSync('public/js/app.js', 'utf8').match(/<form class="newsletter-form"[\s\S]*?<\/form>/)[0];
  const document = createDocument();
  document.body.innerHTML = html;
  const reply = value => ({ ok: true, status: 200, json: async () => value });
  Object.assign(globalThis, { document, location: { search: '', hash: '', pathname: '/' }, fetch: async path => reply(path.includes('config') ? { available: false } : []) });
  await importPage(fs, 'public/js/forms.js');
  const form = document.querySelector('[data-public-form]');
  await until(() => form.querySelector('[data-form-closed]') !== null, 'aviso');
  const notice = form.querySelector('[data-form-closed]');
  assert.equal(notice.querySelector('strong').textContent, 'De momento não é possível fazer a inscrição na newsletter.');
  assert.equal(notice.querySelector('a'), null);
  for (const control of controls(form)) assert.equal(control.disabled, true);
});

test('newsletter disponível mantém a inscrição ativa quando os dados das lojas falham', async () => {
  const html = fs.readFileSync('public/js/app.js', 'utf8').match(/<form class="newsletter-form"[\s\S]*?<\/form>/)[0];
  const document = createDocument();
  document.body.innerHTML = html;
  const form = document.querySelector('[data-public-form]');
  const requests = [];
  Object.assign(globalThis, {
    document, location: { search: '', hash: '', pathname: '/' },
    fetch: async path => {
      requests.push(path);
      return path === '/api/communications/config'
        ? { ok: true, json: async () => ({ available: true, testMode: false }) }
        : { ok: false, status: 503 };
    }
  });
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  await importPage(fs, 'public/js/forms.js');
  const feedback = form.querySelector('[data-form-feedback]');
  await until(() => !button.disabled || Boolean(feedback.textContent), 'estado da newsletter');
  assert.equal(button.disabled, false);
  assert.deepEqual(requests, ['/api/communications/config']);
});
