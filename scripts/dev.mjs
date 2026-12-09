// Arranque local: a função da Vercel (api/index.js) com `vercel dev`, igual à preview e à produção.
// Antecipado da Tarefa 12 (revisão dos PRs #7 e #8): o servidor Python já não sabe receber o folheto
// nem as candidaturas no formato novo.
//
// Uso: npm run dev            (porta 3000, a origem que o servidor aceita em Development)
//
// Primeira vez, uma só vez por computador (ver o README):
//   npm i -g vercel   →   vercel login   →   vercel link (equipa dev-plus1, projeto marco-horizonte)
//
// O `vercel dev` lê sozinho as variáveis do ambiente Development da Vercel (ramo `dev` do Neon,
// Blob stores de testes, chaves de desenvolvimento). Nenhum valor fica neste repositório.
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const PORT = '3000'; // MH_SITE_URL por omissão em Development: http://localhost:3000 (server/config.js)
const GUARD = 'MH_DEV_LAUNCHER';

function stop(message) {
  console.error(message);
  process.exit(1);
}

// O `vercel dev` pode correr o script `dev` do package.json como comando de desenvolvimento. Se o fizer,
// este script seria chamado por ele próprio, sem fim. A variável marca a primeira chamada e trava a segunda.
if (process.env[GUARD]) {
  stop('O `vercel dev` tentou correr `npm run dev` (ciclo). Na Vercel, em Settings → Build and Deployment, '
    + 'deixe o «Development Command» vazio (preset «Other»).');
}

const cli = spawnSync('vercel', ['--version'], { stdio: 'ignore' });
if (cli.error || cli.status !== 0) {
  stop('Falta a CLI da Vercel. Instale-a uma vez com `npm i -g vercel` e entre com `vercel login`.');
}
if (!existsSync(`${root}.vercel/project.json`)) {
  stop('Esta pasta ainda não está ligada ao projeto da Vercel. Corra `vercel link` '
    + '(equipa dev-plus1, projeto marco-horizonte) e depois `npm run dev` outra vez.');
}

const child = spawn('vercel', ['dev', '--listen', PORT], { cwd: root, stdio: 'inherit', env: { ...process.env, [GUARD]: '1' } });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', error => stop(`Não foi possível iniciar o vercel dev: ${error.message}`));
child.on('exit', code => { process.exitCode = code ?? 0; });
