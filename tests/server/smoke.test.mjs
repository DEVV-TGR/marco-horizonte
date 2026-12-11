import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { runSmoke } from '../../scripts/smoke.mjs';

async function fixture(t, override = () => false) {
  const server = createServer((req, res) => {
    if (override(req, res)) return;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.url === '/painel/') {
      res.writeHead(303, { Location: '/login/?next=%2Fpainel%2F', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (req.url === '/') { res.setHeader('Content-Type', 'text/html'); return res.end('<!doctype html><title>Marco Horizonte</title>'); }
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/saude') return res.end('{"ok":true}');
    if (req.url === '/data/lojas.json') return res.end(JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ id: String(i + 1), slug: `loja-${i}`, nome: `Loja ${i}` }))));
    if (req.url.startsWith('/data/')) return res.end('{"version":1}');
    if (req.url === '/api/xpto') { res.statusCode = 404; return res.end('{"error":"Pedido indisponível."}'); }
    res.statusCode = 401;
    res.setHeader('Cache-Control', 'no-store');
    res.end(req.url === '/api/auth/session' ? '{"authenticated":false}' : '{"error":"É necessário iniciar sessão."}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('smoke completo só faz GET sem sessão nem escrita', async t => {
  const methods = [];
  const url = await fixture(t, req => { methods.push(req.method); return false; });
  const results = await runSmoke(url);
  assert.ok(results.length >= 10);
  assert.ok(results.every(r => r.ok), JSON.stringify(results.filter(r => !r.ok)));
  assert.ok(methods.every(method => method === 'GET'));
});

test('SSO da Vercel não conta como saúde e o smoke não segue redirecionamentos', async t => {
  const url = await fixture(t, (_req, res) => { res.writeHead(302, { Location: 'https://vercel.com/sso-api?secret=nao-mostrar' }); res.end(); return true; });
  const results = await runSmoke(url);
  assert.ok(results.every(r => !r.ok));
  assert.match(JSON.stringify(results), /proteção da Vercel/i);
  assert.doesNotMatch(JSON.stringify(results), /nao-mostrar/);
});

test('apanha API sem saúde, JSON inválido, cabeçalho em falta e painel exposto', async t => {
  const url = await fixture(t, (req, res) => {
    if (req.url === '/') { res.end('<html></html>'); return true; }
    if (req.url === '/api/saude') { res.setHeader('Content-Type', 'application/json'); res.end('{"ok":false}'); return true; }
    if (req.url === '/data/lojas.json') { res.setHeader('Content-Type', 'application/json'); res.end('invalid'); return true; }
    if (req.url === '/painel/') { res.end('painel'); return true; }
    return false;
  });
  const results = await runSmoke(url);
  for (const path of ['/', '/api/saude', '/data/lojas.json', '/painel/']) assert.equal(results.find(r => r.path === path).ok, false);
});

test('rejeita origem com credenciais, query ou caminho e HTTP fora de localhost', async () => {
  for (const url of ['https://u:segredo@example.com', 'https://example.com/?token=x', 'https://example.com/painel/', 'http://example.com', 'file:///tmp/x']) {
    await assert.rejects(runSmoke(url), /origem/i);
  }
});

test('aceita bypass fornecido externamente sem o mostrar nos resultados', async t => {
  const url = await fixture(t, (req, res) => {
    if (req.headers['x-vercel-protection-bypass'] === 'segredo-sintetico') return false;
    res.writeHead(302, { Location: 'https://vercel.com/sso-api' }); res.end(); return true;
  });
  const results = await runSmoke(url, { bypassSecret: 'segredo-sintetico' });
  assert.ok(results.every(r => r.ok));
  assert.doesNotMatch(JSON.stringify(results), /segredo-sintetico/);
});

test('erro de transporte com bypass malformado não expõe o valor do cabeçalho', async () => {
  const results = await runSmoke('http://127.0.0.1:1', { bypassSecret: 'segredo-sintetico\nnao-divulgar' });
  assert.ok(results.every(r => !r.ok));
  assert.doesNotMatch(JSON.stringify(results), /segredo-sintetico|nao-divulgar/);
});

test('401 de uma plataforma ou com corpo privado não prova o bloqueio da aplicação', async t => {
  const url = await fixture(t, (req, res) => {
    if (req.url === '/api/auth/session' || req.url === '/api/content') {
      res.writeHead(401, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      res.end('<html>Vercel authentication</html>'); return true;
    }
    if (req.url === '/api/flyer') {
      res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end('{"flyer":{"titulo":"conteúdo privado"}}'); return true;
    }
    return false;
  });
  const results = await runSmoke(url);
  for (const path of ['/api/auth/session', '/api/content', '/api/flyer']) assert.equal(results.find(r => r.path === path).ok, false);
});
