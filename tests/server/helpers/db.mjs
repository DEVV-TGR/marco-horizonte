// Base de dados de testes: PGlite (Postgres em memória) com a mesma interface de um pg.Pool,
// para que os testes passem pelo mesmo createDb da produção.
import { PGlite } from '@electric-sql/pglite';
import { applyMigrations, createDb } from '../../../server/db.js';

export const MIGRATIONS_DIR = 'db/migrations';

/** Adaptador com `query` e `connect()` → { query, release }. O PGlite tem uma só ligação: serializa-se o acesso. */
function poolLike(pglite) {
  let tail = Promise.resolve();
  const run = async (text, params) => {
    // Sem parâmetros usa-se exec, que aceita vários comandos (migrações), como o pg.
    if (params === undefined || params.length === 0) {
      const results = await pglite.exec(text);
      return { rows: results.at(-1)?.rows ?? [] };
    }
    return pglite.query(text, params);
  };
  async function connect() {
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    let released = false;
    return { query: run, release: () => { if (!released) { released = true; release(); } } };
  }
  return {
    // Como num pool real, uma query avulsa usa a sua própria ligação: espera a vez e nunca corre dentro de uma transação alheia.
    async query(text, params) {
      const client = await connect();
      try {
        return await run(text, params);
      } finally {
        client.release();
      }
    },
    connect
  };
}

export async function createEmptyPglite() {
  return createDb(poolLike(new PGlite()));
}

export async function createTestDb() {
  const db = await createEmptyPglite();
  await applyMigrations(db, MIGRATIONS_DIR);
  return db;
}
