import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const utilitySource = fs.readFileSync(new URL('../public/js/utils.js', import.meta.url), 'utf8');
const utilities = await import(`data:text/javascript;base64,${Buffer.from(utilitySource).toString('base64')}`);
const source = fs.readFileSync(new URL('../public/js/gallery.js', import.meta.url), 'utf8').replace(/^import .*\n/m, '').replace(/export function /g, 'function ');
const config = JSON.parse(fs.readFileSync(new URL('../conteudo/base/config.json', import.meta.url))).galeriaHorizonte;
const context = vm.createContext({ escape: utilities.esc, safeUrl: utilities.safeUrl });
vm.runInContext(source, context);

const showcase = context.galleryMarkup(config, utilities.esc, { layout: 'showcase' });
assert.equal((showcase.match(/class="gallery-tile"/g) || []).length, 4);
assert(showcase.includes(`id="gallery-heading">${config.titulo}`));
assert(showcase.includes('aria-haspopup="dialog"'));
assert(showcase.includes(config.fotos[0].titulo));
assert(!showcase.includes('data-gallery-showcase="pause"'));
for (const { src, srcset } of config.fotos) {
  const urls = [src, ...srcset.split(',').map(candidate => candidate.trim().split(' ')[0])];
  for (const url of urls) assert(fs.existsSync(new URL(`../public/${url}`, import.meta.url)), `Missing gallery image: ${url}`);
}
assert(!showcase.includes('<figcaption'), 'Captions appear only with the enlarged photograph.');
assert(!showcase.includes('data-gallery="next"'), 'The preview has no navigation arrows.');
assert(showcase.includes('Ver todas as fotos'));
const future = { ...config, fotos: Array.from({ length: 25 }, (_, index) => ({ ...config.fotos[index % config.fotos.length], alt: `Fotografia ${index}` })) };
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

console.log('Gallery: preview limits, labels, local images, escaping and palette passed.');
