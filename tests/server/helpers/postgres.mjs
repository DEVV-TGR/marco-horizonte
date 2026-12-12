// Postgres local descartável (só socket Unix), para o que o PGlite não reproduz: concorrência real e verificação no navegador.
// Nunca lê DATABASE_URL nem as credenciais do projeto. Precisa de initdb e pg_ctl no PATH.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Sem um locale válido, o PostgreSQL no macOS recusa arrancar («postmaster became multithreaded during startup»).
const options = { stdio: 'pipe', env: { ...process.env, LC_ALL: 'C' } };

/** @returns {{ host: string, stop: () => void }} `host` é a pasta do socket, para o pg.Pool; stop() apaga tudo. */
export function startPostgres() {
  const root = mkdtempSync(join(tmpdir(), 'mh-pg-'));
  const data = join(root, 'data');
  try {
    execFileSync('initdb', ['-D', data, '-A', 'trust', '--no-locale', '-E', 'UTF8'], options);
    execFileSync('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-o', `-F -k ${root} -c listen_addresses=''`, '-w', 'start'], options);
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
  return {
    host: root,
    stop() {
      execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'], options);
      rmSync(root, { recursive: true, force: true });
    }
  };
}
