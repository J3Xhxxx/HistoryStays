import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { Rpc } from './rpc.js';
import type { InitializeParams } from '../../generated/InitializeParams';
import { VERSION } from '../version.js';

// Windows npm shims cannot be spawned directly without a shell. Run their JS entry
// with Node instead; never interpolate arguments into cmd.exe/PowerShell.
export function codexCommand(): { command: string; args: string[] } {
  if (process.env.CODEX_BIN) return { command: resolve(process.env.CODEX_BIN), args: [] };
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const exe = join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex');
    if (existsSync(exe)) return { command: exe, args: [] };
    const js = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (process.platform === 'win32' && existsSync(js)) return { command: process.execPath, args: [js] };
  }
  throw new Error('Codex executable not found. Install Codex CLI or set CODEX_BIN to its native executable.');
}

export async function connect(): Promise<Rpc> {
  const { command, args } = codexCommand();
  const child: ChildProcessWithoutNullStreams = spawn(command, [...args, 'app-server', '--stdio'], {
    stdio: 'pipe', windowsHide: true,
  });
  const rpc = new Rpc(child);
  try {
    const params: InitializeParams = { clientInfo: { name: 'historystays', title: 'HistoryStays', version: VERSION }, capabilities: { experimentalApi: true, requestAttestation: false } };
    const result = await rpc.request('initialize', params);
    if (!result || typeof result !== 'object' || !('userAgent' in result)) throw new Error('Malformed initialize response');
    rpc.notify('initialized', {});
    return rpc;
  } catch (error) { await rpc.close(); throw new Error(`Codex initialize failed: ${String(error)}`); }
}
