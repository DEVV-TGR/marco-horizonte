// Ponto de entrada da Vercel: liga as dependências ao router. As deps criam-se uma vez por instância.
import { attachDatabasePool, waitUntil } from '@vercel/functions';
import pg from 'pg';
import { handle } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createDb } from '../server/db.js';

let cached;

function createDeps() {
  try {
    const config = loadConfig(process.env);
    // O pool é preguiçoso: só liga à base de dados no primeiro pedido que a use (/api/saude nunca a usa).
    const pool = new pg.Pool({ connectionString: config.databaseUrl });
    attachDatabasePool(pool);
    return { config, db: createDb(pool), now: () => Date.now(), waitUntil };
  } catch (error) {
    // Regista só o nome da variável, nunca o valor.
    console.error(`[mh] configuração inválida: ${error.variable ?? 'desconhecida'}`);
    return { configError: error, now: () => Date.now(), waitUntil };
  }
}

export default {
  fetch(request) {
    cached ??= createDeps();
    return handle(request, cached);
  }
};
