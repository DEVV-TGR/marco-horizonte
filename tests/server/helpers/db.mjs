// Base de dados de testes: PGlite (Postgres em memória) com a mesma interface de um pg.Pool,
// para que os testes passem pelo mesmo createDb da produção.
import { PGlite } from '@electric-sql/pglite';
import { applyMigrations, createDb } from '../../../server/db.js';

export const MIGRATIONS_DIR = 'db/migrations';

// Tipos como o pg por omissão: int8 (OID 20) e numeric (OID 1700) em texto, bytea em Buffer.
// O PGlite devolve number e Uint8Array; sem isto os testes passariam com tipos que a produção não tem.
const PG_PARSERS = {
  20: value => value,
  1700: value => value,
  17: value => Buffer.from(value.slice(2), 'hex')
};

export function createPglite() {
  return new PGlite({ parsers: PG_PARSERS });
}

/** Adaptador com `query` e `connect()` → { query, release }. O PGlite tem uma só ligação: serializa-se o acesso. */
function poolLike(pglite) {
  let tail = Promise.resolve();
  const run = async (textOrConfig, values) => {
    // Como o pg, aceita também { text, values } (com query_timeout, que aqui não se aplica: o PGlite responde logo).
    const [text, params] = typeof textOrConfig === 'object' ? [textOrConfig.text, textOrConfig.values] : [textOrConfig, values];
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
  return createDb(poolLike(createPglite()));
}

export async function createTestDb() {
  const db = await createEmptyPglite();
  await applyMigrations(db, MIGRATIONS_DIR);
  return db;
}
