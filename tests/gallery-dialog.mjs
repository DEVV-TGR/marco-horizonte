import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const utilities = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync('public/js/utils.js')).toString('base64')}`);
const config = JSON.parse(fs.readFileSync('conteudo/base/config.json')).galeriaHorizonte;
function fixture() {
  const listeners = new Map(), selectors = new Map();
  return { isConnected: true, hidden: false, dataset: {}, attributes: {}, children: [], listeners, style: { overflow: '', setProperty() {} }, clientHeight: 0,
    addEventListener(name, callback, options = {}) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(callback); options.signal?.addEventListener('abort', () => listeners.get(name).delete(callback), { once: true }); },
    dispatch(name, event = {}) { for (const callback of [...(listeners.get(name) || [])]) callback({ preventDefault() {}, ...event }); },
    setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; },
    append(child) { this.children.push(child); }, remove() { this.isConnected = false; }, showModal() { this.open = true; }, close() { this.open = false; this.dispatch('close'); },
    querySelector(selector) { if (!selectors.has(selector)) selectors.set(selector, fixture()); return selectors.get(selector); }, querySelectorAll: () => [],
    focus() { this.focused = true; }, scrollIntoView() {}, contains(node) { return node === this; }
  };
}
function environment() {
  const observers = [], timers = new Map(); let sequence = 0;
  const owner = fixture(), element = fixture(), track = fixture(), pause = fixture(), body = fixture(), document = fixture();
  track.clientWidth = track.scrollWidth = 400; track.querySelectorAll = () => []; track.getBoundingClientRect = () => ({ left: 0 });
  element.classList = { contains: value => value === 'gallery-showcase' }; element.closest = () => owner;
  element.querySelector = selector => selector === '.gallery-showcase-track' ? track : pause;
  Object.assign(document, { body, hidden: false, querySelector: () => element, createElement: () => fixture() });
  const context = vm.createContext({
    document, window: fixture(), AbortController, escape: utilities.esc, safeUrl: utilities.safeUrl, matchMedia: () => Object.assign(fixture(), { matches: true }),
    setTimeout(callback) { const id = ++sequence; timers.set(id, callback); return id; }, clearTimeout: id => timers.delete(id),
    MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() { this.disconnected = true; } },
    ResizeObserver: class { observe() {} disconnect() {} }
  });
  vm.runInContext(fs.readFileSync('public/js/gallery.js', 'utf8').replace(/^import .*\n/gm, '').replace(/export /g, ''), context);
  return { context, element, track, body, document, observers, timers };
}
for (const count of [1, 25]) {
  const data = { ...config, fotos: Array.from({ length: count }, (_, index) => ({ ...config.fotos[0], alt: `Imagem ${index + 1}` })) };
  const env = environment();
  const cleanup = env.context.initGallery(data);
  const all = Object.assign(fixture(), { dataset: { galleryShowcase: 'all' }, closest: selector => selector === '[data-gallery-showcase]' ? all : null });
  env.element.dispatch('click', { target: all });
  const dialog = env.body.children.at(-1);
  assert.equal(dialog.querySelector('.gallery-dialog-count').textContent, `${count} ${count === 1 ? 'fotografia' : 'fotografias'}`);
  assert.equal(env.body.style.overflow, 'hidden');
  const photo = { dataset: { galleryPhoto: String(count - 1) }, closest: selector => selector === '[data-gallery-photo]' ? photo : null };
  dialog.dispatch('click', { target: photo });
  assert.equal(dialog.dataset.view, 'photo');
  assert.equal(dialog.querySelector('.gallery-large-photo').alt, `Imagem ${count}`);
  dialog.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(dialog.querySelector('.gallery-dialog-count').textContent, `1 / ${count}`);
  dialog.dispatch('keydown', { key: 'End' });
  assert.equal(dialog.querySelector('.gallery-dialog-count').textContent, `${count} / ${count}`);
  dialog.close();
  assert.equal(env.body.style.overflow, '');
  assert.equal(dialog.isConnected, false);
  assert(all.focused, 'Closing the gallery restores keyboard focus to its opener.');
  for (const listeners of dialog.listeners.values()) assert.equal(listeners.size, 0, 'Closing a dialog removes its handlers immediately.');
  env.element.dispatch('click', { target: all });
  const nextDialog = env.body.children.at(-1);
  env.element.isConnected = false;
  env.observers[0].callback();
  assert.equal(nextDialog.isConnected, false, 'Replacing the page removes an open gallery dialog.');
  assert.equal(env.body.style.overflow, '');
  cleanup(); env.context.cleanupGallery();
  assert.equal(env.timers.size, 0);
  for (const listeners of env.document.listeners.values()) assert.equal(listeners.size, 0);
}
const empty = environment();
assert.equal(empty.context.galleryMarkup({ fotos: [] }), '');
empty.context.initGallery({ fotos: [] });
assert.equal(empty.body.children.length, 0);
assert.equal(empty.timers.size, 0);
console.log('Galeria: 0/1/25 fotografias, grelha integral, zoom, teclado/wrap, foco, cleanup do diálogo e navegação com diálogo aberto: PASS');
