// Ponto de entrada da Vercel: liga as dependências ao router. As deps criam-se uma vez por instância.
import { waitUntil } from '@vercel/functions';
import { handle } from '../server/app.js';
import { loadConfig } from '../server/config.js';

let cached;

function createDeps() {
  try {
    return { config: loadConfig(process.env), now: () => Date.now(), waitUntil };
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
