import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));

test('vercel.json serve só public/ como estático', () => {
  assert.equal(vercel.outputDirectory, 'public');
});

// Na Vercel os ficheiros estáticos têm prioridade sobre os rewrites: um ficheiro em public/ num caminho
// reescrito serviria o painel (ou a API) sem sessão. Os rewrites para a função têm de ficar sem ficheiro estático.
test('nenhum ficheiro de public/ existe num caminho reescrito para a função', () => {
  const sources = vercel.rewrites.filter(rule => rule.destination === '/api/index').map(rule => rule.source);
  assert.ok(sources.includes('/painel') && sources.includes('/api/(.*)'));
  const clashes = [];
  for (const source of sources) {
    // Para padrões com grupos (/api/(.*)) basta o prefixo fixo: nem pasta nem ficheiro nesse caminho.
    const fixed = source.split('(')[0];
    const bare = fixed.replace(/\/+$/, '');
    const candidates = new Set([`public${fixed}`, `public${bare}`, `public${bare}.html`, `public${bare}/index.html`]);
    if (fixed.endsWith('/') && fixed !== source) candidates.delete(`public${bare}/index.html`);
    for (const candidate of candidates) if (candidate !== 'public' && existsSync(candidate)) clashes.push(`${source} → ${candidate}`);
  }
  assert.deepEqual(clashes, []);
});

test('os dados públicos de /data são servidos pela função (snapshot), e não como estáticos', () => {
  const sources = new Set(vercel.rewrites.filter(rule => rule.destination === '/api/index').map(rule => rule.source));
  for (const name of ['lojas.json', 'folheto.json', 'config.json', 'legal.json', 'folheto-publicado.pdf']) {
    assert.ok(sources.has(`/data/${name}`), name);
    assert.ok(!existsSync(`public/data/${name}`), `public/data/${name} não pode existir`);
  }
});

test('a função inclui os dados base de conteudo/', () => {
  assert.match(vercel.functions['api/index.js'].includeFiles, /conteudo/);
  for (const name of ['lojas', 'folheto', 'config', 'legal']) assert.ok(existsSync(`conteudo/base/${name}.json`), name);
});

test('o cron de hora a hora chama /api/cron/hourly, que passa pela função (Tarefa 11)', () => {
  // Aos 17 minutos, longe da hora certa: às 22:00, 23:00 e 00:00 o Neon demorou 29 a 47 s a acordar a base de dados.
  assert.deepEqual(vercel.crons, [{ path: '/api/cron/hourly', schedule: '17 * * * *' }]);
  assert.ok(vercel.rewrites.some(rule => rule.source === '/api/(.*)' && rule.destination === '/api/index'));
  // A função tem tempo para o envio (240 s) e as limpezas.
  assert.ok(vercel.functions['api/index.js'].maxDuration >= 300);
});
