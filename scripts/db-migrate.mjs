// Aplica as migrações de db/migrations/ à base indicada em DATABASE_URL_UNPOOLED.
// Corre sempre à mão (nunca no build) e pede para escrever o host, para não migrar a base errada.
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { applyMigrations, createDb } from '../server/db.js';

const DIR = fileURLToPath(new URL('../db/migrations', import.meta.url));

/** Só o host e o nome da base: nunca o utilizador, a palavra-passe ou o URL completo. */
export function describeTarget(url) {
  const parsed = new URL(url);
  return { host: parsed.hostname, database: decodeURIComponent(parsed.pathname.replace(/^\//, '')) };
}

export function confirmed(answer, host) {
  return answer.trim() === host;
}

// Só passam códigos com formato conhecido: SQLSTATE do Postgres (5 caracteres, ex. 28P01) ou
// códigos de rede do Node (ex. ECONNREFUSED). A mensagem do erro nunca sai: pode trazer o utilizador.
const ALLOWED_CODE = /^(?:[0-9A-Z]{5}|E[A-Z]{2,20})$/;

export function failureMessage(error) {
  const code = typeof error?.code === 'string' && ALLOWED_CODE.test(error.code) ? ` (código ${error.code})` : '';
  return `Falhou a aplicação das migrações${code}. Nenhuma migração fica a meio: cada uma corre numa transação.`;
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED?.trim();
  if (!url) {
    console.error('Falta a variável DATABASE_URL_UNPOOLED (URL direto, sem pooler, da base a migrar).');
    process.exit(1);
  }
  let target;
  try {
    target = describeTarget(url);
  } catch {
    console.error('DATABASE_URL_UNPOOLED não é um URL válido.');
    process.exit(1);
  }
  console.log(`Base de dados: ${target.database}\nHost: ${target.host}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Para confirmar, escreva o host acima: ');
  rl.close();
  if (!confirmed(answer, target.host)) {
    console.error('Host diferente. Nada foi alterado.');
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    const applied = await applyMigrations(createDb(pool), DIR);
    console.log(applied.length ? `Migrações aplicadas: ${applied.join(', ')}` : 'Nada a aplicar: a base já está atualizada.');
  } catch (error) {
    console.error(failureMessage(error));
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
