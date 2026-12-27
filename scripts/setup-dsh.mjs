// Optional local runtime for prototype development. It never writes to a
// global npm prefix, boots a profile or reads a user's Harness history.
import { spawnSync } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodePackage, localNode } from './dsh-runtime.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = join(root, 'artifacts/runtime');
const modules = join(sandbox, 'node_modules');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const required = pkg.peerDependencies['@deepseek-ai/dsh-session'];
const npm = process.env.npm_execpath;
if (!npm || !/npm-cli\.js$/i.test(npm)) throw new Error('Use npm run dsh:setup.');
const [major, minor, patch] = process.versions.node.split('.').map(Number);
const supported = major > 26 || (major === 26 && (minor > 13 || (minor === 13 && patch >= 1)))
  || (major === 24 && (minor > 22 || (minor === 22 && patch >= 3)));
let runtime = process.execPath;
function run(command, ...args) {
  const result = spawnSync(command, args, { cwd: sandbox, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
function install(spec) {
  run(runtime, npm, 'install', '--prefix', sandbox, '--save-exact', '--no-fund', '--no-audit', spec);
}
await mkdir(sandbox, { recursive: true });
try {
  await writeFile(join(sandbox, 'package.json'), JSON.stringify({ name: 'hs-dsh-sandbox', private: true }) + '\n', { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  const existing = JSON.parse(await readFile(join(sandbox, 'package.json'), 'utf8'));
  if (existing.name !== 'hs-dsh-sandbox' || existing.private !== true) throw new Error('artifacts/runtime belongs to another project.');
}
if (!supported) {
  if (!['win32', 'linux', 'darwin'].includes(process.platform) || !['arm64', 'x64'].includes(process.arch)) {
    throw new Error('Install a Node release supported by Harness, such as Node 24.22.3.');
  }
  const installed = await readFile(join(modules, nodePackage, 'package.json'), 'utf8')
    .then(json => JSON.parse(json).version, () => undefined);
  const available = await access(localNode(modules)).then(() => true, () => false);
  if (!available || installed !== '24.22.3') install(nodePackage + '@24.22.3');
  runtime = localNode(modules);
}
install('@deepseek-ai/dsh@' + required);
run(runtime, join(modules, '@deepseek-ai/dsh/lib/bin.js'), '--version');
console.log('Project runtime ready. Try npm run dsh:demo -- --open');
