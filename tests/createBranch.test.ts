import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Rpc } from '../src/codex/rpc.js';
import { createSelectiveBranch, LineagePersistenceError } from '../src/core/createBranch.js';
import { reconstructHistory } from '../src/core/virtualHistory.js';
import { selectBlocks, blockId } from '../src/core/contextBlock.js';
import { source, turn, lineage } from './fixtures/lineage.js';
import { parseRecord, type LineageRecord } from '../src/lineage/schema.js';
import type { LineageRepository } from '../src/lineage/store.js';

function setup(fail?: 'inject' | 'persist' | 'corrupt') {
  const events: string[] = [];
  let saved: LineageRecord | undefined;
  const rpc = { request: async (method: string, params: any) => {
    events.push(method);
    if (method === 'thread/start') return { thread: source('C', []) };
    assert.equal(method, 'thread/inject_items'); assert.equal(params.threadId, 'C');
    assert(params.items.every((item: any) => item.id.startsWith('msg_')));
    if (fail === 'inject') throw new Error('failed injection');
    return {};
  } } as unknown as Rpc;
  const store: LineageRepository = {
    read: async () => { if (fail === 'corrupt') throw new Error('corrupt source'); return lineage(); },
    write: async record => { events.push('persist'); if (fail === 'persist') throw new Error('disk full'); saved = record; },
  };
  const blocks = reconstructHistory(source('B', [turn('B1'), turn('B2')]), lineage());
  const selected = selectBlocks(blocks, [blockId('B', 'B2'), blockId('A', 'A5'), blockId('A', 'A3')]);
  return { rpc, store, selected, events, saved: () => saved };
}
test('B → C persists origin A/A3 A/A5 B/B2 after successful injection in virtual chronology', async () => {
  const t = setup(); assert.equal(await createSelectiveBranch(t.rpc, source('B', []), t.selected, t.store), 'C');
  assert.deepEqual(t.events, ['thread/start', 'thread/inject_items', 'persist']);
  const record = parseRecord(t.saved(), 'C');
  assert.equal(record.sourceThreadId, 'B');
  assert.deepEqual(record.selectedBlocks.map(b => [b.originThreadId, b.originTurnId]), [['A', 'A3'], ['A', 'A5'], ['B', 'B2']]);
  const c = reconstructHistory(source('C', []), record);
  assert(c.every(b => b.provenance === 'inherited' && b.sourceThreadId === 'C'));
});
test('failed injection never writes success lineage or retries', async () => {
  const t = setup('inject'); await assert.rejects(createSelectiveBranch(t.rpc, source('B', []), t.selected, t.store), /Injection failed/);
  assert.deepEqual(t.events, ['thread/start', 'thread/inject_items']); assert.equal(t.saved(), undefined);
});
test('persist failure reports successful target and carries validated recovery record without reinjection', async () => {
  const t = setup('persist');
  await assert.rejects(createSelectiveBranch(t.rpc, source('B', []), t.selected, t.store), error => {
    assert(error instanceof LineagePersistenceError); assert.equal(error.targetThreadId, 'C');
    assert.equal(parseRecord(error.recoveryRecord, 'C').sourceThreadId, 'B');
    assert.match(error.message, /injection succeeded/); return true;
  });
  assert.deepEqual(t.events, ['thread/start', 'thread/inject_items', 'persist']);
});
test('corrupt source metadata and zero selection stop before server mutations', async () => {
  const t = setup('corrupt'); await assert.rejects(createSelectiveBranch(t.rpc, source('B', []), t.selected, t.store), /corrupt source/);
  await assert.rejects(createSelectiveBranch(t.rpc, source('B', []), [], t.store), /at least one/);
  assert.deepEqual(t.events, []);
});
test('server returning an ancestor ID never receives an injection', async () => {
  const t = setup(); const calls: string[] = [];
  const rpc = { request: async (method: string) => { calls.push(method); return { thread: source('A', []) }; } } as unknown as Rpc;
  await assert.rejects(createSelectiveBranch(rpc, source('B', []), t.selected, t.store), /Safety invariant/);
  assert.deepEqual(calls, ['thread/start']); assert.equal(t.saved(), undefined);
});
test('selection and source are snapshotted before asynchronous metadata reads', async () => {
  const t = setup();
  const originalSource = source('B', []);
  const expected = t.selected.filter(b => b.selected).sort((a, b) => a.chronology - b.chronology).map(b => structuredClone(b.messages));
  t.store.read = async () => {
    originalSource.id = 'changed-source';
    for (const b of t.selected) { b.messages[0].text = 'changed-after-validation'; b.selected = false; }
    return lineage();
  };
  await createSelectiveBranch(t.rpc, originalSource, t.selected, t.store);
  const saved = parseRecord(t.saved(), 'C');
  assert.equal(saved.sourceThreadId, 'B');
  assert.deepEqual(saved.selectedBlocks.map(b => b.messages), expected);
});
