import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

// Revisão final (I3, S5): CSP completa, Permissions-Policy, HSTS e security.txt.
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));

function header(rule, key) {
  return rule.headers.find(item => item.key.toLowerCase() === key.toLowerCase())?.value;
}
function rulesWith(key) {
  return vercel.headers.filter(rule => header(rule, key) !== undefined);
}
function directives(csp) {
  return new Map(csp.split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const [name, ...values] = part.split(/\s+/);
    return [name, values];
  }));
}
// A Vercel usa path-to-regexp: os grupos e o «.*» dos `source` daqui são expressões regulares normais.
function matches(source, path) {
  return new RegExp(`^${source}$`).test(path);
}

const cspRules = rulesWith('Content-Security-Policy');
const siteRule = cspRules.find(rule => rule.source.includes('?!painel'));
const panelRules = cspRules.filter(rule => rule !== siteRule);
const site = directives(header(siteRule, 'Content-Security-Policy'));
const panel = directives(header(panelRules[0], 'Content-Security-Policy'));

test('cada caminho recebe exatamente uma CSP: a do site em todo o lado, a do painel só em /painel', () => {
  assert.equal(panelRules.length, 2);
  assert.deepEqual(panelRules.map(rule => rule.source).sort(), ['/painel', '/painel/(.*)']);
  assert.equal(header(panelRules[0], 'Content-Security-Policy'), header(panelRules[1], 'Content-Security-Policy'));
  const cases = {
    '/': 'site', '/index.html': 'site', '/login/': 'site', '/contactos/': 'site', '/api/saude': 'site',
    '/data/lojas.json': 'site', '/js/panel.js': 'site', '/painelx': 'site',
    '/painel': 'painel', '/painel/': 'painel', '/painel/index.html': 'painel'
  };
  for (const [path, expected] of Object.entries(cases)) {
    const found = cspRules.filter(rule => matches(rule.source, path));
    assert.equal(found.length, 1, `${path}: ${found.length} regras com CSP`);
    assert.equal(found[0] === siteRule ? 'site' : 'painel', expected, path);
  }
});

test('a CSP do site só aceita scripts e estilos do próprio site, sem inline nem eval', () => {
  assert.deepEqual(site.get('default-src'), ["'self'"]);
  assert.deepEqual(site.get('script-src'), ["'self'"]);
  assert.deepEqual(site.get('style-src'), ["'self'"]);
  assert.deepEqual(site.get('object-src'), ["'none'"]);
  assert.deepEqual(site.get('frame-src'), ["'none'"]);
  assert.deepEqual(site.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(site.get('base-uri'), ["'self'"]);
  assert.deepEqual(site.get('form-action'), ["'self'"]);
  assert.deepEqual(site.get('worker-src'), ["'self'"]);
  assert.deepEqual(site.get('font-src'), ["'self'"]);
  for (const values of site.values()) {
    for (const value of values) assert.ok(!["'unsafe-inline'", "'unsafe-eval'", '*', 'https:', 'http:'].includes(value), value);
  }
});

test('a CSP do site deixa passar os serviços externos que o código usa (mapa e pesquisa de morada)', () => {
  // Se um destes endereços mudar no código, a CSP tem de mudar com ele.
  assert.match(readFileSync('public/js/store-map.js', 'utf8'), /https:\/\/tile\.openstreetmap\.org\//);
  assert.ok(site.get('img-src').includes('https://tile.openstreetmap.org'));
  assert.match(readFileSync('public/js/nearest.js', 'utf8'), /https:\/\/geocode\.arcgis\.com\//);
  assert.ok(site.get('connect-src').includes('https://geocode.arcgis.com'));
  // O folheto local (IndexedDB) abre-se por blob: no PDF.js e nas miniaturas.
  assert.ok(site.get('connect-src').includes('blob:'));
  assert.ok(site.get('img-src').includes('blob:'));
  // O folheto publicado: /data/folheto-publicado.pdf responde 302 para o Blob público, e o PDF.js (site) e o
  // painel leem-no com fetch. Sem isto, o folheto deixava de abrir quando o cliente publicasse o primeiro.
  assert.match(readFileSync('server/content/publish.js', 'utf8'), /\\\.public\\\.blob\\\.vercel-storage\\\.com/);
  assert.ok(site.get('connect-src').includes('https://*.public.blob.vercel-storage.com'));
  assert.ok(!site.get('connect-src').includes('https://vercel.com'), 'o site público não envia ficheiros para o Blob');
});

test('a CSP do painel é a do site mais o envio direto do folheto para o Blob (vercel.com)', () => {
  assert.match(readFileSync('public/assets/vendor/vercel-blob/client.mjs', 'utf8'), /https:\/\/vercel\.com\/api\/blob/);
  assert.ok(panel.get('connect-src').includes('https://vercel.com'));
  const withoutBlob = header(panelRules[0], 'Content-Security-Policy').replace(' https://vercel.com', '');
  assert.equal(withoutBlob, header(siteRule, 'Content-Security-Policy'));
});

test('Permissions-Policy só deixa o próprio site pedir a localização; HSTS com subdomínios e ainda sem preload', () => {
  const all = vercel.headers.find(rule => rule.source === '/(.*)');
  const permissions = header(all, 'Permissions-Policy');
  assert.match(permissions, /(?:^|, )geolocation=\(self\)(?:,|$)/);
  for (const feature of ['camera', 'microphone', 'payment', 'usb']) assert.match(permissions, new RegExp(`(?:^|, )${feature}=\\(\\)(?:,|$)`), feature);
  assert.match(readFileSync('public/js/nearest.js', 'utf8'), /navigator\.geolocation\.getCurrentPosition/);
  assert.equal(header(all, 'Strict-Transport-Security'), 'max-age=63072000; includeSubDomains');
  assert.equal(header(all, 'X-Content-Type-Options'), 'nosniff');
  assert.equal(header(all, 'X-Frame-Options'), 'DENY');
  assert.equal(header(all, 'Referrer-Policy'), 'strict-origin-when-cross-origin');
});

function files(folder, extension) {
  return readdirSync(folder, { recursive: true }).filter(name => name.endsWith(extension) && !name.includes('vendor')).map(name => `${folder}/${name}`);
}

test('nenhuma página nem módulo nosso tem scripts inline, atributos style= ou on…= (a CSP bloqueava-os)', () => {
  const sources = [...files('public', '.html'), ...files('privado', '.html'), ...files('public/js', '.js'), ...files('privado/js', '.js')];
  const problems = [];
  for (const file of sources) {
    const text = readFileSync(file, 'utf8');
    // `<script>` sem src (o JSON-LD é criado por JS como dados, não como script inline no HTML).
    for (const match of text.matchAll(/<script\b(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/gi)) problems.push(`${file}: ${match[0]}`);
    for (const match of text.matchAll(/\sstyle\s*=\s*["']/gi)) problems.push(`${file}: style=`);
    for (const match of text.matchAll(/<[a-z][^>]*\son[a-z]+\s*=\s*["']/gi)) problems.push(`${file}: ${match[0].slice(0, 60)}`);
  }
  assert.deepEqual(problems, []);
});

test('o PDF.js corre sem eval (a CSP não tem unsafe-eval)', () => {
  const calls = [...files('public/js', '.js'), ...files('privado/js', '.js')].flatMap(file => {
    const text = readFileSync(file, 'utf8');
    return [...text.matchAll(/getDocument\(([^;]*)\);/g)].map(match => `${file}: ${match[1]}`);
  });
  assert.ok(calls.length >= 4);
  for (const call of calls) assert.match(call, /isEvalSupported: false/, call);
  for (const call of calls) assert.equal(call.split('isEvalSupported: false').length - 1, call.split('{').length - 1, call);
});

test('security.txt tem o contacto da DevPlus e ainda não expirou', () => {
  const text = readFileSync('public/.well-known/security.txt', 'utf8');
  assert.match(text, /^Contact: mailto:developerplusteam@gmail\.com$/m);
  assert.match(text, /^Canonical: https:\/\/marcohorizonte\.pt\/\.well-known\/security\.txt$/m);
  const expires = Date.parse(text.match(/^Expires: (\S+)$/m)?.[1]);
  // Quando falhar: pôr um novo Expires (no máximo a um ano) em public/.well-known/security.txt.
  assert.ok(expires > Date.now(), 'security.txt expirado: atualizar o Expires');
});
