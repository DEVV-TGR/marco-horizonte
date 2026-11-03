import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function environment({ reduced = false, busy = false } = {}) {
  let now = 0, id = 0;
  const timers = new Map(), classes = new Set(), listeners = new Map(), windowListeners = new Map(), assigned = [], observers = [];
  const root = { classList: { add: (...names) => names.forEach(n => classes.add(n)), remove: (...names) => names.forEach(n => classes.delete(n)) } };
  const media = { matches: reduced, addEventListener(name, callback) { this.changed = callback; } };
  const document = {
    documentElement: root, readyState: 'complete',
    querySelector(selector) { return selector === '[data-page-curtain]' ? {} : busy ? {} : null; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    dispatchEvent(event) { listeners.get(event.type)?.(event); }
  };
  const window = { matchMedia: () => media, addEventListener(name, callback) { windowListeners.set(name, callback); } };
  const context = vm.createContext({ document, window, URL, Event, location: { href: 'http://localhost/', assign: url => assigned.push(url), replace: url => assigned.push(`replace:${url}`) }, performance: { now: () => now },
    setTimeout(callback, delay = 0) { const key = ++id; timers.set(key, { at: now + delay, callback }); return key; }, clearTimeout(key) { timers.delete(key); },
    MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() { this.disconnected = true; } }
  });
  const load = () => vm.runInContext(fs.readFileSync('public/js/transitions.js', 'utf8'), context);
  function advance(ms) {
    const until = now + ms;
    while (true) {
      const next = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); now = next[1].at; next[1].callback();
    }
    now = until;
  }
  return { classes, listeners, windowListeners, assigned, timers, observers, context, media, load, advance,
    ready() { busy = false; observers.at(-1)?.callback(); } };
}
const anchor = (href, attributes = {}) => ({ href, target: attributes.target || '', hasAttribute: name => name in attributes });
const click = (link, options = {}) => ({ button: 0, defaultPrevented: false, target: { closest: () => link }, preventDefault() { this.defaultPrevented = true; }, ...options });

// Initial paint is covered, and content readiness controls the reveal.
const initial = environment({ busy: true });
let readyEvents = 0;
initial.listeners.set('mh:page-ready', () => { readyEvents++; assert(initial.classes.has('mh-transition-pending'), 'Restore the destination anchor while the curtain still covers the page.'); });
initial.load(); assert(initial.classes.has('mh-transition-pending')); initial.advance(450);
assert(initial.classes.has('mh-transition-pending'), 'Do not uncover an empty asynchronous app.');
initial.ready(); initial.advance(0);
assert(!initial.classes.has('mh-transition-pending'));
assert.equal(initial.timers.size, 0, 'A successful reveal cancels the boot watchdog.');
assert.equal(readyEvents, 1);

// A missing or failed module cannot leave a permanent curtain.
const fallback = environment({ busy: true }); fallback.load(); fallback.advance(5000);
assert(!fallback.classes.has('mh-transition-pending'));

const navigation = environment(); navigation.load(); navigation.advance(380);

for (const [link, event] of [
  [anchor('/#contactos'), click(null)], [anchor('mailto:empresa@example.test'), click(null)],
  [anchor('https://example.test/'), click(null)], [anchor('/data/folheto.pdf'), click(null)],
  [anchor('/ficheiro', { download: '' }), click(null)], [anchor('/contactos/', { target: '_blank' }), click(null)],
  [anchor('/contactos/'), click(null, { ctrlKey: true })], [anchor('/contactos/'), click(null, { button: 1 })],
  [anchor('/contactos/'), click(null, { defaultPrevented: true })]
]) { event.target.closest = () => link; navigation.listeners.get('click')(event); assert.equal(navigation.assigned.length, 0); assert(!navigation.classes.has('mh-transition-leaving'), `Keep native navigation for ${link.href}`); }
const event = click(anchor('/contactos/'));
navigation.listeners.get('click')(event);
assert(event.defaultPrevented);
assert(navigation.classes.has('mh-transition-leaving'));
navigation.advance(239); assert.equal(navigation.assigned.length, 0);
navigation.advance(1); assert.deepEqual(navigation.assigned, ['http://localhost/contactos/']);
navigation.windowListeners.get('pagehide')();
assert(!navigation.classes.has('mh-transition-leaving'));
navigation.windowListeners.get('pageshow')({ persisted: true });
assert(navigation.classes.has('mh-transition-pending'));
navigation.advance(380); assert(!navigation.classes.has('mh-transition-pending'));

const reduced = environment({ reduced: true }); reduced.load(); reduced.advance(1000);
assert(!reduced.classes.has('mh-transition-pending'));
const native = click(anchor('/contactos/')); reduced.listeners.get('click')(native);
assert(!native.defaultPrevented); assert.equal(reduced.timers.size, 0);
reduced.context.window.mhNavigate('/login/', { replace: true });
assert.deepEqual(reduced.assigned, ['replace:/login/']);
const programmatic = environment(); programmatic.load(); programmatic.advance(380);
programmatic.context.window.mhNavigate('/painel/', { replace: true });
assert.equal(programmatic.assigned.length, 0);
programmatic.advance(240);
assert.deepEqual(programmatic.assigned, ['replace:/painel/']);
console.log('Transições: primeira pintura, conteúdo assíncrono, watchdog, saída antes da navegação, links nativos, BFCache e movimento reduzido: PASS');
