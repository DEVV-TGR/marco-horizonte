// Leitura dos e-mails gravados em `mail.mime` (como os compõe server/communications/mail.js): uma só parte text/plain
// ou multipart/alternative (texto + HTML). Devolve os cabeçalhos da mensagem (com as palavras codificadas RFC 2047
// descodificadas), o texto e o HTML (null se não houver), descodificando quoted-printable ou base64.

function decodeWords(value) {
  return value
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?utf-8\?([QB])\?([^?]*)\?=/gi, (_, encoding, text) => {
      if (encoding.toUpperCase() === 'B') return Buffer.from(text, 'base64').toString('utf8');
      const bytes = text.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (__, hex) => String.fromCharCode(parseInt(hex, 16)));
      return Buffer.from(bytes, 'latin1').toString('utf8');
    });
}

function splitEntity(raw) {
  const split = raw.indexOf('\r\n\r\n');
  const head = raw.slice(0, split).replace(/\r\n[ \t]+/g, ' ');
  const headers = {};
  for (const line of head.split('\r\n')) {
    const colon = line.indexOf(':');
    headers[line.slice(0, colon).trim().toLowerCase()] = decodeWords(line.slice(colon + 1).trim());
  }
  return { headers, body: raw.slice(split + 4) };
}

function decodeBody(headers, body) {
  let bytes;
  const encoding = (headers['content-transfer-encoding'] ?? '').toLowerCase();
  if (encoding === 'quoted-printable') {
    bytes = Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1');
  } else if (encoding === 'base64') {
    bytes = Buffer.from(body, 'base64');
  } else {
    bytes = Buffer.from(body, 'latin1');
  }
  // O MailComposer termina o corpo com uma mudança de linha; tira-se para comparar com o texto composto.
  return bytes.toString('utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
}

/** Recolhe as partes folha (recursivamente) de uma entidade: [{ type, text }]. */
function leaves(headers, body) {
  const type = (headers['content-type'] ?? 'text/plain').split(';')[0].trim().toLowerCase();
  if (!type.startsWith('multipart/')) return [{ type, text: decodeBody(headers, body) }];
  const boundary = headers['content-type'].match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const out = [];
  for (const part of body.split(`--${boundary[1] ?? boundary[2]}`).slice(1)) {
    if (part.startsWith('--')) break;
    const inner = splitEntity(part.replace(/^\r\n/, '').replace(/\r\n$/, ''));
    out.push(...leaves(inner.headers, inner.body));
  }
  return out;
}

/** @returns {{ headers: Record<string, string>, text: string, html: string | null }} */
export function parseMail(mime) {
  const { headers, body } = splitEntity(Buffer.from(mime).toString('latin1'));
  const parts = leaves(headers, body);
  return {
    headers,
    text: parts.find(part => part.type === 'text/plain')?.text ?? '',
    html: parts.find(part => part.type === 'text/html')?.text ?? null
  };
}

/** Token da ligação `?action=<action>#token=…` no texto de um e-mail. */
export function linkToken(text, action) {
  const link = text.match(/https?:\/\/\S+/g)?.find(url => url.includes(`action=${action}`));
  if (!link) return null;
  return new URLSearchParams(new URL(link).hash.slice(1)).get('token');
}
