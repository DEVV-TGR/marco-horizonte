// O servidor E2E (tests/e2e/server.mjs) arranca um cluster PostgreSQL, um SMTP de captura e um pool antes de escutar.
// Se o arranque falhar a meio, nada pode ficar a correr nem no disco.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const SERVER = new URL('../e2e/server.mjs', import.meta.url).pathname;

/** Pasta temporária só para o processo filho (mkdtemp usa TMPDIR); no fim, para qualquer cluster que lá tenha ficado. */
function scratchDir(t) {
  const scratch = mkdtempSync(join(tmpdir(), 'mh-e2e-'));
  t.after(() => {
    for (const dir of existsSync(scratch) ? readdirSync(scratch) : []) {
      const data = join(scratch, dir, 'data');
      if (existsSync(data)) try { execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch {}
    }
    rmSync(scratch, { recursive: true, force: true });
  });
  return scratch;
}

/** Espera pelo fim do processo; 'não terminou' se passar o tempo (e mata-o). */
function exitOf(child, ms = 30000) {
  return new Promise(resolve => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve('não terminou'); }, ms);
    child.once('exit', exitCode => { clearTimeout(timer); resolve(exitCode); });
  });
}

test('com a porta ocupada, o servidor E2E falha, termina e apaga o cluster temporário', { timeout: 60000 }, async t => {
  const busy = createServer();
  await new Promise(resolve => busy.listen(0, '127.0.0.1', resolve));
  t.after(() => busy.close());
  const scratch = scratchDir(t);

  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(busy.address().port), TMPDIR: scratch },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const code = await exitOf(child);

  assert.notEqual(code, 'não terminou', 'o processo ficou aberto depois da falha');
  assert.notEqual(code, 0);
  assert.match(stderr, /EADDRINUSE/);
  assert.deepEqual(readdirSync(scratch), [], 'o cluster temporário ficou no disco');
});

test('em funcionamento normal, o servidor E2E responde e o SIGTERM apaga o cluster temporário', { timeout: 60000 }, async t => {
  const free = createServer();
  await new Promise(resolve => free.listen(0, '127.0.0.1', resolve));
  const port = free.address().port;
  await new Promise(resolve => free.close(resolve));
  const scratch = scratchDir(t);

  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(port), TMPDIR: scratch }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => child.kill('SIGKILL'));
  await new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => { if (String(chunk).includes('E2E local em')) resolve(); });
    child.once('exit', () => reject(new Error('o servidor terminou antes de arrancar')));
  });
  const response = await fetch(`http://localhost:${port}/__e2e/mail`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).messages, []);
  assert.equal(readdirSync(scratch).length, 1);

  child.kill('SIGTERM');
  assert.equal(await exitOf(child), 0);
  assert.deepEqual(readdirSync(scratch), [], 'o cluster temporário ficou no disco');
});
