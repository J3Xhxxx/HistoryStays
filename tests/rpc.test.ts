import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Rpc } from '../src/codex/rpc.js';

function client(mode: string) { return new Rpc(spawn(process.execPath, ['tests/fixtures/rpc-server.mjs', mode], { stdio: 'pipe' }), 1000); }
test('RPC correlates out-of-order responses', async () => {
  const rpc = client('echo');
  try { assert.deepEqual(await Promise.all([rpc.request('a', { delay: 30 }), rpc.request('b', { delay: 0 })]), [{ delay: 30 }, { delay: 0 }]); }
  finally { await rpc.close(); }
});
for (const [mode, expected] of [['malformed', /Malformed/], ['envelope', /Malformed/], ['exit', /exited/], ['timeout', /timed out/], ['error', /Deliberate failure/]] as const) {
  test(`RPC handles ${mode}`, async () => { const rpc = client(mode); try { await assert.rejects(rpc.request('test', {}), expected); } finally { await rpc.close(); } });
}
test('RPC handles missing executable', async () => {
  const rpc = new Rpc(spawn('historystays-missing-executable', [], { stdio: 'pipe' }));
  await assert.rejects(rpc.request('initialize', {}), /Cannot start/);
});
