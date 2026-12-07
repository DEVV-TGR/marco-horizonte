import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const folders = ['public/js', 'privado/js', 'api', 'server'];
const files = folders.flatMap(folder => readdirSync(folder, { recursive: true }).filter(x => x.endsWith('.js')).map(x => `${folder}/${x}`));
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(1);
}
console.log(`${files.length} módulos JavaScript: sintaxe válida.`);
