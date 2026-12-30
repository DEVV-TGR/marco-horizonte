// Modelo HTML dos e-mails (faixa azul do modelo B + fotografia e fundo creme do modelo C).
// Tabelas e CSS inline, para funcionar no Outlook, Gmail e Apple Mail; tem modo escuro e versão para telemóvel.
// Todo o texto vem escapado e todos os endereços passam por `safeUrl`: nunca entra HTML nem esquemas perigosos.
// As imagens ficam em /assets/email/ com nomes fixos, porque os e-mails já enviados dependem deles.

const FONT = "Manrope, 'Segoe UI', Helvetica, Arial, sans-serif";
const IMAGES = '/assets/email/';
const HERO = {
  campaign: { file: 'frescos-campanha-1024.jpg', alt: 'Saco de compras Marco Horizonte com fruta, legumes e pão' },
  banner: { file: 'panorama-frescos-1024.jpg', alt: '' }
};
const STRIP = ['Frescos todos os dias', '9 lojas perto de si', 'Folheto todas as semanas'];
const COLORS = {
  text: '#142b59', muted: '#52617a', line: '#e6dfd2', link: '#173c72', accent: '#d3672e', accentText: '#ab4212',
  btnBg: '#b84a16', btnText: '#ffffff', radius: 10, quoteBg: '#f8f5ee', footText: '#dce3ec', footLink: '#ffb77d'
};

/** Os três campos da identidade do operador, já com os textos de recurso. Cada um pode ter várias linhas. */
function identityParts(config) {
  const { name, address, privacyEmail } = config.operator;
  return {
    name: name || 'Marco Horizonte · ambiente de teste',
    address: address || 'Morada do operador por configurar',
    privacy: `Privacidade: ${privacyEmail || 'contactar a equipa da loja'}`
  };
}

/** Rodapé com a identidade do operador, em todos os e-mails (texto do Python). */
export function identity(config) {
  const { name, address, privacy } = identityParts(config);
  return `${name}\n${address}\n${privacy}`;
}

/** Escapa `& < > " '` para pôr texto em HTML ou em atributos. */
export function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Só https, http e mailto; qualquer outra coisa (ou um endereço que não se lê) é um erro. */
function safeUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new TypeError('Endereço inválido num e-mail HTML');
  }
  if (!['https:', 'http:', 'mailto:'].includes(parsed.protocol)) throw new TypeError(`Esquema não permitido num e-mail HTML: ${parsed.protocol}`);
  return url;
}
const href = url => escapeHtml(safeUrl(url));

/** Texto simples → parágrafos (linha em branco) e <br> (mudança de linha). Sempre escapado. */
function paras(text, style) {
  return String(text).split(/\n{2,}/).map(p => `<p style="${style}">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

/** Texto de pré-visualização da caixa de entrada, escondido no corpo. */
function preheader(text) {
  if (typeof text !== 'string' || text === '') return '';
  return `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:transparent;opacity:0;">${escapeHtml(text)}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>`;
}

function button(b, c) {
  return `
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 20px;">
      <tr><td align="center" bgcolor="${c.btnBg}" style="border-radius:${c.radius}px;background:${c.btnBg};" class="btn">
        <a href="${href(b.url)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:700;line-height:20px;color:${c.btnText};text-decoration:none;border-radius:${c.radius}px;">${escapeHtml(b.label)}</a>
      </td></tr>
    </table>`;
}

function detailsTable(rows, c) {
  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin:4px 0 18px;">
      ${rows.map(([k, v, link]) => `<tr>
        <td class="t-muted" style="padding:9px 12px 9px 0;border-bottom:1px solid ${c.line};font-family:${FONT};font-size:14px;color:${c.muted};width:96px;vertical-align:top;">${escapeHtml(k)}</td>
        <td class="t-text" style="padding:9px 0;border-bottom:1px solid ${c.line};font-family:${FONT};font-size:15px;color:${c.text};word-break:break-all;">${link ? `<a href="${href(link)}" style="color:${c.link};">${escapeHtml(v)}</a>` : escapeHtml(v)}</td>
      </tr>`).join('')}
    </table>`;
}

function messageBox(text, c) {
  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;">
      <tr><td class="quote t-text" style="background:${c.quoteBg};border-left:4px solid ${c.accent};padding:14px 16px;">
        ${paras(text, `margin:0 0 10px;font-family:${FONT};font-size:15px;line-height:1.55;color:${c.text};`)}
      </td></tr>
    </table>`;
}

function logo(config, width) {
  return `<img src="${escapeHtml(config.siteUrl + IMAGES)}logo-marco-horizonte-466.png" width="${width}" height="${Math.round(width * 144 / 466)}" alt="Marco Horizonte" style="display:block;border:0;outline:none;width:${width}px;max-width:100%;height:auto;background:#1c3a7a;color:#ffffff;font-family:${FONT};font-size:16px;font-weight:800;line-height:1.2;text-align:center;">`;
}

/** Bloco central: título, texto, detalhes, mensagem, botão e notas. */
function content(c, e, { titleSize }) {
  const p = `margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:${c.text};`;
  let h = '';
  if (e.eyebrow) h += `<p class="t-accent" style="margin:0 0 8px;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${c.accentText};">${escapeHtml(e.eyebrow)}</p>`;
  h += `<h1 class="t-text h1" style="margin:0 0 18px;font-family:${FONT};font-size:${titleSize}px;line-height:1.25;font-weight:800;color:${c.text};">${escapeHtml(e.title)}</h1>`;
  if (e.body) h += `<div class="t-text">${paras(e.body, p)}</div>`;
  if (e.details) h += detailsTable(e.details, c);
  if (e.message) h += messageBox(e.message, c);
  if (e.button) h += button(e.button, c);
  if (e.after) h += `<div class="t-text">${paras(e.after, p)}</div>`;
  if (e.fallback) h += `<p class="t-muted" style="margin:0 0 6px;font-family:${FONT};font-size:13px;line-height:1.5;color:${c.muted};">Se o botão não funcionar, copie esta ligação para o navegador:<br><a href="${href(e.fallback)}" style="color:${c.link};word-break:break-all;">${escapeHtml(e.fallback)}</a></p>`;
  if (e.hint) h += `<p class="t-muted" style="margin:0;font-family:${FONT};font-size:13px;line-height:1.5;color:${c.muted};">${escapeHtml(e.hint)}</p>`;
  return h;
}

/** Rodapé: nota com ligação (opcional) e a identidade do operador. */
function footerLines(config, c, footer) {
  const s = `margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:1.55;color:${c.footText};text-align:left;`;
  let h = '';
  if (footer) {
    const link = footer.link ? ` <a href="${href(footer.link.url)}" style="color:${c.footLink};text-decoration:underline;">${escapeHtml(footer.link.label)}</a>` : '';
    h += `<p class="f-text" style="${s}">${escapeHtml(footer.note)}${link}</p>`;
  }
  // Campo a campo (e não a partir de `identity`), porque a morada pode ter várias linhas.
  const lines = value => escapeHtml(value).replace(/\r?\n/g, '<br>');
  const { name, address, privacy } = identityParts(config);
  h += `<p class="f-text" style="${s}margin-bottom:0;"><strong>${lines(name)}</strong><br>${lines(address)}<br>${lines(privacy)}</p>`;
  return h;
}

const DARK = `
      .bg { background:#0e1c33 !important; } .card, .head { background:#142b59 !important; }
      .t-text, .t-text p, .h1 { color:#f3f6fa !important; } .t-muted { color:#b9c4d6 !important; } .t-accent { color:#ffb77d !important; }
      .quote { background:#10284a !important; } .foot { background:#0b1a30 !important; } .strip { background:#10284a !important; }
      .strip p { color:#f3f6fa !important; } .t-text a, .t-muted a, .head a { color:#ffb77d !important; }`;

/**
 * Compõe o e-mail HTML completo (começa por `<!DOCTYPE html>`).
 * `content`: { subject, preheader?, eyebrow?, title, body?, details?: [[etiqueta, valor, href?]], message?,
 *   button?: { label, url }, after?, fallback?, hint?, footer?: { note, link?: { label, url } },
 *   hero?: 'campaign' | 'banner', compact?: boolean }
 */
export function renderHtml(config, content_) {
  const e = content_;
  const c = COLORS;
  const campaign = e.hero === 'campaign';
  const logoWidth = e.compact ? 170 : 220;
  const base = escapeHtml(config.siteUrl + IMAGES);
  let hero = '';
  if (e.hero) {
    if (!Object.hasOwn(HERO, e.hero)) throw new TypeError(`hero desconhecido: ${String(e.hero)}`);
    const { file, alt } = HERO[e.hero];
    const extra = campaign ? `background:#e9dfcf;color:#52617a;font-family:${FONT};font-size:14px;line-height:20px;` : '';
    hero = `<tr><td style="padding:0;font-size:0;line-height:0;"><img src="${base}${file}" width="600" alt="${escapeHtml(alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;${extra}"></td></tr>`;
  }
  const strip = campaign ? `
      <tr><td class="strip" bgcolor="#f1ebdf" style="background:#f1ebdf;padding:18px 28px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
          ${STRIP.map(t => `<td class="stack" width="33%" align="center" style="padding:4px 6px;"><p style="margin:0;font-family:${FONT};font-size:13px;font-weight:700;line-height:1.35;color:#173c72;">${escapeHtml(t)}</p></td>`).join('')}
        </tr></table>
      </td></tr>` : '';
  const inner = `${preheader(e.preheader)}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="bg" style="background:#f8f5ee;">
  <tr><td align="center" style="padding:24px 12px;" class="pad-out">
    <!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;" class="card">
      <tr><td align="center" bgcolor="#1c3a7a" style="background:#1c3a7a;padding:${e.compact ? '18px 24px' : '26px 24px'};" class="band">
        ${logo(config, logoWidth)}
      </td></tr>
      <tr><td height="5" bgcolor="#d3672e" style="background:#d3672e;font-size:0;line-height:0;">&nbsp;</td></tr>
      ${hero}
      <tr><td class="card pad" bgcolor="#ffffff" style="background:#ffffff;padding:30px 40px 26px;">
        ${content(c, e, { titleSize: campaign ? 30 : 24 })}
      </td></tr>
      ${strip}
      <tr><td class="foot pad" bgcolor="#173c72" style="background:#173c72;padding:24px 40px;">
        ${footerLines(config, c, e.footer)}
      </td></tr>
    </table>
    <!--[if mso]></td></tr></table><![endif]-->
  </td></tr>
</table>`;
  return `<!DOCTYPE html>
<html lang="pt-PT" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(e.subject)}</title>
<style>
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  table { border-collapse:collapse; mso-table-lspace:0; mso-table-rspace:0; }
  img { -ms-interpolation-mode:bicubic; }
  a { text-decoration-thickness:1px; }
  @media (max-width:620px){ .pad{padding-left:22px !important;padding-right:22px !important;} .pad-out{padding:0 !important;} .card{border-radius:0 !important;} .h1{font-size:24px !important;} .stack{display:block !important;width:100% !important;} }
  @media (prefers-color-scheme: dark){ ${DARK} }
</style>
</head>
<body class="bg" style="margin:0;padding:0;background:#f8f5ee;">${inner}</body></html>`;
}
