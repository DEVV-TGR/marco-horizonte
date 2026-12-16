import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function environment(reduced, narrow = false) {
  const frames = new Map(), observers = [], animations = [], scrolls = [];
  let sequence = 0;
  function element(type = '', top = 100) {
    const classes = new Set(), properties = new Map(), listeners = new Map();
    return { type, isConnected: true, attributes: {}, properties, listeners,
      classList: { add(...values) { values.forEach(value => classes.add(value)); }, remove(...values) { values.forEach(value => classes.delete(value)); }, contains: value => classes.has(value), toggle(value, enabled) { if (enabled ?? !classes.has(value)) { classes.add(value); return true; } classes.delete(value); return false; } },
      style: { setProperty: (name, value) => properties.set(name, value), removeProperty: name => properties.delete(name) },
      setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; },
      matches(selector) { return selector.split(',').map(value => value.trim()).includes(type); },
      closest(selector) { return this.excluded && selector.includes('form') ? this : null; }, contains(node) { return this === node; },
      getBoundingClientRect: () => ({ top, bottom: top + 300, width: 600, height: 300 }), getClientRects: () => [1], querySelector: () => null, querySelectorAll: () => [],
      animate() { let resolve; const handle = { cancelled: 0, finished: new Promise(done => { resolve = done; }), cancel() { this.cancelled++; resolve(); } }; animations.push(handle); return handle; },
      addEventListener(name, callback, options = {}) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(callback); options.signal?.addEventListener('abort', () => listeners.get(name).delete(callback), { once: true }); },
      dispatch(name, event = {}) { for (const callback of [...(listeners.get(name) || [])]) callback(event); }
    };
  }
  const heading = element('h1'), offscreen = element('h2', 1500), excluded = element('h2'); excluded.excluded = true;
  const header = element(), progress = element(), back = element(), root = element(), document = element(), events = element(), media = Object.assign(element(), { matches: reduced });
  const mobile = Object.assign(element(), { matches: narrow });
  const image = element(), imageContainer = element('.hero-backdrop', 0), cover = element(), display = element('', 900);
  image.parentElement = imageContainer; display.querySelector = () => cover;
  root.querySelector = selector => ({ '.header': header, '.reading-progress': progress, '.back-top': back })[selector];
  root.querySelectorAll = selector => selector.includes('main .eyebrow') ? [heading, offscreen, excluded] : selector.startsWith('.hero-backdrop') ? [image] : selector === '.flyer-display' ? [display] : [];
  document.documentElement = { scrollHeight: 2200 }; document.hidden = false;
  const context = vm.createContext({
    innerHeight: 844, innerWidth: narrow ? 390 : 1024, scrollY: 0, document, window: { scrollTo: options => scrolls.push(options) }, AbortController,
    addEventListener: events.addEventListener.bind(events), matchMedia: query => query.includes('max-width') ? mobile : media,
    requestAnimationFrame(callback) { const id = ++sequence; frames.set(id, callback); return id; }, cancelAnimationFrame: id => frames.delete(id),
    IntersectionObserver: class { constructor(callback) { this.callback = callback; this.observed = new Set(); observers.push(this); } observe(node) { this.observed.add(node); } unobserve(node) { this.observed.delete(node); } disconnect() { this.observed.clear(); this.disconnected = true; } },
    ResizeObserver: class { observe() {} disconnect() { this.disconnected = true; } }
  });
  vm.runInContext(fs.readFileSync('public/js/motion.js', 'utf8').replace(/export /g, ''), context);
  const drain = () => { let count = 0; while (frames.size) { if (++count > 100) throw new Error('Animation did not settle'); const [id, callback] = frames.entries().next().value; frames.delete(id); callback(); } };
  return { context, root, heading, offscreen, excluded, image, cover, media, mobile, events, document, animations, observers, frames, progress, back, scrolls, drain };
}

const reduced = environment(true);
let motion = reduced.context.initMotion(reduced.root); reduced.drain();
assert.equal(reduced.animations.length, 0);
assert(reduced.heading.classList.contains('motion-seen'));
assert(reduced.offscreen.classList.contains('motion-seen'), 'Reduced motion keeps offscreen content complete too.');
assert.equal(reduced.excluded.classList.contains('motion-item'), false, 'Forms and dialogs never enter the animation coordinate space.');
assert.equal(reduced.image.attributes['data-motion-parallax'], undefined);
reduced.context.scrollY = 700; reduced.events.dispatch('scroll'); reduced.drain();
assert(reduced.back.classList.contains('show'));
reduced.back.dispatch('click'); assert.equal(reduced.scrolls[0].behavior, 'instant');
assert.match(reduced.progress.style.transform, /^scaleX\(0\.5/);
reduced.media.matches = false; reduced.media.dispatch('change');
assert(reduced.root.classList.contains('motion-enabled'));
assert.equal(reduced.image.attributes['data-motion-parallax'], '');
reduced.observers[1].callback([...reduced.observers[1].observed].map(target => ({ target, isIntersecting: true })));
reduced.drain(); assert(reduced.image.properties.has('--motion-y'));
reduced.media.matches = true; reduced.media.dispatch('change'); reduced.drain();
assert.equal(reduced.image.properties.has('--motion-y'), false);
assert.equal(reduced.cover.properties.has('--motion-flyer-tilt'), false);
assert.equal(reduced.image.attributes['data-motion-parallax'], undefined);
motion.destroy(); motion.destroy(); assert.equal(reduced.frames.size, 0);

const animated = environment(false);
motion = animated.context.initMotion(animated.root);
assert.equal(animated.animations.length, 1, 'A visible heading animates once; an offscreen heading waits.');
animated.document.hidden = true; animated.document.dispatch('visibilitychange');
assert.equal(animated.animations[0].cancelled, 1);
assert.equal(animated.frames.size, 0);
animated.document.hidden = false; animated.document.dispatch('visibilitychange'); animated.drain();
animated.observers[0].callback([{ target: animated.offscreen, isIntersecting: true }]);
assert.equal(animated.animations.length, 2);
animated.media.matches = true; animated.media.dispatch('change'); animated.drain();
assert.equal(animated.animations[1].cancelled, 1, 'Changing the preference stops a running animation immediately.');
animated.events.dispatch('pagehide', { persisted: true });
assert(animated.events.listeners.get('scroll').size > 0, 'A cached page keeps its single live instance.');
animated.events.dispatch('pagehide', { persisted: false });
assert.equal(animated.frames.size, 0);
for (const node of [animated.root, animated.document, animated.media, animated.events, animated.back]) for (const listeners of node.listeners.values()) assert.equal(listeners.size, 0);
assert.equal(animated.root.classList.contains('motion-enabled'), false);

const phone = environment(false, true);
motion = phone.context.initMotion(phone.root);
assert.equal(phone.image.attributes['data-motion-parallax'], undefined);
assert.equal(phone.cover.attributes['data-motion-flyer'], '');
phone.mobile.matches = false; phone.mobile.dispatch('change');
assert.equal(phone.image.attributes['data-motion-parallax'], '');
const visualObserver = phone.observers[1];
visualObserver.callback([...visualObserver.observed].map(target => ({ target, isIntersecting: true })));
phone.drain();
assert(phone.image.properties.has('--motion-y'));
phone.mobile.matches = true; phone.mobile.dispatch('change');
phone.drain();
assert.equal(phone.image.attributes['data-motion-parallax'], undefined);
assert.equal(phone.image.properties.has('--motion-y'), false);
assert.equal(phone.cover.attributes['data-motion-flyer'], '');
motion.destroy();
console.log('Movimento: reduced motion inicial/dinâmico, conteúdo completo, exclusão formulários, pausa hidden, scroll instantâneo e cleanup/BFCache, capa mobile e mudança de breakpoint: PASS');
