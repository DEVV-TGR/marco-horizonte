import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const { formatDate } = await import('../public/js/format-date.js');
const utilities = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync('public/js/utils.js')).toString('base64')}`);

function fixture() {
  const listeners = new Map(), selectors = new Map();
  return { isConnected: true, open: false, attributes: {}, dataset: {}, style: { setProperty() {}, overflow: '' }, classList: { toggle() {} }, children: [], width: 0, height: 0, clientWidth: 600, clientHeight: 700,
    setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; },
    addEventListener(name, callback) { listeners.set(name, callback); }, removeEventListener(name) { listeners.delete(name); }, dispatch(name) { listeners.get(name)?.(); },
    querySelector(selector) { if (!selectors.has(selector)) selectors.set(selector, fixture()); return selectors.get(selector); }, querySelectorAll() { return []; },
    append(child) { this.children.push(child); }, replaceChildren(...children) { this.children = children; }, remove() { this.isConnected = false; this.open = false; },
    getBoundingClientRect: () => ({ width: 600 }), getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/png;base64,x',
    decode: async () => {}, focus() { this.focused = true; }, showModal() { this.open = true; }, close() { this.open = false; this.dispatch('close'); }
  };
}

function environment(file, library) {
  const urls = new Set(), timers = new Map(), observers = [];
  const app = fixture(), owner = fixture(), opener = fixture(), body = fixture(); app.firstElementChild = owner;
  const document = Object.assign(fixture(), {
    body, documentElement: fixture(), activeElement: opener,
    querySelector(selector) { if (selector === '#app') return app; if (selector === '#panel') return null; if (selector === '.viewer[open]') return body.children.find(child => child.open); return null; },
    createElement: () => fixture()
  });
  let next = 0;
  const fakeURL = class extends URL { static createObjectURL() { const url = `blob:test-${++next}`; urls.add(url); return url; } static revokeObjectURL(url) { urls.delete(url); } };
  const context = vm.createContext({
    document, window: Object.assign(fixture(), { visualViewport: fixture() }), Blob, URL: fakeURL, AbortController, Uint8Array,
    escape: utilities.esc, safeUrl: utilities.safeUrl, formatDate,
    pdfLibrary: library, viewerLibraries: async () => [await library()], quietDestroy(resource) { try { Promise.resolve(resource?.destroy?.()).catch(() => {}); } catch {} },
    matchMedia: () => ({ matches: true }), performance,
    getComputedStyle: () => ({ paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout(callback, delay) { const id = ++next; timers.set(id, { callback, delay }); return id; }, clearTimeout: id => timers.delete(id),
    requestAnimationFrame: () => ++next, cancelAnimationFrame() {},
    MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() { this.disconnected = true; } }
  });
  vm.runInContext(fs.readFileSync(file, 'utf8').replace(/^import .*\n/gm, '').replace(/export /g, '').replaceAll('import.meta.url', JSON.stringify(`http://localhost/${file}`)), context);
  return { context, urls, timers, observers, document, app, owner, body, opener };
}

// Closing while the local library is loading must release the PDF URL immediately.
{
  const pending = deferred(); let calls = 0;
  const env = environment('public/js/viewer.js', async () => { await pending.promise; return { getDocument() { calls++; } }; });
  const operation = env.context.openViewer({ titulo: 'Teste', blob: new Blob(['%PDF-']) }, { ui: {} }, () => '');
  assert.equal(env.urls.size, 1);
  env.owner.isConnected = false;
  env.observers[0].callback();
  assert.equal(env.urls.size, 0);
  assert.equal(env.body.style.overflow, '');
  assert(env.opener.focused);
  pending.resolve(); await operation;
  assert.equal(calls, 0, 'A closed viewer never starts a late document request.');
  assert(env.observers.every(observer => observer.disconnected));
}

// O leitor mostra a validade como a página inicial («25 de dezembro»), nunca a data técnica, e a data não muda de dia.
{
  const caption = async flyer => {
    const env = environment('public/js/viewer.js', () => deferred().promise);
    void env.context.openViewer({ titulo: 'Teste', blob: new Blob(['%PDF-']), ...flyer }, { ui: { validade: 'Válido de', ate: 'a', demo: 'Exemplo' } }, () => '');
    const text = env.body.children[0].innerHTML.match(/<small>(.*?)<\/small>/)[1];
    env.context.closeViewer();
    return text;
  };
  const zone = process.env.TZ;
  for (const TZ of ['Europe/Lisbon', 'Pacific/Pago_Pago', 'Pacific/Kiritimati']) {
    process.env.TZ = TZ;
    assert.equal(await caption({ inicio: '2026-12-25', fim: '2027-01-13' }), 'Válido de 25 de dezembro a 13 de janeiro', TZ);
  }
  if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  assert.equal(await caption({}), 'Válido de  a ', 'Datas em falta ficam vazias.');
  assert.equal(await caption({ exemplo: true, inicio: '2026-12-25', fim: '2027-01-13' }), 'Exemplo');
}

// Closing during first-page retrieval cannot initialize PageFlip on detached UI.
{
  const firstPage = deferred(); let destroyed = 0, viewed = 0;
  const pdf = { numPages: 2, getPage: () => firstPage.promise, destroy() { destroyed++; } };
  const env = environment('public/js/viewer.js', async () => ({ getDocument: () => ({ promise: Promise.resolve(pdf) }) }));
  const operation = env.context.openViewer({ titulo: 'Teste', blob: new Blob(['%PDF-']) }, { ui: {} }, () => '');
  await tick(); env.context.closeViewer(); env.context.closeViewer();
  firstPage.resolve({ getViewport() { viewed++; throw new Error('Detached'); } }); await operation;
  assert.equal(viewed, 0);
  assert.equal(destroyed, 1);
  assert.equal(env.urls.size, 0);
}

for (const file of ['public/js/flyer-preview.js', 'privado/js/panel-pdf-preview.js']) {
  const pending = deferred(); let taskDestroyed = 0, pdfDestroyed = 0, pageCalls = 0;
  const env = environment(file, async () => ({ getDocument: () => ({ promise: pending.promise, destroy() { taskDestroyed++; } }) }));
  const target = fixture(), flyer = { titulo: 'Teste', blob: new Blob(['%PDF-']) };
  let operation, cleanup;
  if (file.includes('panel-')) { operation = env.context.renderPanelCover(flyer, target); cleanup = () => env.context.stopPanelPreviews(); }
  else cleanup = env.context.initFlyerPreview(flyer, target);
  await tick(); cleanup(); cleanup();
  pending.resolve({ numPages: 1, getPage() { pageCalls++; }, destroy() { pdfDestroyed++; } });
  if (operation) await operation; else await tick();
  assert(taskDestroyed >= 1, `${file}: loading task disposed on cleanup.`);
  assert(pdfDestroyed >= 1, `${file}: a late document is disposed too.`);
  assert.equal(pageCalls, 0);
  assert.equal(env.urls.size, 0);
  assert.equal(env.timers.size, 0);
  assert.equal(target.children.length, 0, 'Cancelled previews never replace the target.');
}
console.log('PDFs: navegação/fecho durante library/getDocument/getPage, late document destroy, idempotência, Blob URLs e timers liberados: PASS');
