import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const commands = readdirSync('tests').filter(x => x.endsWith('.mjs')).map(x => [process.execPath, [`tests/${x}`]]);
commands.push([process.execPath, ['--test', 'tests/server/*.test.mjs']]);
let failed = false;
for (const [command, args] of commands) if (spawnSync(command, args, { stdio: 'inherit' }).status !== 0) failed = true;
process.exitCode = failed ? 1 : 0;
