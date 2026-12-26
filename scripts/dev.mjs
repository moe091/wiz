/**
 * Runs everything the game needs: the client (Vite), the main server and a
 * game server, each restarting on changes. Arguments go to Vite (--host).
 * Environment variables reach all three, so don't set PORT here.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const tsx = require.resolve('tsx/cli');
const vite = join(dirname(createRequire(join(root, 'packages/game/package.json')).resolve('vite/package.json')), 'bin/vite.js');

const children = [];
const run = (dir, ...args) => {
  const child = spawn(process.execPath, args, { cwd: join(root, 'packages', dir), stdio: 'inherit' });
  child.on('exit', (code) => {
    // One gone (a port in use, say): stop the rest rather than half work.
    for (const c of children) if (c !== child) c.kill();
    process.exitCode ||= code ?? 0;
  });
  children.push(child);
};

run('main-server', tsx, 'watch', '--clear-screen=false', 'src/main.ts');
run('server', tsx, 'watch', '--clear-screen=false', 'src/main.ts');
run('game', vite, ...process.argv.slice(2));
