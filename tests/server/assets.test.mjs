import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

// Revisão final (M2): havia ≈26 MB de imagens em public/ que nada usava e que ficavam publicadas.
// Cada imagem de public/assets/ tem de estar referida pelo caminho (assets/…) numa página, CSS, JS, no painel
// ou nos dados base. As de public/assets/email/ usam-nas os e-mails (server/communications/template.js) por
// nome, com o prefixo /assets/email/, e ficam por fora: os e-mails antigos continuam a apontar para elas.
const SOURCES = ['public', 'privado', 'server', 'conteudo']
  .flatMap(folder => readdirSync(folder, { recursive: true }).map(name => `${folder}/${name}`))
  .filter(file => /\.(html|css|js|mjs|json)$/.test(file) && !file.includes('/vendor/'));
const text = SOURCES.map(file => readFileSync(file, 'utf8')).join('\n');

test('todas as imagens de public/assets/ são usadas (fora vendor/ e email/)', () => {
  const images = readdirSync('public/assets', { recursive: true })
    .filter(name => /\.(png|jpe?g|webp|svg|gif)$/i.test(name) && !/^(vendor|email)\//.test(name));
  assert.ok(images.length > 10);
  const unused = images.filter(name => !text.includes(`assets/${name}`));
  assert.deepEqual(unused, [], 'Apagar estas imagens ou referi-las no código');
});

test('as imagens dos e-mails existem com os nomes que o modelo usa', () => {
  const template = readFileSync('server/communications/template.js', 'utf8');
  const names = [...template.matchAll(/['"]?([a-z0-9-]+\.(?:png|jpe?g))['"`]/gi)].map(match => match[1]);
  assert.ok(names.length >= 2);
  const files = new Set(readdirSync('public/assets/email'));
  for (const name of names) assert.ok(files.has(name), name);
});
