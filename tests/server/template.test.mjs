// Modelo HTML dos e-mails (B+C): escape, imagens por URL absoluto, ligações seguras, modo escuro e telemóvel.
import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeHtml, identity, renderHtml } from '../../server/communications/template.js';
import { loadConfig } from '../../server/config.js';
import { devEnv } from './helpers/request.mjs';

const OPERATOR = {
  MH_MAIL_FROM: 'Marco Horizonte <suporte@marcohorizonte.pt>',
  MH_OPERATOR_NAME: 'Operador de teste, Lda.',
  MH_OPERATOR_ADDRESS: 'Rua de Teste, 1',
  MH_PRIVACY_EMAIL: 'privacidade@example.test'
};
const config = loadConfig({ ...devEnv, ...OPERATOR });
const base = { subject: 'Assunto', title: 'Título' };

test('escapeHtml escapa & < > " e \'', () => {
  assert.equal(escapeHtml('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
});

test('renderHtml escapa o texto e faz parágrafos', () => {
  const html = renderHtml(config, { ...base, body: 'Olá <script>alert(1)</script>\n\nPão & leite\nlinha dois' });
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('Pão &amp; leite<br>linha dois'));
  assert.match(html, /<p [^>]*>Olá &lt;script/);
  assert.match(html, /<p [^>]*>Pão &amp; leite/);
});

test('o título e o assunto são escapados', () => {
  const html = renderHtml(config, { subject: 'A </title> "B"', title: 'T <b>' });
  assert.ok(html.includes('<title>A &lt;/title&gt; &quot;B&quot;</title>'));
  assert.ok(html.includes('T &lt;b&gt;'));
});

test('imagens por URL absoluto do site', () => {
  const plain = renderHtml(config, base);
  assert.ok(plain.includes(`src="${config.siteUrl}/assets/email/logo-marco-horizonte-466.png"`));
  assert.ok(plain.includes('alt="Marco Horizonte"'));
  assert.ok(!plain.includes('.jpg'));
  const campaign = renderHtml(config, { ...base, hero: 'campaign' });
  assert.ok(campaign.includes(`${config.siteUrl}/assets/email/frescos-campanha-1024.jpg`));
  assert.ok(campaign.includes('alt="Saco de compras Marco Horizonte com fruta, legumes e pão"'));
  assert.ok(campaign.includes('Frescos todos os dias'));
  const banner = renderHtml(config, { ...base, hero: 'banner' });
  assert.ok(banner.includes(`${config.siteUrl}/assets/email/panorama-frescos-1024.jpg`));
  assert.ok(!banner.includes('Frescos todos os dias'));
});

test('logo mais pequeno com compact', () => {
  assert.match(renderHtml(config, base), /width="220"/);
  assert.match(renderHtml(config, { ...base, compact: true }), /width="170"/);
});

test('botão, ligação de recurso e rodapé', () => {
  const html = renderHtml(config, {
    ...base,
    button: { label: 'Confirmar inscrição', url: 'https://x.test/a?b=1&c=2' },
    fallback: 'https://x.test/a?b=1&c=2',
    footer: { note: 'Recebe isto porque sim.', link: { label: 'Cancelar subscrição', url: 'https://x.test/u' } }
  });
  assert.ok(html.includes('href="https://x.test/a?b=1&amp;c=2"'));
  assert.match(html, /<a href="https:\/\/x\.test\/u"[^>]*>Cancelar subscrição<\/a>/);
  for (const line of identity(config).split('\n')) assert.ok(html.includes(escapeHtml(line)), line);
  assert.ok(html.includes('Operador de teste, Lda.') && html.includes('Rua de Teste, 1') && html.includes('Privacidade: privacidade@example.test'));
});

test('rodapé HTML com morada de várias linhas mantém o contacto de privacidade', () => {
  const multi = loadConfig({ ...devEnv, ...OPERATOR, MH_OPERATOR_ADDRESS: 'Rua de Teste, 1\n4000-000 Porto <Portugal>' });
  const html = renderHtml(multi, base);
  const foot = html.slice(html.indexOf('class="foot'));
  assert.ok(foot.includes('<strong>Operador de teste, Lda.</strong>'));
  assert.ok(foot.includes('Rua de Teste, 1<br>4000-000 Porto &lt;Portugal&gt;'));
  assert.ok(foot.includes('Privacidade: privacidade@example.test'));
  // A versão de texto continua igual: nome, morada (com as suas linhas) e privacidade.
  assert.equal(identity(multi), 'Operador de teste, Lda.\nRua de Teste, 1\n4000-000 Porto <Portugal>\nPrivacidade: privacidade@example.test');
});

test('rodapé HTML sem operador configurado usa os textos de recurso', () => {
  const html = renderHtml(loadConfig(devEnv), base);
  assert.ok(html.includes('<strong>Marco Horizonte · ambiente de teste</strong><br>Morada do operador por configurar<br>Privacidade: contactar a equipa da loja'));
});

test('detalhes e mensagem', () => {
  const html = renderHtml(config, { ...base, details: [['E-mail', 'a@b.pt', 'mailto:a@b.pt']], message: 'Pão & leite' });
  assert.ok(html.includes('href="mailto:a@b.pt"'));
  assert.ok(html.includes('Pão &amp; leite'));
});

test('esquemas perigosos são recusados', () => {
  assert.throws(() => renderHtml(config, { ...base, button: { label: 'x', url: 'javascript:alert(1)' } }), TypeError);
  assert.throws(() => renderHtml(config, { ...base, details: [['x', 'y', 'data:text/html,x']] }), TypeError);
  assert.throws(() => renderHtml(config, { ...base, footer: { note: 'n', link: { label: 'l', url: 'not a url' } } }), TypeError);
  assert.throws(() => renderHtml(config, { ...base, fallback: 'javascript:alert(1)' }), TypeError);
});

test('modo escuro e telemóvel', () => {
  const html = renderHtml(config, base);
  assert.ok(html.includes('prefers-color-scheme: dark'));
  assert.ok(html.includes('max-width:620px'));
  assert.ok(html.includes('<meta name="color-scheme" content="light dark">'));
});

test('o preheader só sai quando existe, com o texto e o enchimento', () => {
  assert.ok(!renderHtml(config, base).includes('&#8203;'));
  assert.ok(!renderHtml(config, { ...base, preheader: '' }).includes('&#8203;'));
  const html = renderHtml(config, { ...base, preheader: 'Resumo da semana' });
  assert.ok(html.includes('Resumo da semana&#8203;&nbsp;'));
});

test('no modo escuro o corpo da página também muda de fundo', () => {
  const html = renderHtml(config, base);
  assert.ok(/<body[^>]*class="bg"/.test(html));
  assert.ok(html.slice(html.indexOf('prefers-color-scheme: dark')).includes('.bg { background:#0e1c33'));
});

test('hero desconhecido dá um erro claro', () => {
  assert.throws(() => renderHtml(config, { ...base, hero: 'x' }), { name: 'TypeError', message: /^hero desconhecido/ });
});
