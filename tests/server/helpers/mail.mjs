// Leitura dos e-mails gravados em `mail.mime` (text/plain de uma só parte, como os compõe server/communications/mail.js):
// cabeçalhos (com as palavras codificadas RFC 2047 descodificadas) e o texto (quoted-printable ou base64).

function decodeWords(value) {
  return value
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?utf-8\?([QB])\?([^?]*)\?=/gi, (_, encoding, text) => {
      if (encoding.toUpperCase() === 'B') return Buffer.from(text, 'base64').toString('utf8');
      const bytes = text.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (__, hex) => String.fromCharCode(parseInt(hex, 16)));
      return Buffer.from(bytes, 'latin1').toString('utf8');
    });
}

/** @returns {{ headers: Record<string, string>, text: string }} */
export function parseMail(mime) {
  const raw = Buffer.from(mime).toString('latin1');
  const split = raw.indexOf('\r\n\r\n');
  const head = raw.slice(0, split).replace(/\r\n[ \t]+/g, ' ');
  const body = raw.slice(split + 4);
  const headers = {};
  for (const line of head.split('\r\n')) {
    const colon = line.indexOf(':');
    headers[line.slice(0, colon).trim().toLowerCase()] = decodeWords(line.slice(colon + 1).trim());
  }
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
  return { headers, text: bytes.toString('utf8').replace(/\r\n/g, '\n').replace(/\n$/, '') };
}

/** Token da ligação `?action=<action>#token=…` no texto de um e-mail. */
export function linkToken(text, action) {
  const link = text.match(/https?:\/\/\S+/g)?.find(url => url.includes(`action=${action}`));
  if (!link) return null;
  return new URLSearchParams(new URL(link).hash.slice(1)).get('token');
}
