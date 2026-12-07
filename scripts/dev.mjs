import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
// Environment values provided by the host always take precedence over .env. Empty values are ignored.
if (existsSync(`${root}.env`)) for (const line of readFileSync(`${root}.env`, 'utf8').split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!match || process.env[match[1]] !== undefined) continue;
  const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
  if (value !== '') process.env[match[1]] = value;
}
const production = process.argv.includes('--production');
const portIndex = process.argv.indexOf('--port');
let port = Number(portIndex >= 0 ? process.argv[portIndex + 1] : process.env.PORT || 8011);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Indique uma porta entre 1 e 65535.');
const host = process.env.HOST || '127.0.0.1';
async function available(candidate) {
  return new Promise((resolve, reject) => {
    const socket = createServer();
    socket.once('error', error => error.code === 'EADDRINUSE' ? resolve(false) : reject(error));
    socket.listen(candidate, host, () => socket.close(() => resolve(true)));
  });
}
if (!production && portIndex < 0) {
  const initial = port;
  while (!(await available(port))) {
    if (port >= Math.min(65535, initial + 20)) throw new Error('Não foi encontrada uma porta livre. Use --port.');
    port++;
  }
  if (port !== initial) console.log(`A porta ${initial} está ocupada. A usar ${port} para esta sessão.`);
}
const child = spawn(process.env.PYTHON || 'python3', ['server.py', '--host', host, '--port', String(port)], {
  cwd: root, stdio: 'inherit', env: { ...process.env, MH_CONTENT_MODE: process.env.MH_CONTENT_MODE || 'server', ...(production ? { MH_ENV: 'production' } : {}) }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', error => { console.error(`Não foi possível iniciar Python 3.9+: ${error.message}`); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code || 0; });
