import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { LineageStore } from '../src/lineage/store.js';
import { recoverLineage } from '../src/lineage/recover.js';
import { lineage } from './fixtures/lineage.js';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'hs-recover-'));
  const path = join(root, 'recovery snapshot.json');
  const record = lineage();
  await writeFile(path, JSON.stringify(record));
  return { root, path, record, store: new LineageStore(join(root, 'data')) };
}
test('recovery restores a validated record, keeps the snapshot, and is idempotent', async () => {
  const f = await fixture(); const bytes = await readFile(f.path, 'utf8');
  assert.equal((await recoverLineage(f.path, f.store)).status, 'restored');
  assert.deepEqual(await f.store.read('B'), f.record);
  assert.equal((await recoverLineage(f.path, f.store)).status, 'already-present');
  assert.equal(await readFile(f.path, 'utf8'), bytes);
});
test('concurrent recovery publishes once and recognizes the identical winner', async () => {
  const f = await fixture();
  const results = await Promise.all([recoverLineage(f.path, f.store), recoverLineage(f.path, f.store)]);
  assert.deepEqual(results.map(r => r.status).sort(), ['already-present', 'restored']);
  assert.deepEqual(await f.store.read('B'), f.record);
});
test('recovery rejects conflicting or corrupted existing metadata without overwrite', async () => {
  const f = await fixture(); await f.store.write(f.record);
  const existingBytes = await readFile(f.store.pathFor('B'), 'utf8');
  const other = lineage(); other.createdAt = '2025-01-01T00:00:00.000Z';
  const { sealRecord } = await import('../src/lineage/schema.js');
  const { recordHash, ...body } = other;
  await writeFile(f.path, JSON.stringify(sealRecord(body)));
  await assert.rejects(recoverLineage(f.path, f.store), /will not overwrite/);
  assert.equal(await readFile(f.store.pathFor('B'), 'utf8'), existingBytes);
  await writeFile(f.store.pathFor('B'), '{broken');
  await assert.rejects(recoverLineage(f.path, f.store), /Corrupted/);
  assert.equal(await readFile(f.store.pathFor('B'), 'utf8'), '{broken');
});
test('malformed and unsupported snapshots never create lineage', async () => {
  const f = await fixture();
  for (const bytes of ['private text not JSON', '{}', JSON.stringify({ ...f.record, schemaVersion: 999 })]) {
    await writeFile(f.path, bytes);
    await assert.rejects(recoverLineage(f.path, f.store));
    assert.equal(await f.store.read('B'), null);
  }
});
test('CLI recovery works without Codex and reports argument errors without stack traces', async () => {
  const f = await fixture(); const exec = promisify(execFile);
  const env = { ...process.env, HISTORYSTAYS_HOME: join(f.root, 'data'), CODEX_BIN: join(f.root, 'no-codex.exe'), DEBUG: '' };
  const args = ['--import', 'tsx', 'src/cli.ts', 'recover'];
  const { stdout } = await exec(process.execPath, [...args, f.path], { env });
  assert.match(stdout, /Lineage restored/); assert.match(stdout, /No Codex history was changed/);
  for (const invalid of [args, [...args, f.path, 'extra']]) {
    await assert.rejects(exec(process.execPath, invalid, { env }), (error: any) => {
      assert.match(error.stderr, /Usage: historystays recover/);
      assert.doesNotMatch(error.stderr, /\bat .*cli|Cannot start Codex/); return true;
    });
  }
});
