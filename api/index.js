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
    // Serverless: poucas ligações por instância (cada instância é uma de muitas) e libertadas depressa,
    // para não esgotar o limite do Neon nem manter a base acordada sem necessidade.
    // O pg espera para sempre por omissão: sem connectionTimeoutMillis, uma base inacessível (ou o pool cheio)
    // prenderia o pedido até ao maxDuration. 10 s chega para o arranque a frio do Neon e depois devolve 500.
    const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    // Uma ligação inativa cortada (rotina no Neon) emite 'error'; sem handler derrubaria a instância.
    // Texto fixo: a mensagem original pode conter o host ou o utilizador.
    pool.on('error', () => console.error('[mh] ligação inativa à base de dados terminada'));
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
