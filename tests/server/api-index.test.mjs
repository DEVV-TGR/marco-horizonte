import assert from 'node:assert/strict';
import test from 'node:test';
import { prodEnv } from './helpers/request.mjs';

// Importa api/index.js de novo (query-string própria) para controlar process.env antes da primeira utilização.
let importSeq = 0;
async function freshHandler() {
  const module = await import(`../../api/index.js?teste=${++importSeq}`);
  return module.default;
}

test('api/index.js: produção sem MH_HASH_KEY responde 503 e só regista o nome da variável', async (t) => {
  const saved = { ...process.env };
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  t.mock.method(console, 'log', (...args) => logged.push(args.join(' ')));
  t.mock.method(console, 'warn', (...args) => logged.push(args.join(' ')));
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  });
  Object.assign(process.env, prodEnv);
  delete process.env.MH_HASH_KEY;

  const handler = await freshHandler();
  for (const path of ['/api/saude', '/painel/']) {
    const response = await handler.fetch(new Request(`https://marcohorizonte.pt${path}`));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Serviço em configuração. Tente mais tarde.' });
  }

  // A configuração só é lida uma vez por instância, por isso só há uma linha.
  assert.deepEqual(logged, ['[mh] configuração inválida: MH_HASH_KEY']);
  for (const value of Object.values(prodEnv)) assert.ok(!logged.join('\n').includes(value));
});
