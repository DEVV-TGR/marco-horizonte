// Gera public/assets/vendor/vercel-blob/client.mjs: cópia fixa (ESM, para o browser) da função `put`
// do @vercel/blob/client, usada pelo painel para enviar o PDF do folheto diretamente para o Blob (decisão D7).
// O painel pede o token de cliente com o seu próprio fetch (para tratar a sessão expirada como nas outras
// gravações) e envia com `put`; é o mesmo protocolo do `upload()`.
// O site não tem passo de build: o ficheiro gerado vai para o Git, como o pdf.js e o Leaflet.
//
// Voltar a gerar depois de atualizar o @vercel/blob:  node scripts/vendor-blob-client.mjs
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const target = new URL('public/assets/vendor/vercel-blob/', root);
const blobPackage = new URL('node_modules/@vercel/blob/', root);
const { version } = JSON.parse(await readFile(new URL('package.json', blobPackage), 'utf8'));

await mkdir(target, { recursive: true });
await build({
  stdin: { contents: "export { put } from '@vercel/blob/client';", resolveDir: root.pathname, sourcefile: 'entrada.js' },
  bundle: true,
  format: 'esm',
  platform: 'browser', // usa as versões do pacote para o browser (fetch nativo em vez do undici)
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  banner: { js: `/* @vercel/blob ${version} — só a função put (gerado por scripts/vendor-blob-client.mjs). Licença Apache-2.0: ver LICENSE. */` },
  outfile: new URL('client.mjs', target).pathname,
  logLevel: 'warning'
});
await copyFile(new URL('license.md', blobPackage), new URL('LICENSE', target));
await writeFile(new URL('VERSION', target), `${version}\n`);
console.log(`public/assets/vendor/vercel-blob/client.mjs gerado a partir do @vercel/blob ${version}`);
