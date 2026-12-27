import { spawn, spawnSync } from 'node:child_process';
import { access, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version: projectVersion, peerDependencies } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const required = peerDependencies['@deepseek-ai/dsh-session'];
const mode = process.argv[2] ?? 'web';
if (!['web', 'demo', 'integration', 'acceptance'].includes(mode)) throw new Error('Use web, demo, integration, or acceptance');
const interactive = mode === 'web' || mode === 'demo';
async function executable() {
  const command = entry => entry.endsWith('.js') ? { command: process.execPath, prefix: [entry] } : { command: entry, prefix: [] };
  if (process.env.DSH_BIN) return command(resolve(process.env.DSH_BIN));
  if (process.platform === 'win32') {
    // Use the desktop installation's official wrapper invocation, not a different global CLI.
    const exe = process.env.HISTORYSTAYS_DSH_DESKTOP_EXE || join(process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local'), 'Programs/DeepSeek Harness/DeepSeek Harness.exe');
    try {
      await access(exe); await access(join(dirname(exe), 'resources/app.asar'));
      return { command: exe, prefix: ['--expose-internals', join(dirname(exe), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
    } catch {}
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const npmEntry = join(dir, 'node_modules/@deepseek-ai/dsh/lib/bin.js');
    try { await access(npmEntry); return command(npmEntry); } catch {}
    if (process.platform !== 'win32') {
      try { return command(await realpath(join(dir, 'dsh'))); } catch {}
    }
  }
  throw new Error('dsh not found. Install dsh, or set DSH_BIN to its lib/bin.js or native executable.');
}
const entry = await executable();
const versionResult = spawnSync(entry.command, [...entry.prefix, '--version'], { env: entry.env, encoding: 'utf8', windowsHide: true });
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
const profile = isolated ? 'historystays-local' : process.env.HISTORYSTAYS_DSH_PROFILE || 'historystays-dev';
if (profile === 'desktop') throw new Error('DSH reserves desktop for Electron. Use historystays-dev/web for CLI tests; install the plugin into desktop for GUI use.');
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
  try { await access(join(dshHome, 'profiles', profile, 'package.json')); }
  catch { template = ['--from-default-profile', 'web']; }
  const args = ['--profile', profile, ...template, '--patch', patchPath, '--no-open', '--port', '0'];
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
