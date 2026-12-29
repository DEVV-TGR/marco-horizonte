// Acesso à base de dados: createDb(pool) → { query, transaction } e applyMigrations(db, dir).
// Funciona com um pg.Pool (produção) e com o adaptador PGlite dos testes (mesma interface).
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Uma falha ao receber COMMIT não prova rollback: o servidor pode já ter confirmado.
// Texto fixo; a causa interna nunca deve ser enviada ao visitante ou aos logs.
export class CommitUncertainError extends Error {
  constructor(cause) {
    super('Não foi possível confirmar a operação. Verifique o estado antes de repetir.', { cause });
    this.name = 'CommitUncertainError';
  }
}

function bound(runner, transaction) {
  return {
    /**
     * `timeoutMs` limita a espera pela resposta numa ligação já aberta (`query_timeout` do pg, que o
     * `connectionTimeoutMillis` do pool não cobre). Ao fim desse tempo o pg rejeita e o pool descarta a ligação.
     */
    async query(text, params, { timeoutMs } = {}) {
      const result = await (timeoutMs
        ? runner.query({ text, values: params, query_timeout: timeoutMs })
        : runner.query(text, params));
      return { rows: result.rows };
    },
    transaction
  };
}

/** @param {{ query: Function, connect: Function }} pool */
export function createDb(pool) {
  const db = bound(pool, async fn => {
    const client = await pool.connect();
    let broken;
    try {
      await client.query('BEGIN');
      // Dentro da transação não há BEGIN aninhado: corre-se fn(tx) diretamente.
      const tx = bound(client, async inner => inner(tx));
      let result;
      try {
        result = await fn(tx);
      } catch (error) {
        await client.query('ROLLBACK').catch(rollbackError => { broken = rollbackError; });
        throw error;
      }
      await client.query('COMMIT').catch(commitError => {
        broken = commitError;
        throw new CommitUncertainError(commitError);
      });
      return result;
    } finally {
      client.release(broken);
    }
  });
  return db;
}

const MIGRATION_FILE = /^(\d{4}_[a-z0-9_]+)\.sql$/;

/** Aplica as migrações em falta, cada uma numa transação com o seu registo. Devolve as versões aplicadas. */
export async function applyMigrations(db, dir) {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT version FROM schema_migrations')).rows.map(row => row.version));
  const versions = (await readdir(dir)).map(name => MIGRATION_FILE.exec(name)?.[1]).filter(Boolean).sort();
  const applied = [];
  for (const version of versions) {
    if (done.has(version)) continue;
    const sql = await readFile(join(dir, `${version}.sql`), 'utf8');
    await db.transaction(async tx => {
      await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
    });
    applied.push(version);
  }
  return applied;
}
