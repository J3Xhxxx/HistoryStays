import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LineageStore } from '../src/lineage/store.js';
import { sealRecord, parseRecord } from '../src/lineage/schema.js';
import { blockId, digest } from '../src/core/contextBlock.js';

export function record(target = 'B') {
  const messages = [{ role: 'user' as const, text: 'fact' }, { role: 'assistant' as const, text: 'Recorded.' }];
  return sealRecord({ schemaVersion: 1, targetThreadId: target, sourceThreadId: 'A', createdAt: new Date().toISOString(), compilerVersion: '0.0.2', selectedBlocks: [{ id: blockId('A', 'A3'), originThreadId: 'A', originTurnId: 'A3', originIndex: 3, selectedFromChronology: 3, messages, contentHash: digest(messages), injectedItemIds: ['msg_u', 'msg_a'] }] });
}
test('atomic store roundtrip, absent metadata, no replacement and path-safe IDs', async () => {
  const store = new LineageStore(await mkdtemp(join(tmpdir(), 'hs-store-')));
  assert.equal(await store.read('B'), null);
  const r = record();
  await store.write(r); assert.deepEqual(await store.read('B'), r);
  await assert.rejects(store.write(r), /EEXIST/);
  assert.deepEqual(await store.read('B'), r);
  assert.equal((await readdir(store.directory)).length, 1);
  assert.equal(store.pathFor('../../escape').startsWith(store.directory), true);
});
test('corrupted, mismatched and unsupported metadata fail safely', async () => {
  const store = new LineageStore(await mkdtemp(join(tmpdir(), 'hs-corrupt-')));
  await store.write(record());
  await writeFile(store.pathFor('B'), '{bad');
  await assert.rejects(store.read('B'), /restore.*backup/);
  assert.throws(() => parseRecord({ ...record(), schemaVersion: 2 }, 'B'), /version/);
  assert.throws(() => parseRecord(record(), 'C'), /mismatch/);
  const corrupt = record(); corrupt.selectedBlocks[0].messages[0].text = 'changed';
  assert.throws(() => parseRecord(corrupt, 'B'), /checksum/);
});
test('concurrent publication has exactly one winner', async () => {
  const store = new LineageStore(await mkdtemp(join(tmpdir(), 'hs-race-')));
  const results = await Promise.allSettled([store.write(record()), store.write(record())]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert(await store.read('B'));
});
