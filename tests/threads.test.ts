import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Rpc } from '../src/codex/rpc.js';
import { readThread, createSelectiveThread, listThreads } from '../src/codex/threads.js';
import { normalizeTurn } from '../src/core/normalizeTurn.js';
import type { Turn } from '../generated/v2/Turn';

test('paginated reads explicitly request full items in ascending order across pages', async () => {
  const calls: string[] = [];
  const rpc = { request: async (method: string, params: any) => {
    calls.push(method);
    if (method === 'thread/read') return { thread: { id: 's', cwd: '/tmp', turns: [], historyMode: 'paginated' } };
    assert.equal(params.sortDirection, 'asc'); assert.equal(params.itemsView, 'full');
    return { data: [{ id: params.cursor ? 'b' : 'a' }], nextCursor: params.cursor ? null : 'next' };
  } } as unknown as Rpc;
  assert.deepEqual((await readThread(rpc, 's')).turns.map(t => t.id), ['a', 'b']);
  assert.equal(calls.length, 3);
});
test('malformed list/read rejected', async () => {
  const rpc = { request: async () => ({ data: 'wrong', thread: {} }) } as unknown as Rpc;
  await assert.rejects(listThreads(rpc), /Malformed/); await assert.rejects(readThread(rpc, 's'), /Malformed/);
});
test('injection failure only targets new thread; no retry, delete or source writes', async () => {
  const calls: string[] = [];
  const rpc = { request: async (method: string, params: any) => {
    calls.push(method);
    if (method === 'thread/start') return { thread: { id: 'new', cwd: '/tmp', turns: [] } };
    assert.equal(method, 'thread/inject_items'); assert.equal(params.threadId, 'new'); throw new Error('injection failed');
  } } as unknown as Rpc;
  const turn = normalizeTurn('s', { id: 't', status: 'completed', itemsView: 'full', items: [
    { type: 'userMessage', id: 'u', clientId: null, content: [{ type: 'text', text: 'user', text_elements: [] }] },
    { type: 'agentMessage', id: 'a', text: 'answer', phase: 'final_answer', memoryCitation: null },
  ] } as Turn, 0);
  await assert.rejects(createSelectiveThread(rpc, { id: 's', cwd: '/tmp' }, [{ ...turn, selected: true }]), /NEW thread new/);
  assert.deepEqual(calls, ['thread/start', 'thread/inject_items']);
  await assert.rejects(createSelectiveThread(rpc, { id: 's', cwd: '/tmp' }, []), /at least one/);
  assert.equal(calls.length, 2);
});
