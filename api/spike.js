// Fase 0b — provas técnicas. Ramo descartável spike/vercel: este código NÃO entra em reescrita/vercel.
// Nunca devolve valores de variáveis, hosts da base de dados nem tokens: só resultados.
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { put, get, del } from '@vercel/blob';
import { put as clientPut, generateClientTokenFromReadWriteToken } from '@vercel/blob/client';

const json = (status, payload) =>
  new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });

const ms = (start) => Math.round(performance.now() - start);

async function s1() {
  return { ok: true, regiao: process.env.VERCEL_REGION ?? null, node: process.version };
}

async function s2() {
  const out = {};
  for (const nome of ['primeiro', 'segundo']) {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15_000 });
    const t = performance.now();
    try {
      await client.connect();
      const r = await client.query('SELECT 1 AS um');
      out[nome] = { ok: r.rows[0].um === 1, ms: ms(t) };
    } catch (e) {
      out[nome] = { ok: false, ms: ms(t), erro: e.code ?? e.name };
    } finally {
      await client.end().catch(() => {});
    }
  }
  return out;
}

function s3() {
  // Só a saudação e o EHLO. Sem AUTH e sem MAIL FROM: nada é enviado.
  return new Promise((resolve) => {
    const t = performance.now();
    const linhas = [];
    let buffer = '';
    let fase = 'saudacao';
    const fim = (resultado) => {
      clearTimeout(timer);
      socket.destroy();
      resolve({ ms: ms(t), ...resultado });
    };
    const timer = setTimeout(() => fim({ ok: false, erro: 'timeout 12 s', fase, linhas }), 12_000);
    const socket = tls.connect({ host: 'servidor.equiregis.eu', port: 465, servername: 'servidor.equiregis.eu' });
    socket.setEncoding('utf8');
    socket.on('error', (e) => fim({ ok: false, erro: e.code ?? e.name, fase }));
    socket.on('data', (chunk) => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\r\n')) >= 0) {
        const linha = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        linhas.push(linha);
        const final = /^\d{3} /.test(linha);
        if (!final) continue;
        if (fase === 'saudacao') {
          if (!linha.startsWith('220')) return fim({ ok: false, fase, linhas });
          fase = 'ehlo';
          socket.write('EHLO marcohorizonte.pt\r\n');
        } else if (fase === 'ehlo') {
          fase = 'quit';
          socket.write('QUIT\r\n');
          return fim({
            ok: linha.startsWith('250'),
            tls: { autorizado: socket.authorized, protocolo: socket.getProtocol() },
            linhas
          });
        }
      }
    });
  });
}

async function s5() {
  const publico = process.env.MH_BLOB_PUBLICO_READ_WRITE_TOKEN;
  const privado = process.env.MH_BLOB_PRIVADO_READ_WRITE_TOKEN;
  const id = randomBytes(8).toString('hex');
  const out = { publico: {}, privado: {} };

  // Público: token de cliente emitido pela função, só para este caminho e só text/plain,
  // depois o mesmo envio que o navegador faria (put do @vercel/blob/client).
  try {
    const pathname = `spike/cliente-${id}.txt`;
    const clientToken = await generateClientTokenFromReadWriteToken({
      token: publico,
      pathname,
      allowedContentTypes: ['text/plain'],
      maximumSizeInBytes: 1024,
      validUntil: Date.now() + 60_000
    });
    const blob = await clientPut(pathname, 'olá do spike', { access: 'public', token: clientToken, contentType: 'text/plain' });
    const r = await fetch(blob.url, { cache: 'no-store' });
    out.publico.envioCliente = true;
    out.publico.leituraSemAuth = r.status;
    // O mesmo token num caminho diferente tem de ser recusado.
    try {
      await clientPut(`spike/outro-${id}.txt`, 'x', { access: 'public', token: clientToken, contentType: 'text/plain' });
      out.publico.caminhoDiferenteRecusado = false;
    } catch (e) {
      out.publico.caminhoDiferenteRecusado = true;
      out.publico.erroCaminhoDiferente = e.name;
    }
    await del(blob.url, { token: publico });
    out.publico.apagado = true;
  } catch (e) {
    out.publico.erro = `${e.name}: ${String(e.message).slice(0, 200)}`;
  }

  // Privado: escrita e leitura do lado do servidor; o URL não pode abrir sem autenticação.
  try {
    const blob = await put(`spike/privado-${id}.txt`, 'segredo de teste', { access: 'private', token: privado, contentType: 'text/plain' });
    const lido = await get(blob.pathname, { access: 'private', token: privado, useCache: false });
    out.privado.leituraComToken = lido ? await new Response(lido.stream).text() === 'segredo de teste' : false;
    const r = await fetch(blob.url, { cache: 'no-store' });
    out.privado.urlSemAuth = r.status;
    await del(blob.url, { token: privado });
    out.privado.apagado = true;
  } catch (e) {
    out.privado.erro = `${e.name}: ${String(e.message).slice(0, 200)}`;
  }
  return out;
}

async function s6(request) {
  const t = performance.now();
  const form = await request.formData();
  const ficheiro = form.get('ficheiro');
  return { ok: true, bytes: ficheiro?.size ?? null, ms: ms(t) };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const prova = url.searchParams.get('s');
    try {
      if (prova === 's1') return json(200, await s1());
      if (prova === 's2') return json(200, await s2());
      if (prova === 's3') return json(200, await s3());
      if (prova === 's4') return json(200, { via: 'funcao', caminho: url.pathname });
      if (prova === 's5') return json(200, await s5());
      if (prova === 's6' && request.method === 'POST') return json(200, await s6(request));
      return json(404, { erro: 'prova desconhecida' });
    } catch (e) {
      return json(500, { erro: e.name });
    }
  }
};
