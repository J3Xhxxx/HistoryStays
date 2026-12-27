import { spawn, spawnSync } from 'node:child_process';
import { access, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { localNode } from './dsh-runtime.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version: projectVersion, peerDependencies } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const required = peerDependencies['@deepseek-ai/dsh-session'];
const mode = process.argv[2] ?? 'web';
if (!['web', 'demo', 'integration', 'acceptance'].includes(mode)) throw new Error('Use web, demo, integration, or acceptance');
const interactive = mode === 'web' || mode === 'demo';
const open = interactive && process.argv.slice(3).includes('--open');
function probe(candidate) {
  return spawnSync(candidate.command, [...candidate.prefix, '--version'], {
    env: candidate.env, encoding: 'utf8', windowsHide: true, timeout: 15_000,
  });
}
async function executable() {
  const command = entry => entry.endsWith('.js') ? { command: process.execPath, prefix: [entry] } : { command: entry, prefix: [] };
  if (process.env.DSH_BIN) return command(resolve(process.env.DSH_BIN));
  const candidates = [];
  // Optional per-project installation for testing a new release alongside
  // an older Desktop. Nothing is installed or upgraded during discovery.
  const sandbox = join(root, 'artifacts/runtime/node_modules');
  const local = join(sandbox, '@deepseek-ai/dsh/lib/bin.js');
  if (!process.env.HISTORYSTAYS_DSH_DESKTOP_EXE) {
    try {
      await access(local);
      const node = localNode(sandbox);
      const runtime = await access(node).then(() => node, () => process.execPath);
      candidates.push({ command: runtime, prefix: [local] });
    } catch { /* Fall through to a desktop or PATH installation. */ }
  }
  if (process.platform === 'win32') {
    // Use the desktop installation's official wrapper invocation, not a different global CLI.
    const exe = process.env.HISTORYSTAYS_DSH_DESKTOP_EXE || join(process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local'), 'Programs/DeepSeek Harness/DeepSeek Harness.exe');
    try {
      await access(exe); await access(join(dirname(exe), 'resources/app.asar'));
      const desktop = { command: exe, prefix: ['--expose-internals', join(dirname(exe), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
      if (process.env.HISTORYSTAYS_DSH_DESKTOP_EXE) return desktop;
      candidates.push(desktop);
    } catch {
      if (process.env.HISTORYSTAYS_DSH_DESKTOP_EXE) throw new Error('The configured Harness Desktop executable or resources are missing.');
    }
  }
  const localCli = join(root, 'node_modules/@deepseek-ai/dsh/lib/bin.js');
  try { await access(localCli); candidates.push(command(localCli)); } catch {}
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const npmEntry = join(dir, 'node_modules/@deepseek-ai/dsh/lib/bin.js');
    try { await access(npmEntry); candidates.push(command(npmEntry)); } catch {}
    if (process.platform !== 'win32') {
      try { candidates.push(command(await realpath(join(dir, 'dsh')))); } catch {}
    }
  }
  for (const candidate of candidates) {
    const result = probe(candidate);
    if (result.status === 0 && result.stdout.trim() === required) return candidate;
  }
  if (candidates.length) return candidates[0];
  throw new Error('dsh not found. Install dsh, or set DSH_BIN to its lib/bin.js or native executable.');
}
const entry = await executable().catch(error => { console.error(error.message); process.exit(1); });
const versionResult = probe(entry);
if (versionResult.status !== 0 || versionResult.stdout?.trim() !== required) {
  console.error(`HistoryStays requires DSH ${required}. Selected runtime reports: ${versionResult.stdout?.trim() || versionResult.error?.message || 'unavailable'}. Set DSH_BIN or HISTORYSTAYS_DSH_DESKTOP_EXE to the matching runtime.`);
  process.exit(1);
}
const folder = join(root, 'artifacts', `dsh-${mode}-${randomUUID()}`);
await mkdir(folder, { recursive: true });
// Never boot a newer runtime over someone's older profile/session storage
// for tests. Only let the official credentials provider resolve the test key.
const isolated = mode !== 'web';
const userHome = resolve(process.env.DSH_HOME || join(homedir(), '.dsh'));
const dshHome = isolated ? join(folder, 'home') : userHome;
if (isolated) {
  await mkdir(dshHome, { recursive: true });
  entry.env = { ...(entry.env ?? process.env), DSH_HOME: dshHome };
}
const profile = isolated ? 'historystays-local' : process.env.HISTORYSTAYS_DSH_PROFILE || 'historystays-v006';
if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(profile)) throw new Error('Invalid DSH profile name.');
if (profile === 'desktop') throw new Error('DSH reserves desktop for Electron. Use a Web profile for CLI tests or install the plugin with the desktop CLI.');
let installed = false;
try { installed = JSON.parse(await readFile(join(dshHome, 'profiles', profile, 'package.json'), 'utf8')).dsh?.profile?.bundles?.includes('historystays') ?? false; }
catch {}
const statePath = join(folder, 'state.json');
async function launch(phase) {
  const reportPath = join(folder, `${phase}.json`);
  const plugins = installed ? [] : [{ id: 'historystays', name: pathToFileURL(join(root, 'dist/src/dsh/plugin.js')).href }];
  if (mode !== 'web') {
    // A distinct package scope prevents the client-module scanner from treating
    // this test-only entry as a second production client bundle.
    await writeFile(join(folder, 'package.json'), JSON.stringify({ name: 'historystays-test-driver', version: projectVersion, private: true, type: 'module' }));
    const driver = mode === 'demo' ? 'dshDemo.js' : 'dshHostPlugin.js';
    await writeFile(join(folder, 'driver.js'), `export * from ${JSON.stringify(pathToFileURL(join(root, 'dist/tests', driver)).href)};\n`);
    plugins.push({ id: 'historystays-test', name: pathToFileURL(join(folder, 'driver.js')).href, config: { phase, statePath, reportPath, acceptance: mode === 'acceptance' } });
  }
  const patch = [
    ...(mode !== 'web' ? [{ id: 'session-title-llm', disabled: true }] : []),
    ...(mode === 'acceptance' ? [{ id: 'credentials', config: { dshHome: userHome, watch: false } }] : []),
    ...(plugins.length ? [{ insert: plugins }] : []),
  ];
  const patchPath = join(folder, `${phase}.patch.json`);
  await writeFile(patchPath, JSON.stringify(patch, null, 2));
  let template = [];
  // --from-default-profile replaces a profile. Never pass it for an existing
  // directory, even if the manifest is inaccessible or broken.
  try { await access(join(dshHome, 'profiles', profile)); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    template = ['--from-default-profile', 'web'];
  }
  const args = ['--profile', profile, ...template, '--patch', patchPath, ...(open ? [] : ['--no-open']), '--host', '127.0.0.1', '--port', '0'];
  const child = spawn(entry.command, [...entry.prefix, ...args],
    { cwd: root, env: entry.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  // Do not echo the host's browser access token in test diagnostics.
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
    const text = interactive ? String(chunk) : String(chunk).replace(/([?&]token=)[^\s&]+/g, '$1[redacted]'); output = (output + text).slice(-16000);
    if (interactive || text.includes('HISTORYSTAYS:')) process.stdout.write(text);
  });
  const stop = () => child.kill();
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  const timeout = interactive ? undefined : setTimeout(() => { console.error(`Harness ${phase} timed out after 10 minutes`); stop(); }, 600_000);
  let exitSignal;
  const code = await new Promise((res, rej) => { child.once('error', rej); child.once('exit', (code, signal) => { exitSignal = signal; res(code); }); });
  clearTimeout(timeout); process.off('SIGINT', stop); process.off('SIGTERM', stop);
  if (interactive) { process.exitCode = typeof code === 'number' ? code : 0; return; }
  let report;
  try { report = JSON.parse(await readFile(reportPath, 'utf8')); }
  catch { throw new Error(`dsh exited before producing a test report (exit ${code}, signal ${exitSignal}).\n${output.slice(-5000)}`); }
  if (!report.ok || code !== 0) throw new Error(`dsh ${phase} failed: ${report.error ?? `exit ${code}`}\n${output.slice(-3000)}`);
  console.log(`HistoryStays dsh ${phase}: PASS (${report.modelCalls} model calls)`);
}
try {
  if (interactive) await launch(mode);
  else { for (const phase of ['setup', 'resume', 'verify']) await launch(phase); console.log(`Reports: ${folder}`); }
} catch (error) { console.error(error.message); process.exitCode = 1; }
