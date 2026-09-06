import assert from 'node:assert/strict';
import { connect } from '../src/codex/appServer.js';
import { listThreads, readThread, thread, object } from '../src/codex/threads.js';
import { normalizeTurn } from '../src/core/normalizeTurn.js';
import { selectTurns } from '../src/core/contextSelection.js';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Turn } from '../generated/v2/Turn';
import { nativeBlock } from '../src/core/contextBlock.js';
import { createSelectiveBranch } from '../src/core/createBranch.js';
import { buildVirtualHistory } from '../src/core/virtualHistory.js';
import { LineageStore } from '../src/lineage/store.js';

let rpc = await connect();
try {
  const sessions = await listThreads(rpc);
  assert(sessions.length > 0); console.log(`Connected; listed ${sessions.length} local threads.`);
  const existing = await readThread(rpc, sessions[0].id);
  console.log(`Read existing thread: ${existing.turns.length} turns (content not logged).`);
  const cwd = await mkdtemp(join(tmpdir(), 'historystays-integration-'));
  const source = thread(object(await rpc.request('thread/start', { cwd, ephemeral: false, historyMode: 'legacy' })).thread);
  const items = ['excluded marker', 'preserved marker'].flatMap(text => [
    { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `Acknowledged ${text}` }], phase: 'final_answer' },
  ]);
  await rpc.request('thread/inject_items', { threadId: source.id, items });
  const before = await readThread(rpc, source.id);
  // Injection adds raw history, not UI turn events. For this no-model API smoke
  // test use explicit domain fixtures. acceptance.ts reads real generated turns.
  const turns = ['excluded marker', 'preserved marker'].map((text, i) => normalizeTurn(source.id, {
    id: `fixture-${i}`, status: 'completed', itemsView: 'full', error: null, startedAt: null, completedAt: null, durationMs: null,
    items: [{ type: 'userMessage', id: `u${i}`, clientId: null, content: [{ type: 'text', text, text_elements: [] }] }, { type: 'agentMessage', id: `a${i}`, text: `Acknowledged ${text}`, phase: 'final_answer', memoryCitation: null }],
  } satisfies Turn, i));
  const store = new LineageStore(await mkdtemp(join(tmpdir(), 'historystays-integration-metadata-')));
  const newId = await createSelectiveBranch(rpc, source, selectTurns(turns, [turns[1].turnId]).map(t => nativeBlock(t)), store);
  assert.notEqual(newId, source.id);
  await rpc.close(); rpc = await connect();
  const resumed = thread(object(await rpc.request('thread/resume', { threadId: newId })).thread);
  assert.equal(resumed.id, newId);
  const virtual = await buildVirtualHistory(newId, rpc, store);
  assert.equal(virtual.blocks.length, 1);
  assert.equal(virtual.blocks[0].userText, 'preserved marker');
  assert.equal(virtual.blocks[0].provenance, 'inherited');
  assert.equal(virtual.blocks[0].originThreadId, source.id);
  const nextId = await createSelectiveBranch(rpc, virtual.source, virtual.blocks.map(b => ({ ...b, selected: true })), store);
  assert.equal((await store.read(nextId))?.selectedBlocks[0].originThreadId, source.id);
  assert.deepEqual((await readThread(rpc, source.id)).turns, before.turns);
  console.log(`PASS: list/read/start/inject/fresh-process resume + persisted lineage rebranch; source unchanged.\nSource: ${source.id}\nNew: ${newId}\nNext: ${nextId}\nModel-visible inclusion/exclusion is checked separately by acceptance tests.`);
} finally { await rpc.close(); }
