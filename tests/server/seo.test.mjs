import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Revisão final (I1, I2, M4): o que o Google e as pré-visualizações (WhatsApp, Facebook) leem sem JavaScript.
const SITE = 'https://marcohorizonte.pt';
const PUBLIC_PAGES = { '/': 'public/index.html', '/contactos/': 'public/contactos/index.html', '/trabalhe-connosco/': 'public/trabalhe-connosco/index.html', '/privacidade/': 'public/privacidade/index.html', '/cookies/': 'public/cookies/index.html', '/informacao-legal/': 'public/informacao-legal/index.html' };
const meta = (html, attribute, name) => html.match(new RegExp(`<meta ${attribute}="${name}" content="([^"]*)">`))?.[1];

test('cada página pública tem título, descrição, Open Graph completo e canonical no HTML servido', () => {
  for (const [path, file] of Object.entries(PUBLIC_PAGES)) {
    const html = readFileSync(file, 'utf8');
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title?.includes('Marco Horizonte'), `${file}: título`);
    const description = meta(html, 'name', 'description');
    assert.ok(description?.length >= 50, `${file}: descrição com pelo menos 50 carateres`);
    assert.equal(meta(html, 'property', 'og:title'), title, `${file}: og:title`);
    assert.equal(meta(html, 'property', 'og:description'), description, `${file}: og:description`);
    assert.equal(meta(html, 'property', 'og:url'), `${SITE}${path}`, `${file}: og:url`);
    assert.equal(meta(html, 'property', 'og:image'), `${SITE}/assets/partilha-marco-horizonte.jpg`, `${file}: og:image`);
    assert.equal(meta(html, 'property', 'og:type'), 'website');
    assert.equal(meta(html, 'name', 'twitter:card'), 'summary_large_image');
    assert.equal(html.match(/<link rel="canonical" href="([^"]+)">/)?.[1], `${SITE}${path}`, `${file}: canonical`);
  }
  assert.ok(existsSync('public/assets/partilha-marco-horizonte.jpg'));
});

test('lançamento (14/12/2026): as 6 páginas públicas aparecem no Google; login, newsletter e 404 continuam com noindex', () => {
  // Ver docs/PARA-PUBLICAR.md, «Tirar o noindex».
  for (const file of Object.values(PUBLIC_PAGES)) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /<meta name="robots"/, file);
  }
  for (const file of ['public/404.html', 'public/login/index.html', 'public/newsletter/index.html']) {
    assert.match(readFileSync(file, 'utf8'), /<meta name="robots" content="noindex,nofollow">/, file);
  }
});

test('robots.txt não bloqueia páginas (senão o Google não via o noindex) e aponta para o sitemap', () => {
  const robots = readFileSync('public/robots.txt', 'utf8');
  const disallowed = [...robots.matchAll(/^Disallow:\s*(\S*)$/gm)].map(match => match[1]);
  assert.deepEqual(disallowed, ['/api/']);
  assert.match(robots, new RegExp(`^Sitemap: ${SITE}/sitemap\\.xml$`, 'm'));
});

test('sitemap.xml tem exatamente as páginas públicas, sem painel, login nem newsletter', () => {
  const sitemap = readFileSync('public/sitemap.xml', 'utf8');
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(urls.sort(), Object.keys(PUBLIC_PAGES).map(path => `${SITE}${path}`).sort());
});

test('/favicon.ico existe e é um ICO', () => {
  const ico = readFileSync('public/favicon.ico');
  assert.deepEqual([...ico.subarray(0, 4)], [0, 0, 1, 0]);
});
