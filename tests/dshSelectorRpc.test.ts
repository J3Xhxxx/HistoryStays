import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol';
import type { SessionEvent, SessionHeader } from '@deepseek-ai/dsh-session';
import { HistoryStaysSelectorRpc, type SelectorRpcResult } from '../src/dsh/selectorRpc.js';
import { dshFixture, fixtureData, fixtureStore } from './dshFixture.js';
import { selectorApi, UiError } from '../src/client/api.js';

const signal = () => new AbortController().signal;
function unwrap<T>(result: SelectorRpcResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

async function fixture(failWrite = false) {
  const source = dshFixture('rpc-source');
  const stored = new Map<string, { session: SessionHeader; events: readonly SessionEvent[] }>([
    [source.id, { session: source.header, events: source.snapshotEvents() }],
  ]);
  const counts = { lists: 0, reads: 0, writes: 0, closed: 0, titleReads: 0 };
  const ctx = new Context();
  ctx.provide('connection', {});
  ctx.provide('sessionData', fixtureData);
  ctx.provide('sessions', fixtureStore);
  ctx.provide('sessionQuery', {
    listSessions: async () => { counts.lists++; return [...stored.values()].map(s => ({ header: s.session })); },
    readSession: async (id: string) => {
      counts.reads++;
      const value = stored.get(id);
      if (!value) throw new Error('Session unavailable');
      return structuredClone(value);
    },
    readTitleSnapshots: async (ids: string[]) => {
      counts.titleReads++;
      return ids.map(id => ({ sessionId: id, status: 'fulfilled',
        value: { session: stored.get(id)!.session, title: { title: 'Parser design' } } }));
    },
  });
  ctx.provide('sessionPersistence', {
    create: async (header: SessionHeader) => {
      counts.writes++;
      return {
        append: async (events: SessionEvent[]) => { stored.set(header.id, { session: header, events }); },
        flush: async () => { if (failWrite) throw new Error('private storage trace'); },
        close: async () => { counts.closed++; },
      };
    },
  });
  const fiber = await ctx.plugin(HistoryStaysSelectorRpc);
  return { rpc: ctx.historyStaysSelector, ctx, fiber, counts, stored };
}

test('selector RPC exposes the selector and composer through the authenticated connection', async () => {
  const f = await fixture();
  try {
    assert.equal(f.rpc.typertRemote.namespace, 'historystays');
    assert.deepEqual(remoteMethods(f.rpc).map(m => m.method), ['list', 'timeline', 'fork', 'preview', 'create', 'compose', 'result']);
    const sessions = unwrap(await f.rpc.list({}, signal()));
    assert.deepEqual(sessions.map(s => [s.id, s.title]), [['rpc-source', 'Parser design']]);
    const preview = unwrap(await f.rpc.preview({ sourceId: sessions[0].id }, signal()));
    assert.equal(preview.blocks.length, 4);
    assert.equal(f.counts.titleReads, 1);
    assert.equal(f.counts.writes, 0);
    assert.deepEqual(Object.keys(preview.blocks[0].messages[1]).sort(), ['role', 'text']);
  } finally { await f.fiber.dispose(); }
});

test('selector RPC accepts UI selection without a control conversation and creates one chronological branch', async () => {
  const f = await fixture();
  try {
    const before = structuredClone(f.stored.get('rpc-source'));
    const preview = unwrap(await f.rpc.preview({ sourceId: 'rpc-source' }, signal()));
    const request = { previewId: preview.previewId, selectedIds: [preview.blocks[3].id, preview.blocks[1].id], requestId: 'one-click' };
    const first = unwrap(await f.rpc.create(request, signal()));
    const second = unwrap(await f.rpc.create(request, signal()));
    assert.deepEqual(first, second);
    assert.deepEqual(first.selectedChronology, [1, 3]);
    assert.equal(f.counts.writes, 1);
    assert.equal(f.counts.closed, 1);
    assert.deepEqual(f.stored.get('rpc-source'), before);
  } finally { await f.fiber.dispose(); }
});

test('selector RPC validates requests and cancels before any query or write', async () => {
  const f = await fixture();
  try {
    const abort = new AbortController(); abort.abort();
    for (const call of [() => f.rpc.list({}, abort.signal), () => f.rpc.timeline({}, abort.signal), () => f.rpc.fork({}, abort.signal),
      () => f.rpc.preview({ sourceId: 'rpc-source' }, abort.signal),
      () => f.rpc.create({}, abort.signal), () => f.rpc.compose({}, abort.signal), () => f.rpc.result({}, abort.signal)]) {
      const result = await call();
      assert(!result.ok); assert.equal(result.error.code, 'CANCELLED');
    }
    assert.equal(f.counts.lists + f.counts.reads + f.counts.writes, 0);
    for (const request of [null, [], { sourceId: 'rpc-source', owner: 'forged' }]) {
      const result = await f.rpc.preview(request, signal());
      assert(!result.ok); assert.equal(result.error.code, 'INVALID_INPUT');
    }
    assert.equal(f.counts.reads, 0);
    const missing = await f.rpc.preview({ sourceId: 'missing' }, signal());
    assert(!missing.ok); assert.equal(missing.error.code, 'READ_FAILED');
    assert(!JSON.stringify(missing).includes('stack'));
  } finally { await f.fiber.dispose(); }
});

test('browser recovers a lost create response through read-only result RPC without reinjection', async () => {
  const f = await fixture();
  const endpoints: string[] = [];
  try {
    const api = selectorApi(async (channel, endpoint, payload) => {
      assert.equal(channel, '/api'); endpoints.push(endpoint);
      const request = (payload as { args: { request: unknown } }).args.request;
      if (endpoint === 'historystays/create') {
        const result = await f.rpc.create(request, signal());
        assert(result.ok);
        throw new Error('Connection closed after persistence');
      }
      assert.equal(endpoint, 'historystays/result');
      return { ok: true, value: await f.rpc.result(request, signal()) };
    }, async () => {});
    const p = unwrap(await f.rpc.preview({ sourceId: 'rpc-source' }, signal()));
    const request = { previewId: p.previewId, requestId: 'lost-response' };
    await assert.rejects(api.create({ ...request, selectedIds: [p.blocks[1].id] }), /Connection closed/);
    const beforeLookup = { ...f.counts };
    const recovered = await api.result(request);
    assert.match(recovered.targetId, /^hsd_/);
    assert(f.stored.has(recovered.targetId));
    assert.deepEqual(f.counts, beforeLookup, 'Result lookup must neither query the source nor create a session');
    assert.equal(f.counts.writes, 1);
    assert.deepEqual(endpoints, ['historystays/create', 'historystays/result']);
    const unknown = await f.rpc.result({ ...request, requestId: 'never-admitted' }, signal());
    assert(!unknown.ok); assert.equal(unknown.error.code, 'RESULT_UNKNOWN');
    await assert.rejects(api.result({ ...request, requestId: 'never-admitted' }), error => error instanceof UiError && error.code === 'RESULT_UNKNOWN');
    assert.equal(f.counts.writes, 1);
    const malformed = await f.rpc.result({ ...request, selectedIds: [] }, signal());
    assert(!malformed.ok); assert.equal(malformed.error.code, 'INVALID_INPUT');
  } finally { await f.fiber.dispose(); }
});

test('selector RPC returns the ambiguous target ID without retry or underlying stack', async () => {
  const f = await fixture(true);
  try {
    const preview = unwrap(await f.rpc.preview({ sourceId: 'rpc-source' }, signal()));
    const request = { previewId: preview.previewId, selectedIds: [preview.blocks[1].id], requestId: 'failed-click' };
    const result = await f.rpc.create(request, signal());
    assert(!result.ok);
    assert.equal(result.error.code, 'WRITE_UNCONFIRMED');
    assert.match(result.error.targetId!, /^hsd_/);
    assert(!JSON.stringify(result).includes('private storage trace'));
    assert.deepEqual(await f.rpc.create(request, signal()), result);
    assert.equal(f.counts.writes, 1);
  } finally { await f.fiber.dispose(); }
});

test('selector RPC withdraws preview state when its owning plugin unloads', async () => {
  const f = await fixture();
  const preview = unwrap(await f.rpc.preview({ sourceId: 'rpc-source' }, signal()));
  const rpc = f.rpc;
  await f.fiber.dispose();
  const result = await rpc.create({ previewId: preview.previewId,
    selectedIds: [preview.blocks[1].id], requestId: 'after-unload' }, signal());
  assert(!result.ok); assert.equal(result.error.code, 'DISPOSED');
  assert.equal(f.counts.writes, 0);
  assert.equal(f.ctx.get('historyStaysSelector'), undefined);
});
