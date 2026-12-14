// Textos legais (privacidade, cookies, informação legal): marcadores, versão e âncoras.
// Os três dados da sociedade (NIPC, conservatória, capital social) vêm de conteudo/base/legal.json e, enquanto faltavam,
// eram os únicos marcadores [FALTA: …] permitidos. Foram preenchidos a 14/12/2026 (MARCO HORIZONTE - SUPERMECADOS, S.A.).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PRIVACY_VERSION } from '../../server/communications/forms.js';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const legal = JSON.parse(read('conteudo/base/legal.json'));
const PAGES = { privacidade: read('public/privacidade/index.html'), cookies: read('public/cookies/index.html'), 'informacao-legal': read('public/informacao-legal/index.html') };
const PENDING = ['taxNumber', 'commercialRegistry', 'shareCapital'];
const ids = html => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]));

test('a versão da informação nos formulários é a do legal.json e a data das três páginas', () => {
  assert.equal(PRIVACY_VERSION, legal.informationVersion);
  for (const [name, html] of Object.entries(PAGES)) assert.match(html, new RegExp(`<time datetime="${legal.informationVersion}">`), name);
});

test('as páginas legais não têm marcadores, exceto os três dados da sociedade', () => {
  for (const [name, html] of Object.entries(PAGES)) {
    assert.doesNotMatch(html, /\[(A PREENCHER|CONFIRMAR)/i, name);
    const missing = [...html.matchAll(/<dd data-operator-field="([^"]+)">\[FALTA: [^\]<]+\]<\/dd>/g)].map(match => match[1]);
    assert.equal((html.match(/\[FALTA/g) ?? []).length, missing.length, `${name}: [FALTA] fora das linhas previstas`);
    for (const field of missing) assert.ok(PENDING.includes(field), `${name}: ${field}`);
  }
  for (const field of PENDING) assert.ok(field in legal.operator, field);
});

test('o legal.json só fica aprovado para produção com os três dados da sociedade preenchidos', () => {
  if (legal.productionApproved !== true) return;
  assert.equal(legal.status, 'approved');
  for (const field of PENDING) assert.ok(typeof legal.operator[field] === 'string' && legal.operator[field].trim(), field);
});

test('as âncoras usadas no site e nos índices existem nas páginas legais', () => {
  const used = { privacidade: ['responsavel', 'mensagens', 'candidaturas', 'newsletter', 'servicos'], cookies: ['escolhas'], 'informacao-legal': ['operador'] };
  for (const [name, html] of Object.entries(PAGES)) {
    const present = ids(html);
    const toc = [...html.matchAll(/<li><a href="#([^"]+)">/g)].map(match => match[1]);
    for (const id of [...used[name], ...toc]) assert.ok(present.has(id), `${name}#${id}`);
  }
});

test('o contacto por e-mail das lojas e do site é geral@marcohorizonte.pt (o suporte@ só envia), sem marcadores', () => {
  const stores = JSON.parse(read('conteudo/base/lojas.json'));
  const config = JSON.parse(read('conteudo/base/config.json'));
  assert.ok(stores.every(store => store.email === 'geral@marcohorizonte.pt'));
  assert.equal(config.contactos.email, 'geral@marcohorizonte.pt');
  assert.equal(legal.operator.contactEmail, 'geral@marcohorizonte.pt');
  assert.doesNotMatch(JSON.stringify(config.contactos), /A PREENCHER/);
});

test('sem aviso flutuante nem botão «Preferências de privacidade»', () => {
  const controls = read('public/js/privacy-controls.js');
  assert.doesNotMatch(controls, /privacy-notice'|createElement|showModal/);
  assert.doesNotMatch(read('public/js/app.js'), /data-privacy-settings/);
  for (const html of Object.values(PAGES)) assert.doesNotMatch(html, /data-privacy-settings|data-reset-privacy-notice|data-content-mode-note/);
});

test('nenhuma página nem dado público indica o suporte@ como contacto (a caixa só envia)', () => {
  for (const [name, html] of Object.entries(PAGES)) assert.doesNotMatch(html, /suporte@/, name);
  for (const file of ['conteudo/base/lojas.json', 'conteudo/base/config.json', 'conteudo/base/legal.json']) assert.doesNotMatch(read(file), /suporte@/, file);
});
