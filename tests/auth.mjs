import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/js/auth.js', import.meta.url), 'utf8').replace(/export /g, '');
const listeners = () => {
  const values = new Map();
  return {
    addEventListener(name, callback) {
      if (!values.has(name)) values.set(name, new Set());
      values.get(name).add(callback);
    },
    removeEventListener(name, callback) { values.get(name)?.delete(callback); },
    dispatch(name, event = {}) { for (const callback of [...(values.get(name) || [])]) callback(event); },
    count() { return [...values.values()].reduce((total, value) => total + value.size, 0); }
  };
};

function fixture() {
  const timers = new Map(), redirects = [], window = listeners();
  let nextTimer = 0, calls = 0, cleared = 0;
  const document = Object.assign(listeners(), {
    body: { dataset: {} }, hidden: false,
    querySelector: () => ({ replaceChildren() { cleared++; } })
  });
  let fetchResponse = async () => response(200, { authenticated: true, email: 'staff@example.test', expiresAt: Date.now() + 60000 });
  const context = vm.createContext({
    window, document, AbortController, URLSearchParams, Date,
    location: { search: '', replace: value => redirects.push(value) },
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => timers.delete(id),
    setInterval(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, delay, interval: true }); return id; },
    clearInterval: id => timers.delete(id),
    fetch: (...args) => { calls++; return fetchResponse(...args); }
  });
  vm.runInContext(source, context);
  return { context, timers, redirects, window, document, setFetch: value => { fetchResponse = value; }, get calls() { return calls; }, get cleared() { return cleared; } };
}

function response(status, body, mime = 'application/json') {
  return { ok: status >= 200 && status < 300, status, headers: { get: () => mime }, json: async () => body };
}
const session = () => ({ authenticated: true, email: 'staff@example.test', expiresAt: Date.now() + 60000 });
const settle = async () => { for (let index = 0; index < 8; index++) await Promise.resolve(); };

{
  const app = fixture();
  const stop = app.context.monitorSession(session());
  assert.equal(app.timers.size, 2);
  assert.equal(app.window.count(), 2);
  assert.equal(app.document.count(), 1);
  stop();
  stop();
  assert.equal(app.timers.size, 0);
  assert.equal(app.window.count(), 0);
  assert.equal(app.document.count(), 0);
  app.document.dispatch('visibilitychange');
  app.window.dispatch('pageshow', { persisted: true });
  assert.equal(app.calls, 0, 'Disposed monitors never start another request.');
}

{
  const app = fixture();
  let pendingSignal, lateResolve, unavailable = 0;
  app.setFetch((url, { signal }) => new Promise(resolve => { pendingSignal = signal; lateResolve = resolve; }));
  const stop = app.context.monitorSession(session(), () => unavailable++);
  app.document.dispatch('visibilitychange');
  assert.equal(app.calls, 1);
  stop();
  assert.equal(pendingSignal.aborted, true, 'Leaving the panel aborts its in-flight session check.');
  lateResolve(response(401, { authenticated: false }));
  await settle();
  assert.equal(app.redirects.length, 0, 'A late response cannot affect a disposed panel.');
  assert.equal(unavailable, 0);
  assert.equal(app.timers.size, 0);
}

{
  const app = fixture();
  app.setFetch(async () => response(401, { authenticated: false }));
  app.context.monitorSession(session());
  app.document.dispatch('visibilitychange');
  await settle();
  assert.equal(app.cleared, 1);
  assert.deepEqual(app.redirects, ['/login/?next=%2Fpainel%2F']);
  assert.equal(app.window.count(), 0);
  assert.equal(app.document.count(), 0);
  assert.equal(app.timers.size, 0);
}

{
  const app = fixture();
  const stop = app.context.monitorSession(session());
  app.window.dispatch('pagehide', { persisted: true });
  assert.equal(app.timers.size, 0, 'A cached, hidden page pauses its timers.');
  app.window.dispatch('pageshow', { persisted: true });
  await settle();
  assert.equal(app.calls, 1, 'Restoring a cached panel verifies its server session.');
  assert.equal(app.timers.size, 2);
  stop();
}

{
  const app = fixture();
  let unavailable = 0;
  app.setFetch(async () => { throw new Error('offline'); });
  const stop = app.context.monitorSession(session(), () => unavailable++);
  app.document.dispatch('visibilitychange');
  await settle();
  assert.equal(unavailable, 1);
  assert.equal(app.redirects.length, 0);
  assert.equal(app.timers.size, 2, 'A connection failure retains the original hard expiry.');
  stop();
}

{
  const app = fixture();
  app.setFetch(async () => response(200, { authenticated: false }));
  await app.context.logout();
  assert.deepEqual(app.redirects, ['/login/?signedOut=1']);
}

console.log('Auth: monitor cleanup, cancellation, expiry, cached pages and logout passed.');

{
  const app = fixture(), transitions = [];
  app.window.mhNavigate = (url, options) => transitions.push([url, options.replace]);
  app.context.goToLogin();
  assert.deepEqual(transitions, [['/login/?next=%2Fpainel%2F', true]]);
  assert.equal(app.redirects.length, 0, 'Authentication uses the shared curtain when available.');
}
