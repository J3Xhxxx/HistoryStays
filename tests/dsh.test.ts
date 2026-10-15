import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, SessionId, SessionSeq } from '@deepseek-ai/dsh-session';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { appendDshTurn, dshFixture } from './dshFixture.js';
import { normalizeDsh, reconstructDsh, LINEAGE_EVENT } from '../src/dsh/history.js';
import { compileDsh } from '../src/dsh/compiler.js';
import { selectBlocks, digest } from '../src/core/contextBlock.js';
import { HistoryStaysDsh, parseIndices, DshBranchWriteError } from '../src/dsh/service.js';
import type { Context } from '@deepseek-ai/cordis';

const snapshot = (session: Session) => ({ session: session.header, events: session.snapshotEvents() });
const seedBranch = (source: Session, target: string, indices: number[]) => {
  const blocks = reconstructDsh(snapshot(source));
  const compiled = compileDsh(selectBlocks(blocks, indices.map(i => blocks[i].id)), target);
  return { ...compiled, session: Session.create(SessionId(target), compiled.seed) };
};

test('Harness normalizer preserves visible text and ignores plugin context/reasoning/tools', () => {
  const session = dshFixture('a');
  const events = structuredClone([...session.snapshotEvents()]);
  const assistant = events.find(e => e.type === 'assistant/message')!;
  if (assistant.type !== 'assistant/message') throw new Error('fixture');
  assistant.data.message = { ...assistant.data.message, content: [...assistant.data.message.content, { type: 'reasoning', text: 'hidden' }] };
  const extra = { type: 'user/message' as const, seq: SessionSeq(99), time: 0, surfaceOp: 'append' as const,
    data: createUserMessage({ source: { kind: 'system-prompt' }, content: [{ type: 'text', text: 'internal instructions' }] }) };
  events.splice(3, 0, extra);
  events.splice(4, 0, { ...assistant, surfaceOp: { op: 'replace', startSeq: SessionSeq(1), endSeq: SessionSeq(1) },
    data: { ...assistant.data, message: { ...assistant.data.message, content: [{ type: 'text', text: 'model-only replacement' }] } } });
  const turns = normalizeDsh({ session: session.header, events });
  assert.equal(turns.length, 4);
  assert(!JSON.stringify(turns).includes('hidden'));
  assert(!JSON.stringify(turns).includes('internal instructions'));
  assert(!JSON.stringify(turns).includes('model-only replacement'));
  assert.equal(turns[0].messages[1].assistantSource?.provider, 'deepseek');
});

test('Harness compiler uses official surface, chronological selection and log-only lineage', () => {
  const a = dshFixture('a'); const before = digest(snapshot(a));
  const { session: b, lineage } = seedBranch(a, 'hsd_b', [3, 1]);
  assert.equal(b.snapshotEvents().find(e => 'surfaceOp' in e)?.type, 'system/message');
  assert.deepEqual(b.deriveMessages().map(m => m.content[0]), [
    { type: 'text', text: 'Parser is recursive descent' }, { type: 'text', text: 'Noted.' },
    { type: 'text', text: 'Next milestone is source locations' }, { type: 'text', text: 'Noted.' },
  ]);
  assert.deepEqual(lineage.selectedBlocks.map(b => b.originIndex), [1, 3]);
  assert(!JSON.stringify(b.deriveMessages()).includes(LINEAGE_EVENT));
  assert.equal(digest(snapshot(a)), before);
});

test('A → B → C preserves origins and each seeded block appears exactly once', () => {
  const a = dshFixture('a');
  const { session: b } = seedBranch(a, 'hsd_b', [0, 1, 3]);
  appendDshTurn(b, 'Testing policy: snapshot plus unit tests', 4);
  const blocks = reconstructDsh(snapshot(b));
  assert.deepEqual(blocks.map(b => b.provenance), ['inherited', 'inherited', 'inherited', 'native']);
  const before = digest(snapshot(b));
  const { session: c, lineage } = seedBranch(b, 'hsd_c', [3, 2, 1]);
  assert.deepEqual(lineage.selectedBlocks.map(b => b.originThreadId), ['a', 'a', 'hsd_b']);
  assert.equal(reconstructDsh(snapshot(c)).length, 3);
  assert(!JSON.stringify(c.deriveMessages()).includes('Intro'));
  assert.equal(digest(snapshot(b)), before);
});

test('Harness refuses corrupt lineage, partial seeds, missing lineage and incomplete turns', () => {
  const a = dshFixture('a'); const { seed } = seedBranch(a, 'hsd_b', [1]);
  const corrupt = structuredClone(seed);
  const marker = corrupt.find(e => e.type === LINEAGE_EVENT)!;
  if (marker.type === LINEAGE_EVENT) marker.data.recordHash = 'bad';
  assert.throws(() => reconstructDsh(snapshot(Session.create(SessionId('hsd_b'), corrupt))), /checksum/);
  assert.throws(() => reconstructDsh(snapshot(Session.create(SessionId('hsd_missing')))), /Missing/);
  const partial = structuredClone(seed);
  const answer = partial.find(e => e.type === 'assistant/message')!;
  if (answer.type === 'assistant/message') answer.data.message = { ...answer.data.message, content: [{ type: 'text', text: 'tampered' }] };
  assert.throws(() => reconstructDsh(snapshot(Session.create(SessionId('hsd_b'), partial))), /mismatch/);
  const unfinished = dshFixture('open'); unfinished.append('turn/start', { turn: 5 });
  const blocks = reconstructDsh(snapshot(unfinished));
  assert.throws(() => compileDsh(selectBlocks(blocks, [blocks.at(-1)!.id]), 'new'), /progress/);
  assert.throws(() => compileDsh([], 'new'), /at least one/);
});

test('selection grammar rejects malformed/huge ranges and normalizes click ordering', () => {
  assert.deepEqual(parseIndices('Q9,Q3-Q7,Q1,Q3'), [1, 3, 4, 5, 6, 7, 9]);
  for (const invalid of ['', '-1', '2-1', '1 2', '1,', '0-999999999', '9007199254740992']) assert.throws(() => parseIndices(invalid));
});

test('branch rejects stale previews and reports ambiguous writes without retry', async () => {
  const source = snapshot(dshFixture('a')); let creates = 0; let appends = 0;
  const ctx = { sessionQuery: { readSession: async () => source },
    sessions: { prepare: (id: string, opts: { seed: never }) => Session.create(SessionId(id), opts.seed) },
    sessionPersistence: { create: async () => { creates++; return {
      append: async () => { appends++; throw new Error('disk failure'); }, flush: async () => {}, close: async () => {},
    }; } },
  } as unknown as Context;
  const service = new HistoryStaysDsh(ctx); const preview = await service.read('a');
  await assert.rejects(() => service.branch('a', [1], 'stale'), /changed/);
  assert.equal(creates, 0);
  await assert.rejects(() => service.branch('a', [1], preview.revision), DshBranchWriteError);
  assert.equal(creates, 1); assert.equal(appends, 1);
});

test('0.2 branch waits for durability and releases ownership on flush failure', async () => {
  const source = snapshot(dshFixture('a')); const calls: string[] = [];
  const ctx = { sessionQuery: { readSession: async () => source },
    sessions: { prepare: (id: string, opts: { seed: never }) => Session.create(SessionId(id), opts.seed) },
    sessionPersistence: { create: async () => { calls.push('create'); return {
      append: async () => { calls.push('append'); },
      flush: async () => { calls.push('flush'); throw new Error('durability unknown'); },
      close: async () => { calls.push('close'); },
    }; } },
  } as unknown as Context;
  const service = new HistoryStaysDsh(ctx); const preview = await service.read('a');
  await assert.rejects(() => service.branch('a', [1], preview.revision), DshBranchWriteError);
  assert.deepEqual(calls, ['create', 'append', 'flush', 'close']);
});
