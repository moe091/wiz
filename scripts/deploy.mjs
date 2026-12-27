/**
 * Puts the game on a server over SSH. See docs/DEPLOY.md.
 *   node scripts/deploy.mjs setup      prepare a new machine (once, or after changing "site")
 *   node scripts/deploy.mjs release    check, build, upload, switch over [--fast: skip the checks]
 *   node scripts/deploy.mjs rollback   back to the version before
 *   node scripts/deploy.mjs logs       follow the servers' output
 *   node scripts/deploy.mjs build      only build, into dist/
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
const require = createRequire(import.meta.url);

class Stop extends Error {}

/** Runs a program to its end. @returns its output, if captured */
function run(cmd, args, { input, capture = false, env, cwd = root } = {}) {
  return new Promise((done, failed) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: [input === undefined ? 'inherit' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit'] });
    let text = '';
    child.stdout?.on('data', (d) => (text += d));
    child.on('error', (e) => failed(new Stop(`Can't run ${cmd}: ${e.message}`)));
    child.on('close', (code) => (code === 0 ? done(text.trim()) : failed(new Stop(`${cmd} failed (${code}).`))));
    child.stdin?.on('error', () => {}); // it quit early; the exit code says so
    child.stdin?.end(input);
  });
}

function readConfig() {
  const file = join(root, 'deploy/config.json');
  if (!existsSync(file)) throw new Stop('Copy deploy/config.example.json to deploy/config.json and fill in your server. See docs/DEPLOY.md.');
  let c;
  try {
    c = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Stop(`deploy/config.json isn't valid JSON (use / in paths, not \\): ${e.message}`);
  }
  if (!/^[\w.-]+@[\w.-]+$/.test(c.ssh ?? '')) throw new Stop('"ssh" in deploy/config.json should look like ubuntu@203.0.113.10');
  if (c.key && !existsSync(c.key)) throw new Stop(`"key" in deploy/config.json: there is no file ${c.key}`);
  let site;
  try {
    site = new URL(c.site ?? `http://${c.ssh.split('@')[1]}`);
  } catch {
    throw new Stop('"site" in deploy/config.json should look like http://203.0.113.10 or https://play.example.com');
  }
  if (c.debug !== undefined && typeof c.debug !== 'boolean') throw new Stop('"debug" in deploy/config.json should be true or false');
  const secure = site.protocol === 'https:';
  const game = { PUBLIC_URL: `${secure ? 'wss' : 'ws'}://${site.host}/play`, ...c.game };
  const gameEnv = Object.entries(game).map(([k, v]) => {
    if (!/^[A-Z_]+$/.test(k) || !/^[\w.:/-]*$/.test(String(v))) throw new Stop(`"game" in deploy/config.json: can't use ${k}=${v}`);
    return `${k}=${v}`;
  });
  return {
    ssh: c.ssh, key: c.key, debug: c.debug === true, origin: site.origin, gameEnv: gameEnv.join('\n'),
    port: site.port || (secure ? '443' : '80'),
    // Plain HTTP answers to any name, so the bare IP works.
    address: secure ? site.host : `:${site.port || '80'}`,
  };
}

const sshArgs = (c) => [
  ...(c.key ? ['-i', c.key, '-o', 'IdentitiesOnly=yes'] : []),
  '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=10', c.ssh,
];
const quote = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;
/** Runs one of deploy/*.sh there as root, with variables set. */
function remote(c, script, vars) {
  const head = Object.entries(vars).map(([k, v]) => `${k}=${quote(v)}\n`).join('');
  const text = (head + readFileSync(join(root, 'deploy', script), 'utf8')).replaceAll('\r\n', '\n');
  return run('ssh', [...sshArgs(c), 'sudo bash -s'], { input: text });
}

async function buildAll({ debug = false } = {}) {
  rmSync(out, { recursive: true, force: true });
  const vite = join(dirname(createRequire(join(root, 'packages/game/package.json')).resolve('vite/package.json')), 'bin/vite.js');
  await Promise.all([
    run(process.execPath, [vite, 'build', '--outDir', join(out, 'client'), '--emptyOutDir', '--logLevel', 'warn'], {
      cwd: join(root, 'packages/game'), env: { VITE_MAIN_URL: '/api', VITE_DEBUG: String(debug) },
    }),
    // Each server as one file with everything in it, so nothing has to be installed there.
    build({
      absWorkingDir: root,
      entryPoints: { 'main-server': 'packages/main-server/src/main.ts', 'game-server': 'packages/server/src/main.ts' },
      outdir: join(out, 'server'), outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', target: 'node22', format: 'cjs',
      sourcemap: true, external: ['bufferutil', 'utf-8-validate'], logLevel: 'warning',
    }),
  ]);
}

async function check() {
  const tsc = require.resolve('typescript/bin/tsc');
  const configs = ['sim', 'maps', 'protocol', 'server', 'main-server', 'game'].map((p) => `packages/${p}/tsconfig.json`);
  const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
  await Promise.all([
    run(process.execPath, [vitest, 'run', '--reporter=dot']),
    ...configs.map((p) => run(process.execPath, [tsc, '-p', p])),
  ]);
}

async function release(fast) {
  const c = readConfig();
  if (!fast) {
    console.log('Checking (deploy:fast skips this)');
    await check();
  }
  console.log('Building');
  await buildAll(c);

  const now = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const commit = await run('git', ['rev-parse', '--short', 'HEAD'], { capture: true });
  const edited = await run('git', ['status', '--porcelain'], { capture: true });
  const name = `${now}-${commit}${edited ? '-edited' : ''}`;
  const upload = `/tmp/wiz-${name}.tgz`;

  console.log(`Uploading ${name}`);
  await run('tar', ['-czf', 'release.tgz', 'client', 'server'], { cwd: out });
  await run('ssh', [...sshArgs(c), `cat > ${upload}`], { input: readFileSync(join(out, 'release.tgz')) });
  await remote(c, 'release.sh', { ACTION: 'release', RELEASE: name, UPLOAD: upload, GAME_ENV: c.gameEnv });
  await checkFromHere(c);
}

/** The game may run fine there and still be out of reach. */
async function checkFromHere(c) {
  const problem = await fetch(`${c.origin}/api/lobbies`, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? '' : `it answered ${r.status}`), (e) => e.cause?.code ?? e.message);
  if (problem) throw new Stop(`It runs on the server, but ${c.origin} can't be reached from here (${problem}).\nMost likely the AWS security group doesn't allow port ${c.port}: see docs/DEPLOY.md.`);
  console.log(`\nPlay at ${c.origin}`);
}

const commands = {
  async setup() {
    const c = readConfig();
    const caddyfile = readFileSync(join(root, 'deploy/Caddyfile'), 'utf8').replaceAll('{{ADDRESS}}', c.address);
    await remote(c, 'setup.sh', { PORT: c.port, CADDYFILE: caddyfile });
    console.log('Now run: npm run deploy');
  },
  release: () => release(process.argv.includes('--fast')),
  async rollback() {
    const c = readConfig();
    await remote(c, 'release.sh', { ACTION: 'rollback' });
    await checkFromHere(c);
  },
  logs: () => run('ssh', ['-t', ...sshArgs(readConfig()), 'sudo journalctl -u wiz-main -u wiz-game -u wiz-caddy -n 100 -f -o cat']),
  build: () => buildAll(),
};

const command = commands[process.argv[2] ?? ''];
try {
  if (!command) throw new Stop(`Use one of: ${Object.keys(commands).join(', ')}`);
  await command();
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  console.error(`\n${e.message}`);
  process.exitCode = 1;
}
