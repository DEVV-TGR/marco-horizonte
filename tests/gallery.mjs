import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const utilitySource = fs.readFileSync(new URL('../public/js/utils.js', import.meta.url), 'utf8');
const utilities = await import(`data:text/javascript;base64,${Buffer.from(utilitySource).toString('base64')}`);
const source = fs.readFileSync(new URL('../public/js/gallery.js', import.meta.url), 'utf8').replace(/^import .*\n/m, '').replace(/export function /g, 'function ');
const config = JSON.parse(fs.readFileSync(new URL('../public/data/config.json', import.meta.url))).galeriaHorizonte;
const timers = new Map();
let timerId = 0, resize, intersection, disconnected = 0;

function fixture() {
  const listeners = new Map();
  return {
    isConnected: true, hidden: false, dataset: {}, attributes: {}, innerHTML: '',
    addEventListener(name, callback, options = {}) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
      options.signal?.addEventListener('abort', () => listeners.get(name).delete(callback), { once: true });
    },
    dispatch(name, event = {}) { for (const callback of listeners.get(name) || []) callback(event); },
    setAttribute(name, value) { this.attributes[name] = value; }
  };
}
const motion = Object.assign(fixture(), { matches: false });
const mobile = Object.assign(fixture(), { matches: true });
const pause = Object.assign(fixture(), { dataset: { galleryShowcase: 'pause' } });
const track = Object.assign(fixture(), {
  clientWidth: 300, scrollWidth: 620, scrollLeft: 0,
  getBoundingClientRect() { return { left: 0 }; },
  scrollTo(options) { this.scrollLeft = options.left; this.behavior = options.behavior; },
  contains(node) { return node === this || tiles.includes(node); },
  querySelectorAll() { return tiles; }
});
const tiles = [0, 210, 420].map(left => ({ getBoundingClientRect: () => ({ left: left - track.scrollLeft }) }));
const element = Object.assign(fixture(), {
  classList: { contains: name => name === 'gallery-showcase' },
  closest: () => null,
  querySelector: selector => selector === '.gallery-showcase-track' ? track : pause
});
const document = Object.assign(fixture(), { hidden: false, querySelector: () => element });
const context = vm.createContext({
  escape: utilities.esc, safeUrl: utilities.safeUrl, document, window: fixture(), AbortController,
  matchMedia: query => query.includes('reduced-motion') ? motion : mobile,
  setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
  clearTimeout: id => timers.delete(id),
  IntersectionObserver: class { constructor(callback) { intersection = callback; } observe() {} disconnect() { disconnected++; } },
  ResizeObserver: class { constructor(callback) { resize = callback; } observe() {} disconnect() { disconnected++; } }
});
vm.runInContext(source, context);

const showcase = context.galleryMarkup(config, utilities.esc, { layout: 'showcase' });
assert.equal((showcase.match(/class="gallery-tile"/g) || []).length, 3);
assert(!showcase.includes('<figcaption'), 'Captions appear only with the enlarged photograph.');
assert(!showcase.includes('data-gallery="next"'), 'The preview has no navigation arrows.');
assert(showcase.includes('Ver todas as fotos'));
const future = { ...config, fotos: Array.from({ length: 25 }, (_, index) => ({ ...config.fotos[index % 3], alt: `Fotografia ${index}` })) };
const futureMarkup = context.galleryMarkup(future, utilities.esc, { layout: 'showcase' });
assert.equal((futureMarkup.match(/class="gallery-tile"/g) || []).length, 4);
assert(futureMarkup.includes('25 fotografias'));
assert.equal(context.galleryMarkup({ fotos: [] }, utilities.esc, { layout: 'showcase' }), '');
assert(context.galleryMarkup(config).includes('gallery-progress'), 'Other gallery layouts retain their carousel.');
const escaped = context.galleryMarkup({ ...config, fotos: [{ src: 'javascript:alert(1)', alt: '<imagem>' }] }, utilities.esc, { layout: 'showcase' });
assert(escaped.includes('src="#"'));
assert(escaped.includes('&lt;imagem&gt;'));

const warm = context.galleryPalette([220, 95, 40, 255, 230, 100, 45, 255]);
const cool = context.galleryPalette([35, 85, 205, 255, 40, 90, 200, 255]);
assert.notDeepEqual([...warm], [...cool], 'Distinct images produce distinct backdrop tones.');
assert.equal(context.galleryPalette([]).length, 3);
assert.deepEqual([...context.galleryPalette([255, 255, 255, 0])], [...context.galleryPalette([])]);
for (const colour of warm) assert(colour.split(' ').every(value => Number(value) >= 12 && Number(value) <= 102));
const mostlyNeutral = Array.from({ length: 50 }, () => [150, 150, 150, 255]).flat();
const accentPalette = context.galleryPalette([...mostlyNeutral, 220, 95, 40, 255]);
assert.equal(accentPalette[0], warm[0], 'Colourful photo details take priority over dominant grey walls.');

context.initGallery(config);
assert.equal(timers.size, 0, 'No movement starts before the preview enters the viewport.');
intersection([{ isIntersecting: true }]);
assert.equal(timers.size, 1);
function advance() { const [id, callback] = timers.entries().next().value; timers.delete(id); callback(); }
advance();
assert.equal(track.scrollLeft, 210);
advance();
assert.equal(track.scrollLeft, 320);
advance();
assert.equal(track.scrollLeft, 0, 'Automatic movement returns to the first preview.');
document.hidden = true;
document.dispatch('visibilitychange');
assert.equal(timers.size, 0);
document.hidden = false;
document.dispatch('visibilitychange');
assert.equal(timers.size, 1);
track.dispatch('pointerdown');
assert.equal(timers.size, 0, 'Touch or mouse interaction pauses automatic movement.');
assert.equal(pause.attributes['aria-pressed'], 'true');
element.dispatch('click', { target: { closest: selector => selector === '[data-gallery-showcase]' ? pause : null } });
assert.equal(timers.size, 1);
motion.matches = true;
motion.dispatch('change');
assert.equal(timers.size, 0);
assert(pause.hidden);
motion.matches = false;
motion.dispatch('change');
mobile.matches = false;
mobile.dispatch('change');
assert.equal(timers.size, 0, 'Desktop previews remain still.');
mobile.matches = true;
mobile.dispatch('change');
track.clientWidth = track.scrollWidth;
resize();
assert.equal(timers.size, 0, 'A preview that fits does not animate.');
track.clientWidth = 300;
resize();
element.dispatch('focusin', { target: tiles[0] });
assert.equal(timers.size, 0, 'Keyboard focus pauses the preview.');
element.dispatch('focusout', { relatedTarget: pause });
assert.equal(timers.size, 1);
document.querySelector = () => null;
context.initGallery(config);
assert.equal(timers.size, 0);
assert.equal(disconnected, 2, 'Observers are released when the gallery is replaced.');

console.log('Gallery: preview limits, escaping, palette, automatic scroll, pause, visibility, reduced motion, focus and cleanup passed.');
