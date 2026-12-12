// Menus de telemóvel do site e do painel (Tarefa 13). No navegador, o botão do menu vem depois das opções:
// ao abrir com o teclado, o Tab saltava por cima delas para o conteúdo tapado pelo menu.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createDocument, importPage } from './helpers/mini-dom.mjs';

async function setup() {
  const document = createDocument();
  globalThis.document = document;
  const { initMenu } = await importPage(fs, 'public/js/menu.js');
  document.body.innerHTML = '<nav id="menu"><a href="/a">A</a><a href="/b">B</a></nav><button id="toggle" aria-expanded="false" aria-label="Abrir menu">≡</button><a id="fora" href="/c">C</a>';
  const button = document.querySelector('#toggle'), menu = document.querySelector('#menu');
  const states = [];
  const controls = initMenu({ button, menu, labels: { open: 'Abrir menu', close: 'Fechar menu' }, setOpen: open => states.push(open) });
  return { document, button, menu, states, controls };
}

test('abrir o menu põe o foco na primeira opção e atualiza o botão', async () => {
  const { document, button, menu, states } = await setup();
  button.focus();
  button.click();
  assert.deepEqual(states, [true]);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(button.getAttribute('aria-label'), 'Fechar menu');
  assert.equal(document.activeElement, menu.querySelector('a'));
});

test('Escape fecha o menu e devolve o foco ao botão', async () => {
  const { document, button, states } = await setup();
  button.click();
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.deepEqual(states, [true, false]);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(button.getAttribute('aria-label'), 'Abrir menu');
  assert.equal(document.activeElement, button);
});

test('o foco a sair do menu fecha-o, para nunca ficar por baixo do menu aberto', async () => {
  const { document, button, menu, states } = await setup();
  button.click();
  menu.querySelectorAll('a')[1].focus();
  button.focus();
  assert.deepEqual(states, [true], 'o botão do menu e as opções não fecham o menu');
  document.querySelector('#fora').focus();
  assert.deepEqual(states, [true, false]);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
});

test('fechar pelo botão não mexe no foco; Escape com o menu fechado não faz nada', async () => {
  const { document, button, states } = await setup();
  button.focus();
  button.click();
  button.focus();
  button.click();
  assert.equal(document.activeElement, button);
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.deepEqual(states, [true, false]);
});

test('close() fecha por fora (por exemplo, ao escolher uma secção) sem mexer no foco', async () => {
  const { document, button, menu, states, controls } = await setup();
  button.click();
  controls.close();
  assert.deepEqual(states, [true, false]);
  assert.equal(document.activeElement, menu.querySelector('a'));
  assert.equal(controls.isOpen(), false);
});
