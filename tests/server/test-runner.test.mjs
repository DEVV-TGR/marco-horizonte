// O comando documentado tem de executar as duas suites Node e propagar falhas sem precisar de Python.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const RUNNER = fileURLToPath(new URL('../../scripts/test.mjs', import.meta.url));

function run(t, fail = null) {
  const root = mkdtempSync(join(tmpdir(), 'mh-test-runner-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'tests/server'), { recursive: true });
  writeFileSync(join(root, 'tests/client.mjs'), `console.log('cliente executado'); process.exitCode = ${fail === 'client' ? 1 : 0};`);
  writeFileSync(join(root, 'tests/server/server.test.mjs'), `import test from 'node:test'; test('servidor executado', () => { ${fail === 'server' ? "throw new Error('falha de teste');" : ''} });`);
  const marker = join(root, 'python-executado');
  const python = join(root, 'python');
  writeFileSync(python, `#!${process.execPath}\nimport('node:fs').then(fs => { fs.writeFileSync(${JSON.stringify(marker)}, 'indevido'); process.exitCode = 82; });`, { mode: 0o700 });
  const env = { ...process.env, PYTHON: python };
  // O runner é um processo independente; não deve herdar o contexto interno do node:test deste ficheiro.
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [RUNNER], { cwd: root, env, encoding: 'utf8' });
  return { result, marker };
}

test('npm test executa cliente e servidor sem chamar Python', t => {
  const { result, marker } = run(t);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /cliente executado/);
  assert.match(result.stdout, /servidor executado/);
  assert.equal(existsSync(marker), false);
});

for (const suite of ['client', 'server']) {
  test(`npm test falha se a suite ${suite} falhar`, t => {
    const { result } = run(t, suite);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /cliente executado/);
    assert.match(result.stdout, /servidor executado/);
  });
}
