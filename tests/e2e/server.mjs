// Servidor local para verificar os percursos completos NO NAVEGADOR (Tarefa 13), sem tocar em nada partilhado.
//
//   npm run e2e:server  →  http://localhost:3100
//
// Usa o site e a função reais (public/, vercel.json e server/app.js). Só muda o que está à volta:
//   Postgres  um cluster local descartável, criado e apagado aqui (nunca lê DATABASE_URL nem o Neon);
//   Blob      em memória (o mesmo dos testes);
//   SMTP      MH_MAIL_MODE=smtp, mas ligado a um servidor de captura em 127.0.0.1: nenhuma mensagem sai do computador.
//
// Com o correio em modo `smtp` os formulários públicos ficam disponíveis pelas regras normais do site
// (testMode=false), sem forçar botões nem mexer em flags. As mensagens capturadas veem-se em /__e2e/mail.
// O envio direto do folheto para o Blob não funciona aqui: verifica-se na preview.
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import pg from 'pg';
import { handle } from '../../server/app.js';
import { passwordRecord } from '../../server/auth.js';
import { createTransport } from '../../server/communications/mail.js';
import { loadConfig } from '../../server/config.js';
import { applyMigrations, createDb } from '../../server/db.js';
import { createFakeBlob, createFakeCdn } from '../server/helpers/fake-blob.mjs';
import { parseMail } from '../server/helpers/mail.mjs';
import { startPostgres } from '../server/helpers/postgres.mjs';
import { devEnv } from '../server/helpers/request.mjs';

// Conta de teste: só existe na base descartável deste processo.
export const ACCOUNT = { email: 'e2e@example.test', password: 'e2e-apenas-local-123' };
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const VERCEL = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

/** Servidor SMTP de captura: aceita tudo e guarda as mensagens em memória. */
async function startMailSink() {
  const messages = [];
  const server = createTcpServer(socket => {
    let buffer = '', data = false, to = [];
    socket.on('error', () => {});
    socket.write('220 captura local\r\n');
    socket.on('data', chunk => {
      buffer += chunk.toString('latin1');
      for (;;) {
        const end = data ? '\r\n.\r\n' : '\r\n';
        const index = buffer.indexOf(end);
        if (index < 0) return;
        const part = buffer.slice(0, index);
        buffer = buffer.slice(index + end.length);
        if (data) {
          data = false;
          const { headers, text } = parseMail(Buffer.from(`${part.replace(/^\.\./gm, '.')}\r\n`, 'latin1'));
          messages.push({ to, subject: headers.subject, replyTo: headers['reply-to'] ?? null, text });
          to = [];
          socket.write('250 capturada\r\n');
        } else if (/^RCPT TO:/i.test(part)) { to.push(part.replace(/^RCPT TO:\s*<|>.*$/gi, '')); socket.write('250 ok\r\n'); }
        else if (/^DATA/i.test(part)) { data = true; socket.write('354 continue\r\n'); }
        else if (/^QUIT/i.test(part)) { socket.end('221 adeus\r\n'); }
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { messages, port: server.address().port, stop: () => server.close() };
}

/** Os cabeçalhos do vercel.json que se aplicam a este caminho. */
function platformHeaders(pathname) {
  return VERCEL.headers.filter(rule => new RegExp(`^${rule.source}$`).test(pathname)).flatMap(rule => rule.headers);
}

const isRewrite = pathname => VERCEL.rewrites.some(rule => new RegExp(`^${rule.source}$`).test(pathname));

/** Ficheiro estático de public/, ou null. Como na Vercel, os estáticos ganham aos rewrites. */
function staticFile(pathname) {
  let path;
  try { path = normalize(join(PUBLIC, decodeURIComponent(pathname))); } catch { return null; }
  if (path !== PUBLIC && !path.startsWith(PUBLIC + sep) && path !== PUBLIC + sep) return null;
  for (const candidate of [path, join(path, 'index.html')]) {
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate;
  }
  return null;
}

export async function start(port = 3100) {
  const origin = `http://localhost:${port}`;
  const config = loadConfig({
    ...devEnv, MH_SITE_URL: origin, MH_MAIL_MODE: 'smtp', MH_SMTP_HOST: '127.0.0.1', MH_MAIL_FROM: 'Marco Horizonte <e2e@example.test>',
    MH_MESSAGES_EMAIL: 'mensagens@example.test', MH_CAREERS_EMAIL: 'candidaturas@example.test', MH_TEST_EMAIL: 'teste@example.test'
  });
  // Cada recurso regista a sua limpeza logo que existe: se o arranque falhar a meio, desfaz-se tudo por ordem inversa.
  const cleanups = [];
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    for (const cleanup of cleanups.reverse()) {
      try { await cleanup(); } catch { console.error('[e2e] limpeza falhou'); }
    }
  };
  try {
    return await boot(origin, port, config, cleanups, stop);
  } catch (error) {
    await stop();
    throw error;
  }
}

async function boot(origin, port, config, cleanups, stop) {
  const postgres = startPostgres();
  cleanups.push(() => postgres.stop());
  const mail = await startMailSink();
  cleanups.push(() => mail.stop());
  const pool = new pg.Pool({ host: postgres.host, database: 'postgres', max: 3 });
  cleanups.push(() => pool.end());
  const db = createDb(pool);
  await applyMigrations(db, join(ROOT, 'db/migrations'));
  await db.query('INSERT INTO accounts (email, password_hash) VALUES ($1, $2)', [ACCOUNT.email, await passwordRecord(ACCOUNT.password)]);
  // Só o destino muda: o resto do transporte (fases, classificação de erros) é o de produção.
  const transport = createTransport(config, options => new SMTPConnection({ ...options, host: '127.0.0.1', port: mail.port, secure: false, requireTLS: false, ignoreTLS: true }));
  const blob = createFakeBlob();
  const deps = { config, db, blob, cdn: createFakeCdn(), transport, now: () => Date.now(), waitUntil: promise => { promise.catch(() => {}); } };

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin);
      for (const { key, value } of platformHeaders(url.pathname)) res.setHeader(key, value);
      if (url.pathname === '/__e2e/mail') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ messages: mail.messages, blobs: [...blob.privado.files].map(([path, file]) => ({ path, size: file.body.length })) }, null, 2));
      }
      const file = staticFile(url.pathname);
      if (file) {
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        return createReadStream(file).pipe(res);
      }
      if (!isRewrite(url.pathname)) {
        res.writeHead(404, { 'Content-Type': TYPES['.html'] });
        return createReadStream(join(PUBLIC, '404.html')).pipe(res);
      }
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const headers = new Headers(Object.entries(req.headers).filter(([key]) => !['host', 'connection', 'transfer-encoding'].includes(key)));
      headers.set('x-real-ip', req.socket.remoteAddress ?? '127.0.0.1');
      const response = await handle(new Request(url, { method: req.method, headers, ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) }), deps);
      res.statusCode = response.status;
      for (const [key, value] of response.headers) if (key !== 'set-cookie') res.setHeader(key, value);
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader('Set-Cookie', cookies);
      if (response.body) Readable.fromWeb(response.body).pipe(res); else res.end();
    } catch {
      console.error('[e2e] pedido falhou');
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  cleanups.push(() => { server.close(); server.closeAllConnections(); });
  return { origin, db, blob, mail, stop };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = await start(Number(process.env.PORT) || 3100);
  console.log(`E2E local em ${app.origin} (painel: ${ACCOUNT.email}). Dados descartáveis; nenhum e-mail sai do computador.`);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => app.stop().finally(() => process.exit(0)));
}
